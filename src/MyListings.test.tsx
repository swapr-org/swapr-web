import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import {
  choose,
  completeProfile,
  deferred,
  json,
  listingServiceUrl,
  renderAt,
  selected,
  session,
  stubServer,
  taxonomy,
  type Handler,
} from './testSupport';

const supabase = vi.hoisted(() => {
  type Listener = (event: string, session: { access_token: string } | null) => void;
  const listeners = new Set<Listener>();
  const auth = {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn((listener: Listener) => {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    }),
    signOut: vi.fn(async () => {
      listeners.forEach((listener) => listener('SIGNED_OUT', null));
      return { error: null };
    }),
  };
  return { auth, listeners, createClient: vi.fn(() => ({ auth })) };
});

vi.mock('@supabase/supabase-js', () => ({ createClient: supabase.createClient }));

const conversion = vi.hoisted(() => ({ toJpeg: vi.fn() }));

vi.mock('./photoConversion', () => conversion);

const bikeId = '11111111-1111-4111-8111-111111111111';
const lampId = '22222222-2222-4222-8222-222222222222';

function own(overrides: object = {}) {
  return {
    id: bikeId,
    ownerId: completeProfile.id,
    title: 'Road bike',
    description: 'Fast',
    categoryId: 'smartphones',
    condition: 'GOOD',
    valueBand: 'FROM_25_TO_75',
    status: 'AVAILABLE',
    city: { name: 'Uster', region: 'Zurich', countryCode: 'CH' },
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    photos: [{ id: 'photo-1', url: 'https://photos.test/1' }],
    ...overrides,
  };
}

const lamp = own({ id: lampId, title: 'Desk lamp', photos: [] });

const listings = `${listingServiceUrl}/v1/listings`;
const mineKey = `GET ${listings}/me?limit=20`;

function mine(items: object[], nextCursor: string | null = null): Handler {
  return () => json({ items, nextCursor });
}

function serve(handlers: Record<string, Handler>) {
  stubServer({
    'GET /v1/users/me': () => json(completeProfile),
    'GET /v1/taxonomy': () => json(taxonomy),
    ...handlers,
  });
}

const createKey = `POST ${listings}`;

function sent(key: string): unknown[] {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}` === key)
    .map(([, init]) => JSON.parse(String(init!.body)));
}

function jpeg(name: string, size = 10): Blob {
  return new Blob([name.padEnd(size, '.')], { type: 'image/jpeg' });
}

function photoFile(name: string): File {
  return new File([name], name, { type: 'image/jpeg' });
}

function addPhotos(...names: string[]) {
  fireEvent.change(screen.getByLabelText('Photo files'), { target: { files: names.map(photoFile) } });
}

async function addedPhotos(count: number) {
  expect(await screen.findByText(`${count} of 8 photos`)).toBeInTheDocument();
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
}

const uploadsKey = (id = bikeId) => `POST ${listings}/${id}/photos/uploads`;
const photoListKey = (id = bikeId) => `PUT ${listings}/${id}/photos`;

function uploading(failing: string[] = []): Record<string, Handler> {
  let requests = 0;
  const handlers: Record<string, Handler> = {
    [uploadsKey()]: () => {
      const n = ++requests;
      return json({
        photoId: `new-${n}`,
        uploadUrl: `https://bucket.test/${n}`,
        headers: { 'Content-Type': 'image/jpeg', 'x-amz-meta': `meta-${n}` },
        expiresAt: '2026-12-01T10:00:00Z',
      });
    },
    [photoListKey()]: () => json(own()),
  };
  for (let n = 1; n <= 12; n++) {
    handlers[`PUT https://bucket.test/${n}`] = async (init) => {
      const name = (await (init!.body as Blob).text()).replace(/\.+$/, '');
      return new Response(null, { status: failing.includes(name) ? 500 : 200 });
    };
  }
  return handlers;
}

async function openCreate() {
  renderAt('/listings/new');
  await screen.findByRole('combobox', { name: 'Topic' });
}

async function fillForm() {
  addPhotos('front.jpg');
  await addedPhotos(1);
  type('Title', 'Road bike');
  type('Description', 'Fast');
  choose('Topic', 'electronics');
  choose('Subtopic', 'phones');
  choose('Category', 'smartphones');
  choose('Condition', 'GOOD');
  choose('Value band', 'FROM_25_TO_75');
}

function submit(name = 'List item') {
  fireEvent.click(screen.getByRole('button', { name }));
}

function row(title: string) {
  return screen.getByRole('heading', { level: 2, name: title }).closest('li')!;
}

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

beforeEach(() => {
  supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null });
  conversion.toJpeg.mockImplementation(async (file: File) => jpeg(file.name));
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('My listings', () => {
  it('opens from the header with its title and focused heading', async () => {
    serve({ [mineKey]: mine([own()]) });
    renderAt('/');

    fireEvent.click(await screen.findByRole('link', { name: 'My listings' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Road bike' })).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'My listings' })).toHaveFocus());
    expect(window.location.pathname).toBe('/listings');
    expect(document.title).toBe('My listings · swapr');
    expect(screen.getByRole('link', { name: 'List an item' })).toHaveAttribute('href', '/listings/new');
  });

  it.each(['/listings', '/listings/new', `/listings/${bikeId}/edit`])(
    'sends a user with an incomplete profile from %s to the profile, with no My listings link',
    async (path) => {
      serve({ 'GET /v1/users/me': () => json({ ...completeProfile, city: null }) });
      renderAt(path);

      expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'My listings' })).not.toBeInTheDocument();
    },
  );

  it('shows each listing with its photo, city, owner-only value band, status and actions', async () => {
    serve({ [mineKey]: mine([own(), lamp]) });
    renderAt('/listings');

    await screen.findByRole('heading', { level: 2, name: 'Road bike' });
    const bike = row('Road bike');
    expect(within(bike).getByRole('img', { name: 'Road bike' })).toHaveAttribute('src', 'https://photos.test/1');
    expect(bike).toHaveTextContent('Uster');
    expect(bike).toHaveTextContent('$25–75 · Only you can see this');
    expect(bike).toHaveTextContent('Available');
    expect(within(bike).getByRole('link', { name: 'Edit Road bike' })).toHaveAttribute(
      'href',
      `/listings/${bikeId}/edit`,
    );
    expect(within(bike).getByRole('button', { name: 'Withdraw Road bike' })).toBeInTheDocument();
    expect(row('Desk lamp')).toHaveTextContent('No photo');
  });

  it.each([
    ['TRADED', 'Traded'],
    ['WITHDRAWN', 'Withdrawn'],
  ])('shows a %s listing as %s, without actions', async (status, label) => {
    serve({ [mineKey]: mine([own({ status })]) });
    renderAt('/listings');

    await screen.findByRole('heading', { level: 2, name: 'Road bike' });
    expect(row('Road bike')).toHaveTextContent(label);
    expect(within(row('Road bike')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(row('Road bike')).queryByRole('link')).not.toBeInTheDocument();
  });

  it.each([
    ['UNDER_25', 'Under $25'],
    ['FROM_75_TO_200', '$75–200'],
    ['FROM_200_TO_500', '$200–500'],
    ['OVER_500', '$500+'],
  ])('labels the value band %s as %s', async (valueBand, label) => {
    serve({ [mineKey]: mine([own({ valueBand })]) });
    renderAt('/listings');

    await screen.findByRole('heading', { level: 2, name: 'Road bike' });
    expect(row('Road bike')).toHaveTextContent(`${label} · Only you can see this`);
  });

  it('says nothing is listed yet and offers to list an item', async () => {
    serve({ [mineKey]: mine([]) });
    renderAt('/listings');

    expect(await screen.findByText("You haven't listed anything yet")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'List an item' })).toBeInTheDocument();
  });

  it('shows Loading, then a failure that can be retried', async () => {
    let attempts = 0;
    serve({ [mineKey]: () => (++attempts === 1 ? json({}, 500) : json({ items: [own()], nextCursor: null })) });
    renderAt('/listings');

    await screen.findByRole('heading', { name: 'My listings' });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your listings.");

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Road bike' })).toBeInTheDocument();
  });

  it('loads more rows, keeping them and offering a retry when the next page fails', async () => {
    let attempts = 0;
    const next = deferred();
    serve({
      [mineKey]: mine([own()], 'c1'),
      [`${mineKey}&cursor=c1`]: () => (++attempts === 1 ? json({}, 500) : next.handler()),
    });
    renderAt('/listings');

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load more listings.");
    expect(row('Road bike')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByRole('button', { name: 'Loading more…' })).toBeDisabled();
    next.resolve({ items: [lamp], nextCursor: null });

    expect(await screen.findByRole('heading', { level: 2, name: 'Desk lamp' })).toBeInTheDocument();
    expect(row('Road bike')).toBeInTheDocument();
    expect(screen.getByText('1 more listing loaded')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('button', { name: /Load/ })).not.toBeInTheDocument();
  });
});

const withdrawKey = `DELETE ${listings}/${bikeId}`;

const noContent: Handler = () => new Response(null, { status: 204 });

async function openWithdraw() {
  renderAt('/listings');
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw Road bike' }));
  return screen.getByRole('dialog');
}

describe('Withdrawing', () => {
  it('asks first, and Keep listing closes the dialog without a request', async () => {
    serve({ [mineKey]: mine([own()]) });

    const dialog = await openWithdraw();
    expect(dialog).toHaveTextContent(
      "Withdraw 'Road bike'? Other people will no longer see it, and you can't undo this.",
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep listing' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(row('Road bike')).toHaveTextContent('Available');
  });

  it('closes on Escape, but not while the request is pending', async () => {
    const pending = deferred();
    serve({ [mineKey]: mine([own()]), [withdrawKey]: pending.handler });

    const dialog = await openWithdraw();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeInTheDocument();
    fireEvent(dialog, new Event('close'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw Road bike' }));
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw listing' }));
    const escape = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), escape);

    expect(escape.defaultPrevented).toBe(true);
  });

  it('shows a pending state, then marks the row withdrawn, says so and focuses the row', async () => {
    let finish: (response: Response) => void = () => {};
    serve({ [mineKey]: mine([own(), lamp]), [withdrawKey]: () => new Promise((done) => (finish = done)) });

    const dialog = await openWithdraw();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw listing' }));
    expect(within(dialog).getByRole('button', { name: 'Withdrawing…' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Keep listing' })).toBeDisabled();
    finish(new Response(null, { status: 204 }));

    expect(await screen.findByText("'Road bike' is withdrawn.")).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(row('Road bike')).toHaveTextContent('Withdrawn');
    expect(within(row('Road bike')).queryByRole('button')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(row('Road bike')).toHaveFocus());
  });

  it('says a listing can no longer be withdrawn on a 409 and reloads the list', async () => {
    let loads = 0;
    serve({
      [mineKey]: () => json({ items: [own({ status: ++loads === 1 ? 'AVAILABLE' : 'TRADED' })], nextCursor: null }),
      [withdrawKey]: () => json({}, 409),
    });

    const dialog = await openWithdraw();
    const heading = screen.getByRole('heading', { level: 1 });
    const focusedBehindDialog = vi.fn(() => document.querySelector('dialog') !== null);
    heading.addEventListener('focus', focusedBehindDialog);
    const confirm = within(dialog).getByRole('button', { name: 'Withdraw listing' });
    confirm.focus();
    fireEvent.click(confirm);

    expect(await screen.findByText('Traded')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("This listing can't be withdrawn any more");
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(heading).toHaveFocus());
    expect(focusedBehindDialog.mock.results.map(({ value }) => value)).toEqual([false]);
  });

  it('keeps the dialog open with an error on any other failure, and can try again', async () => {
    let attempts = 0;
    serve({
      [mineKey]: mine([own()]),
      [withdrawKey]: (init) => (++attempts === 1 ? json({}, 500) : noContent(init)),
    });

    const dialog = await openWithdraw();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw listing' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Couldn't withdraw this listing. Try again.");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw listing' }));

    expect(await screen.findByText("'Road bike' is withdrawn.")).toBeInTheDocument();
  });
});

describe('Listing an item', () => {
  it('opens from My listings with the limits, choices and owner-only hint shown up front', async () => {
    serve({ [mineKey]: mine([]) });
    renderAt('/listings');

    fireEvent.click(await screen.findByRole('link', { name: 'List an item' }));

    const heading = await screen.findByRole('heading', { name: 'List an item' });
    await vi.waitFor(() => expect(heading).toHaveFocus());
    expect(document.title).toBe('List an item · swapr');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveAccessibleDescription('1 to 80 characters');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveAccessibleDescription('1 to 2000 characters');
    expect(screen.getByRole('button', { name: 'Add photos' })).toHaveAccessibleDescription('1 to 8 photos');
    expect(screen.getByLabelText('Photo files')).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
    expect(screen.getByRole('combobox', { name: 'Condition' })).toHaveTextContent(
      'Choose oneNewLike newGoodFairPoor',
    );
    const valueBand = screen.getByRole('combobox', { name: 'Value band' });
    expect(valueBand).toHaveTextContent('Choose oneUnder $25$25–75$75–200$200–500$500+');
    expect(valueBand).toHaveAccessibleDescription(
      'Only you can see this. Other people never see your value band.',
    );
    expect(screen.getByRole('combobox', { name: 'City' })).toHaveValue('Zürich, Zurich, CH');
    expect(screen.getByRole('combobox', { name: 'City' })).toHaveAccessibleDescription(
      'Other people see the city, not an exact location.',
    );
  });

  it('creates the listing at the profile city and returns to My listings with a message', async () => {
    serve({ [createKey]: () => json(own(), 201), [mineKey]: mine([own()]), ...uploading() });
    await openCreate();
    await fillForm();

    submit();

    expect(await screen.findByText('Your item is listed.')).toHaveAttribute('role', 'status');
    expect(window.location.pathname).toBe('/listings');
    expect(sent(createKey)).toEqual([
      {
        title: 'Road bike',
        description: 'Fast',
        categoryId: 'smartphones',
        condition: 'GOOD',
        valueBand: 'FROM_25_TO_75',
        location: { latitude: 47.3769, longitude: 8.5417, city: 'Zürich', region: 'Zurich', countryCode: 'CH' },
      },
    ]);
  });

  it('sends the city picked from the search', async () => {
    const bern = { id: 'city-bern', name: 'Bern', region: null, countryCode: 'CH', latitude: 46.9, longitude: 7.4 };
    serve({
      'GET /v1/cities?query=Be': () => json([bern]),
      [createKey]: () => json(own(), 201),
      [mineKey]: mine([own()]),
      ...uploading(),
    });
    await openCreate();
    await fillForm();

    fireEvent.change(screen.getByRole('combobox', { name: 'City' }), { target: { value: 'Be' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Bern, CH' }));
    submit();

    await screen.findByText('Your item is listed.');
    expect(sent(createKey)).toEqual([
      expect.objectContaining({
        location: { latitude: 46.9, longitude: 7.4, city: 'Bern', region: null, countryCode: 'CH' },
      }),
    ]);
  });

  it('shows an error on every unfilled field, sends nothing and focuses the first', async () => {
    serve({});
    await openCreate();
    fireEvent.change(screen.getByRole('combobox', { name: 'City' }), { target: { value: '' } });

    submit();

    expect(screen.getByRole('button', { name: 'Add photos' })).toHaveAccessibleDescription(
      '1 to 8 photos Add at least one photo.',
    );
    expect(screen.getByRole('button', { name: 'Add photos' })).toHaveFocus();
    expect(screen.getByText('Enter a title.')).toBeInTheDocument();
    expect(screen.getByText('Enter a description.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveAccessibleDescription(
      'Choose a category, down to the last level.',
    );
    expect(screen.getByText('Choose the condition of your item.')).toBeInTheDocument();
    expect(screen.getByText('Choose a value band.')).toBeInTheDocument();
    expect(screen.getByText('Enter a city and pick it from the list.')).toBeInTheDocument();
    expect(sent(createKey)).toEqual([]);

    type('Title', 'Road bike');
    expect(screen.queryByText('Enter a title.')).not.toBeInTheDocument();
  });

  it('asks for a leaf category, clearing the levels below a changed one', async () => {
    serve({});
    await openCreate();
    choose('Topic', 'electronics');
    choose('Subtopic', 'phones');
    choose('Category', 'smartphones');

    choose('Topic', 'books');
    expect(selected('Subtopic')).toBe('');
    expect(screen.queryByRole('combobox', { name: 'Category' })).not.toBeInTheDocument();
    submit();

    expect(screen.getByRole('combobox', { name: 'Subtopic' })).toHaveAccessibleDescription(
      'Choose a category, down to the last level.',
    );
  });

  it('rejects too long a title and description', async () => {
    serve({});
    await openCreate();
    await fillForm();
    type('Title', 'x'.repeat(81));
    type('Description', 'x'.repeat(2001));

    submit();

    expect(screen.getByText('Keep your title to 80 characters or fewer.')).toBeInTheDocument();
    expect(screen.getByText('Keep your description to 2000 characters or fewer.')).toBeInTheDocument();
    expect(sent(createKey)).toEqual([]);
  });

  it('offers a retry when the categories fail to load, keeping what was typed', async () => {
    let attempts = 0;
    serve({ 'GET /v1/taxonomy': () => (++attempts === 1 ? json({}, 500) : json(taxonomy)) });
    renderAt('/listings/new');
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load categories.");
    type('Title', 'Road bike');

    fireEvent.click(retry);

    expect(await screen.findByRole('combobox', { name: 'Topic' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Road bike');
  });

  it('maps field errors from the service onto the fields in our own words', async () => {
    const errors = [
      { field: 'title', message: 'must be 1 to 80 characters after trimming spaces' },
      { field: 'description', message: 'is required' },
      { field: 'categoryId', message: 'must be the ID of a leaf category' },
      { field: 'condition', message: 'must be one of NEW' },
      { field: 'valueBand', message: 'must be one of UNDER_25' },
      { field: 'location.city', message: 'is required' },
    ];
    serve({ [createKey]: () => json({ errors }, 400) });
    await openCreate();
    await fillForm();

    submit();

    expect(await screen.findByText('Keep your title to 80 characters or fewer.')).toBeInTheDocument();
    expect(screen.getByText('Enter a description.')).toBeInTheDocument();
    expect(screen.getByText('Choose a category, down to the last level.')).toBeInTheDocument();
    expect(screen.getByText('Choose the condition of your item.')).toBeInTheDocument();
    expect(screen.getByText('Choose a value band.')).toBeInTheDocument();
    expect(screen.getByText('Pick your city from the list.')).toBeInTheDocument();
    expect(screen.queryByText(/must be|is required|save your listing/)).not.toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus());
  });

  it('shows one general message for any other failure, and disables the button meanwhile', async () => {
    const pending = deferred();
    serve({ [createKey]: pending.handler });
    await openCreate();
    await fillForm();

    submit();
    expect(screen.getByRole('button', { name: 'Listing…' })).toBeDisabled();
    pending.resolve({ detail: 'boom' }, 503);

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your listing. Try again.");
    expect(screen.getByRole('button', { name: 'List item' })).toBeEnabled();
  });
});

function shownPhotos(): Promise<string[]> {
  const blobs = vi.mocked(URL.createObjectURL).mock.calls.map(([blob]) => blob as Blob);
  return Promise.all(
    screen.queryAllByRole('img').map(async (image) => {
      const blob = blobs[Number(image.getAttribute('src')!.replace('blob:', ''))];
      return (await blob.text()).replace(/\.+$/, '');
    }),
  );
}

describe('Photos on the listing form', () => {
  beforeEach(() => {
    vi.mocked(URL.createObjectURL).mockClear();
    let next = 0;
    vi.mocked(URL.createObjectURL).mockImplementation(() => `blob:${next++}`);
  });

  it('shows the converted photos in order with the first as cover, and lets them be moved and removed', async () => {
    serve({});
    await openCreate();

    addPhotos('a.jpg', 'b.jpg', 'c.jpg');
    await addedPhotos(3);

    expect(await shownPhotos()).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    expect(screen.getByText('Cover').closest('li')).toContainElement(screen.getByRole('img', { name: 'Photo 1' }));
    expect(screen.getByRole('button', { name: 'Move earlier, photo 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move later, photo 3' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Move later, photo 1' }));
    expect(await shownPhotos()).toEqual(['b.jpg', 'a.jpg', 'c.jpg']);
    expect(screen.getByRole('button', { name: 'Move later, photo 2' })).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Move earlier, photo 2' }));
    expect(await shownPhotos()).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    expect(screen.getByRole('button', { name: 'Move later, photo 1' })).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 1' }));
    expect(await shownPhotos()).toEqual(['b.jpg', 'c.jpg']);
    expect(screen.getByRole('button', { name: 'Remove photo 1' })).toHaveFocus();
    await addedPhotos(2);
  });

  it('names a file that cannot be read or is still too large, and adds the others', async () => {
    conversion.toJpeg.mockImplementation(async (file: File) => {
      if (file.name === 'broken.jpg') {
        throw new Error('decode failed');
      }
      return jpeg(file.name, file.name === 'huge.jpg' ? 5 * 1024 * 1024 + 1 : 5 * 1024 * 1024);
    });
    serve({});
    await openCreate();

    addPhotos('broken.jpg', 'huge.jpg', 'fine.jpg');
    await addedPhotos(1);

    expect(screen.getByText("Couldn't read broken.jpg. Choose a JPEG, PNG or WebP image.")).toBeInTheDocument();
    expect(
      screen.getByText('huge.jpg is too large, even after resizing. Choose a different photo.'),
    ).toBeInTheDocument();
  });

  it('adds photos up to the limit of 8 and then disables adding', async () => {
    serve({});
    await openCreate();

    addPhotos(...Array.from({ length: 10 }, (_, n) => `${n}.jpg`));
    await addedPhotos(8);

    expect(screen.getByText("You can add up to 8 photos, so some weren't added.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeDisabled();
  });

  it('cannot be submitted while photos are still being converted', async () => {
    conversion.toJpeg.mockReturnValue(new Promise(() => {}));
    serve({});
    await openCreate();

    addPhotos('a.jpg');

    expect(screen.getByRole('button', { name: 'Adding photos…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'List item' })).toBeDisabled();
  });
});

describe('Uploading photos', () => {
  it('uploads in grid order with exactly the returned headers, announcing progress, then sets the order', async () => {
    const first = deferred();
    const handlers = uploading();
    const upload = handlers['PUT https://bucket.test/2'];
    handlers['PUT https://bucket.test/2'] = async (init) => {
      await first.handler();
      return upload(init);
    };
    serve({ [createKey]: () => json(own(), 201), [mineKey]: mine([own()]), ...handlers });
    await openCreate();
    await fillForm();
    addPhotos('second.jpg');
    await addedPhotos(2);
    fireEvent.click(screen.getByRole('button', { name: 'Move earlier, photo 2' }));

    submit();

    expect(await screen.findByText('Uploading photo 2 of 2')).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', { name: 'Listing…' })).toBeDisabled();
    first.resolve({});
    await screen.findByText('Your item is listed.');

    expect(sent(uploadsKey())).toEqual([
      { contentType: 'image/jpeg', sizeBytes: 10 },
      { contentType: 'image/jpeg', sizeBytes: 10 },
    ]);
    const puts = vi.mocked(fetch).mock.calls.filter(([input]) => String(input).startsWith('https://bucket.test/'));
    expect(puts.map(([, init]) => init!.headers)).toEqual([
      { 'Content-Type': 'image/jpeg', 'x-amz-meta': 'meta-1' },
      { 'Content-Type': 'image/jpeg', 'x-amz-meta': 'meta-2' },
    ]);
    expect(await Promise.all(puts.map(([, init]) => (init!.body as Blob).text()))).toEqual(['second.jpg', 'front.jpg.']);
    expect(sent(photoListKey())).toEqual([{ photoIds: ['new-1', 'new-2'] }]);
  });
});

const getKey = (id = bikeId) => `GET ${listings}/${id}`;
const replaceKey = `PUT ${listings}/${bikeId}`;
const stored = [
  { id: 'old-1', url: 'https://bucket.test/old-1.jpg' },
  { id: 'old-2', url: 'https://bucket.test/old-2.jpg' },
];
const editable = (overrides: Record<string, unknown> = {}) => own({ photos: stored, ...overrides });

async function openEdit(handlers: Record<string, Handler> = {}) {
  serve({ [getKey()]: () => json(editable()), [mineKey]: mine([own()]), ...handlers });
  renderAt(`/listings/${bikeId}/edit`);
  await screen.findByRole('combobox', { name: 'Topic' });
}

describe('Photo upload failures', () => {
  it('lands on the new listing to add the missing photos, without creating it again', async () => {
    serve({
      [createKey]: () => json(own(), 201),
      [getKey()]: () => json(own({ photos: [{ id: 'new-2', url: 'https://bucket.test/new-2.jpg' }] })),
      ...uploading(['front.jpg']),
    });
    await openCreate();
    await fillForm();
    addPhotos('second.jpg');
    await addedPhotos(2);

    submit();

    expect(
      await screen.findByText("Your listing was created, but some photos weren't added. Add them again below."),
    ).toHaveAttribute('role', 'status');
    expect(window.location.pathname).toBe(`/listings/${bikeId}/edit`);
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toHaveAttribute(
      'src',
      'https://bucket.test/new-2.jpg',
    );
    expect(sent(photoListKey())).toEqual([{ photoIds: ['new-2'] }]);
    expect(sent(createKey)).toHaveLength(1);
  });

  const createdWithoutPhotos = /^Your listing was created, but/;

  async function createWithoutPhotos(handlers: Record<string, Handler>) {
    serve({
      [createKey]: () => json(own(), 201),
      [getKey()]: () => json(editable({ photos: [] })),
      ...uploading(['front.jpg']),
      ...handlers,
    });
    await openCreate();
    await fillForm();
    submit();
    await screen.findByText(createdWithoutPhotos);
  }

  it('does not repeat the missing photos message after a refresh', async () => {
    await createWithoutPhotos({});

    cleanup();
    render(<App />);

    expect(await screen.findByRole('textbox', { name: 'Title' })).toBeInTheDocument();
    expect(screen.queryByText(createdWithoutPhotos)).not.toBeInTheDocument();
  });

  it('does not repeat the missing photos message after a conflict and reload', async () => {
    await createWithoutPhotos({ [replaceKey]: () => json({}, 409) });
    addPhotos('a.jpg');
    await addedPhotos(1);
    submit('Save changes');

    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));

    await addedPhotos(0);
    expect(screen.queryByText(createdWithoutPhotos)).not.toBeInTheDocument();
  });

  it('uses a token refreshed during the upload, and disables Cancel until the save ends', async () => {
    const replaced = deferred();
    await openEdit({ [replaceKey]: replaced.handler, [photoListKey()]: () => json(editable()) });

    submit('Save changes');
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeDisabled();
    act(() => supabase.listeners.forEach((listener) => listener('TOKEN_REFRESHED', { access_token: 'access-token-2' })));
    replaced.resolve(editable());
    await screen.findByText('Your changes are saved.');

    const photoList = vi.mocked(fetch).mock.calls.find(([, init]) => String(init?.body).includes('photoIds'));
    expect(photoList![1]!.headers).toMatchObject({ Authorization: 'Bearer access-token-2' });
  });

  it('keeps a photo that failed on edit marked, and uploads only it when saved again', async () => {
    const failing = ['b.jpg'];
    await openEdit({ [replaceKey]: () => json(editable()), ...uploading(failing) });
    addPhotos('a.jpg', 'b.jpg');
    await addedPhotos(4);

    submit('Save changes');

    expect(await screen.findByText("Your changes were saved, but some photos weren't added.")).toBeInTheDocument();
    expect(screen.getByText('Not added').closest('li')).toContainElement(screen.getByRole('img', { name: 'Photo 4' }));
    expect(window.location.pathname).toBe(`/listings/${bikeId}/edit`);
    failing.length = 0;
    submit('Save changes');
    await screen.findByText('Your changes are saved.');

    expect(sent(uploadsKey())).toHaveLength(3);
    expect(sent(photoListKey())).toEqual([
      { photoIds: ['old-1', 'old-2', 'new-1'] },
      { photoIds: ['old-1', 'old-2', 'new-1', 'new-3'] },
    ]);
  });

  it('does not upload a photo again when only setting the photo list failed', async () => {
    let attempts = 0;
    await openEdit({
      [replaceKey]: () => json(editable()),
      ...uploading(),
      [photoListKey()]: () => (++attempts === 1 ? json({}, 503) : json(editable())),
    });
    addPhotos('a.jpg');
    await addedPhotos(3);

    submit('Save changes');
    expect(await screen.findByText("Your changes were saved, but your photo changes weren't. Try again.")).toBeInTheDocument();
    expect(screen.getByText('Not added')).toBeInTheDocument();
    submit('Save changes');
    await screen.findByText('Your changes are saved.');

    expect(sent(uploadsKey())).toHaveLength(1);
    expect(sent(photoListKey())).toHaveLength(2);
  });

  it('does not report success when only a new photo order could not be saved', async () => {
    await openEdit({ [replaceKey]: () => json(editable()), [photoListKey()]: () => json({}, 503) });
    fireEvent.click(screen.getByRole('button', { name: 'Move later, photo 1' }));

    submit('Save changes');

    expect(await screen.findByText("Your changes were saved, but your photo changes weren't. Try again.")).toBeInTheDocument();
    expect(window.location.pathname).toBe(`/listings/${bikeId}/edit`);
  });

  it('leaves the stored photos alone when none of the replacements upload', async () => {
    await openEdit({ [replaceKey]: () => json(editable()), ...uploading(['a.jpg']) });
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 1' }));
    addPhotos('a.jpg');
    await addedPhotos(1);

    submit('Save changes');

    expect(await screen.findByText("Your changes were saved, but your photo changes weren't. Try again.")).toBeInTheDocument();
    expect(sent(photoListKey())).toEqual([]);
  });
});

describe('Editing a listing', () => {
  it('starts from the listing, and saves it unchanged without sending a location', async () => {
    await openEdit({ [replaceKey]: () => json(editable()), [photoListKey()]: () => json(editable()) });

    await vi.waitFor(() => expect(screen.getByRole('heading', { name: 'Edit listing' })).toHaveFocus());
    expect(document.title).toBe('Edit listing · swapr');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Road bike');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Fast');
    expect(selected('Topic')).toBe('electronics');
    expect(selected('Subtopic')).toBe('phones');
    expect(selected('Category')).toBe('smartphones');
    expect(selected('Condition')).toBe('GOOD');
    expect(selected('Value band')).toBe('FROM_25_TO_75');
    expect(screen.getByRole('combobox', { name: 'City' })).toHaveValue('Uster, Zurich, CH');
    expect(screen.getByRole('img', { name: 'Photo 2' })).toHaveAttribute('src', 'https://bucket.test/old-2.jpg');

    submit('Save changes');

    expect(await screen.findByText('Your changes are saved.')).toHaveAttribute('role', 'status');
    expect(window.location.pathname).toBe('/listings');
    expect(sent(replaceKey)).toStrictEqual([
      {
        title: 'Road bike',
        description: 'Fast',
        categoryId: 'smartphones',
        condition: 'GOOD',
        valueBand: 'FROM_25_TO_75',
      },
    ]);
  });

  it('sends a newly picked city', async () => {
    const basel = { id: 'city-basel', name: 'Basel', region: null, countryCode: 'CH', latitude: 47.5, longitude: 7.6 };
    await openEdit({
      'GET /v1/cities?query=Ba': () => json([basel]),
      [replaceKey]: () => json(editable()),
      [photoListKey()]: () => json(editable()),
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'City' }), { target: { value: 'Ba' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Basel, CH' }));

    submit('Save changes');

    await screen.findByText('Your changes are saved.');
    expect(sent(replaceKey)).toEqual([
      expect.objectContaining({
        location: { latitude: 47.5, longitude: 7.6, city: 'Basel', region: null, countryCode: 'CH' },
      }),
    ]);
  });

  it('applies photo changes only on save, and Cancel discards them', async () => {
    await openEdit();
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 1' }));

    fireEvent.click(screen.getByRole('link', { name: 'Cancel' }));

    expect(await screen.findByRole('heading', { name: 'My listings' })).toBeInTheDocument();
    expect(sent(photoListKey())).toEqual([]);
    expect(sent(replaceKey)).toEqual([]);
  });

  it.each([
    ['unknown', () => json({}, 404)],
    ["someone else's", () => json(editable({ ownerId: 'someone-else' }))],
    ['traded', () => json(editable({ status: 'TRADED' }))],
    ['withdrawn', () => json(editable({ status: 'WITHDRAWN' }))],
  ])('says an %s listing cannot be edited', async (_, respond) => {
    serve({ [getKey()]: respond, [mineKey]: mine([]) });

    renderAt(`/listings/${bikeId}/edit`);

    expect(await screen.findByRole('heading', { name: "This listing can't be edited" })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'My listings' })).toHaveLength(2);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('says the same for an ID that is not a listing ID, without asking the service', async () => {
    serve({});

    renderAt('/listings/nonsense/edit');

    expect(await screen.findByRole('heading', { name: "This listing can't be edited" })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.filter(([input]) => String(input).startsWith(listings))).toEqual([]);
  });

  it('offers a retry when the listing fails to load', async () => {
    let attempts = 0;
    serve({ [getKey()]: () => (++attempts === 1 ? json({}, 500) : json(editable())) });
    renderAt(`/listings/${bikeId}/edit`);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load this listing.");

    fireEvent.click(retry);

    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Road bike');
  });

  it("never shows the previous listing's data when moving to another one", async () => {
    const otherId = '00000000-0000-0000-0000-000000000099';
    const pending = deferred();
    await openEdit({ [getKey(otherId)]: pending.handler });

    act(() => {
      window.history.pushState({}, '', `/listings/${otherId}/edit`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it.each([
    ['replacing the details', { [replaceKey]: () => json({}, 409) }],
    ['requesting an upload', { [replaceKey]: () => json(editable()), [uploadsKey()]: () => json({}, 409) }],
    [
      'setting the photos',
      { [replaceKey]: () => json(editable()), ...uploading(), [photoListKey()]: () => json({}, 409) },
    ],
  ])('offers a reload after a conflict while %s', async (_, handlers: Record<string, Handler>) => {
    let loads = 0;
    await openEdit({
      ...handlers,
      [getKey()]: () => json(editable({ title: ++loads === 1 ? 'Road bike' : 'Changed elsewhere' })),
    });
    addPhotos('a.jpg');
    await addedPhotos(3);

    submit('Save changes');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This listing changed since you opened it. Reload it and try again.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Changed elsewhere');
    await addedPhotos(2);
  });
});
