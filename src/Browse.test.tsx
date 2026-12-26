import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  completeProfile,
  json,
  listingServiceUrl,
  renderAt,
  session,
  stubServer,
  type Handler,
} from './testSupport';

const supabase = vi.hoisted(() => {
  const listeners = new Set<(event: string, session: null) => void>();
  const auth = {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn((listener: (event: string, session: null) => void) => {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    }),
    signOut: vi.fn(async () => {
      listeners.forEach((listener) => listener('SIGNED_OUT', null));
      return { error: null };
    }),
  };
  return { auth, createClient: vi.fn(() => ({ auth })) };
});

vi.mock('@supabase/supabase-js', () => ({ createClient: supabase.createClient }));

const bikeId = '11111111-1111-4111-8111-111111111111';
const lampId = '22222222-2222-4222-8222-222222222222';
const ownerId = '33333333-3333-4333-8333-333333333333';

const city = { name: 'Uster', region: 'Zurich', countryCode: 'CH' };

function card(overrides: object = {}) {
  return {
    id: bikeId,
    ownerId,
    title: 'Road bike',
    description: 'Fast',
    categoryId: 'phones',
    condition: 'GOOD',
    city,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    distanceKm: 3,
    coverPhoto: { id: 'photo-1', url: 'https://photos.test/1' },
    ...overrides,
  };
}

const lamp = card({ id: lampId, title: 'Desk lamp', coverPhoto: null });

function detail(overrides: object = {}) {
  return {
    ...card(),
    description: 'Fast.\nBarely used.',
    photos: [{ id: 'photo-1', url: 'https://photos.test/1' }],
    ...overrides,
  };
}

const owner = { id: ownerId, displayName: 'Grace', city: { name: 'Winterthur', region: null, countryCode: 'CH' } };

function node(id: string, name: string, children: object[] = []) {
  return { id, name, leaf: children.length === 0, children };
}

const taxonomy = [
  node('electronics', 'Electronics', [node('phones', 'Phones', [node('smartphones', 'Smartphones')])]),
  node('books', 'Books', [node('fiction', 'Fiction')]),
];

const point = 'latitude=47.3769&longitude=8.5417';

function browseKey(extra = '') {
  return `GET ${listingServiceUrl}/v1/listings?${point}&radiusKm=40&limit=20${extra}`;
}

function detailKey(id: string) {
  return `GET ${listingServiceUrl}/v1/listings/${id}?${point}`;
}

const ownerKey = `GET /v1/users/${ownerId}`;

function page(items: object[], nextCursor: string | null = null): Handler {
  return () => json({ items, nextCursor });
}

function serve(handlers: Record<string, Handler>) {
  stubServer({
    'GET /v1/users/me': () => json(completeProfile),
    'GET /v1/taxonomy': () => json(taxonomy),
    ...handlers,
  });
}

function requested(): string[] {
  return vi.mocked(fetch).mock.calls.map(([input]) => String(input));
}

function deferred() {
  let resolve: (response: Response) => void = () => {};
  const response = new Promise<Response>((done) => (resolve = done));
  return { handler: () => response, resolve: (body: unknown, status?: number) => resolve(json(body, status)) };
}

function choose(label: string, value: string) {
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
}

function resultsStatus() {
  return within(screen.getByRole('main')).getByRole('status');
}

function selected(label: string) {
  return screen.getByRole<HTMLSelectElement>('combobox', { name: label }).value;
}

beforeEach(() => {
  supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('getting to Browse', () => {
  it.each(['Browse', 'Browse nearby items'])('opens from the %s link on Home', async (name) => {
    serve({ [browseKey()]: page([card()]) });
    renderAt('/');

    fireEvent.click(await screen.findByRole('link', { name }));

    expect(await screen.findByRole('heading', { name: 'Browse' })).toHaveFocus();
    expect(window.location.pathname).toBe('/browse');
    expect(document.title).toBe('Browse · swapr');
  });

  it.each(['/browse', `/listings/${bikeId}`])(
    'sends a user with an incomplete profile from %s to the profile, with no Browse link',
    async (path) => {
      serve({ 'GET /v1/users/me': () => json({ ...completeProfile, city: null }) });
      renderAt(path);

      expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Browse' })).not.toBeInTheDocument();
    },
  );
});

describe('Browse results', () => {
  it('asks for listings around the profile city and says where they are from', async () => {
    serve({ [browseKey()]: page([card()]) });
    renderAt('/browse');

    await screen.findByRole('link', { name: /Road bike/ });
    expect(fetch).toHaveBeenCalledWith(
      browseKey().replace('GET ', ''),
      expect.objectContaining({ headers: { Authorization: 'Bearer access-token-1' } }),
    );
    expect(screen.getByText('Within 40 km of Zürich')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change on your profile' })).toHaveAttribute('href', '/profile');
  });

  it('shows each listing as one link with its photo, condition, city and distance', async () => {
    serve({ [browseKey()]: page([card(), lamp]) });
    renderAt('/browse');

    const bike = await screen.findByRole('link', { name: /Road bike/ });
    expect(bike).toHaveAttribute('href', `/listings/${bikeId}`);
    expect(within(bike).getByRole('img', { name: 'Road bike' })).toHaveAttribute('src', 'https://photos.test/1');
    expect(bike).toHaveTextContent('Good');
    expect(bike).toHaveTextContent('Uster');
    expect(bike).toHaveTextContent('~3 km away');
    const second = screen.getByRole('link', { name: /Desk lamp/ });
    expect(second).toHaveTextContent('No photo');
    expect(within(second).queryByRole('img')).not.toBeInTheDocument();
  });

  it.each([
    ['NEW', 'New'],
    ['LIKE_NEW', 'Like new'],
    ['FAIR', 'Fair'],
    ['POOR', 'Poor'],
  ])('labels the condition %s as %s', async (condition, label) => {
    serve({ [browseKey()]: page([card({ condition })]) });
    renderAt('/browse');

    expect(await screen.findByText(label)).toBeInTheDocument();
  });

  it('shows the placeholder when a photo fails to load', async () => {
    serve({ [browseKey()]: page([card()]) });
    renderAt('/browse');

    fireEvent.error(await screen.findByRole('img', { name: 'Road bike' }));

    expect(screen.getByText('No photo')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('appends the next page on Load more, announces it and drops the button at the end', async () => {
    const next = deferred();
    serve({ [browseKey()]: page([card()], 'c+1/='), [browseKey('&cursor=c%2B1%2F%3D')]: next.handler });
    renderAt('/browse');

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(screen.getByRole('button', { name: 'Loading more…' })).toBeDisabled();
    next.resolve({ items: [lamp], nextCursor: null });

    expect(await screen.findByRole('link', { name: /Desk lamp/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(resultsStatus()).toHaveTextContent('1 more listing loaded');
    expect(screen.queryByRole('button', { name: /Load/ })).not.toBeInTheDocument();
  });

  it('keeps the loaded cards when the next page fails, and retries it', async () => {
    let attempts = 0;
    serve({
      [browseKey()]: page([card()], 'c1'),
      [browseKey('&cursor=c1')]: () => (++attempts === 1 ? json({}, 500) : json({ items: [lamp], nextCursor: null })),
    });
    renderAt('/browse');

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load more listings.");
    expect(screen.getByRole('link', { name: /Road bike/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('link', { name: /Desk lamp/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows Loading, then a failure that can be retried', async () => {
    const first = deferred();
    let attempts = 0;
    serve({
      [browseKey()]: () => (++attempts === 1 ? first.handler() : json({ items: [card()], nextCursor: null })),
    });
    renderAt('/browse');

    await screen.findByRole('heading', { name: 'Browse' });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    first.resolve({}, 500);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load listings.");

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
  });

  it('signs the user out when listing-service answers 401', async () => {
    serve({ [browseKey()]: () => json({}, 401) });
    renderAt('/browse');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(supabase.auth.signOut).toHaveBeenCalled();
  });

  it('suggests a wider radius when nothing is nearby', async () => {
    serve({ [browseKey()]: page([]) });
    renderAt('/browse');

    expect(await screen.findByText('No listings within 40 km of Zürich.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try a wider radius' })).toHaveAttribute('href', '/profile');
    expect(screen.queryByRole('button', { name: 'Clear the category' })).not.toBeInTheDocument();
  });

  it('offers to clear the category when the filtered results are empty', async () => {
    serve({ [browseKey('&categoryId=books')]: page([]), [browseKey()]: page([card()]) });
    renderAt('/browse?category=books');

    expect(await screen.findByText('No listings in this category within 40 km of Zürich.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the category' }));

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(window.location.search).toBe('');
    expect(selected('Topic')).toBe('');
  });
});

describe('Category filter', () => {
  it('narrows level by level, keeps the deepest pick in the URL and falls back to the parent on All', async () => {
    serve({
      [browseKey()]: page([card()]),
      [browseKey('&categoryId=electronics')]: page([card({ title: 'Any electronics' })]),
      [browseKey('&categoryId=phones')]: page([card({ title: 'Any phone' })]),
      [browseKey('&categoryId=smartphones')]: page([card({ title: 'A smartphone' })]),
    });
    renderAt('/browse');
    await screen.findByRole('combobox', { name: 'Topic' });
    expect(selected('Topic')).toBe('');
    expect(screen.queryByRole('combobox', { name: 'Subtopic' })).not.toBeInTheDocument();

    choose('Topic', 'electronics');
    expect(window.location.search).toBe('?category=electronics');
    expect(await screen.findByRole('link', { name: /Any electronics/ })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Category' })).not.toBeInTheDocument();

    choose('Subtopic', 'phones');
    expect(await screen.findByRole('link', { name: /Any phone/ })).toBeInTheDocument();

    choose('Category', 'smartphones');
    expect(window.location.search).toBe('?category=smartphones');
    expect(await screen.findByRole('link', { name: /A smartphone/ })).toBeInTheDocument();

    choose('Category', '');
    expect(window.location.search).toBe('?category=phones');

    choose('Topic', '');
    expect(window.location.search).toBe('');
    expect(screen.queryByRole('combobox', { name: 'Subtopic' })).not.toBeInTheDocument();
  });

  it('announces loading, loaded and empty results in one status region when the category changes', async () => {
    const electronics = deferred();
    serve({
      [browseKey()]: page([card(), lamp]),
      [browseKey('&categoryId=electronics')]: electronics.handler,
      [browseKey('&categoryId=books')]: page([]),
    });
    renderAt('/browse');
    await screen.findByRole('combobox', { name: 'Topic' });
    const status = resultsStatus();
    await waitFor(() => expect(status).toHaveTextContent('2 listings loaded'));

    choose('Topic', 'electronics');
    expect(status).toHaveTextContent('Loading…');

    electronics.resolve({ items: [card()], nextCursor: null });
    await waitFor(() => expect(status).toHaveTextContent('1 listing loaded'));

    choose('Topic', 'books');
    await waitFor(() => expect(status).toHaveTextContent('No listings in this category within 40 km of Zürich.'));
    expect(status).toBeInTheDocument();
  });

  it('restores the selects and results from the URL', async () => {
    serve({ [browseKey('&categoryId=smartphones')]: page([card()]) });
    renderAt('/browse?category=smartphones');

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(selected('Topic')).toBe('electronics');
    expect(selected('Subtopic')).toBe('phones');
    expect(selected('Category')).toBe('smartphones');
  });

  it('ignores a category that is not in the taxonomy', async () => {
    serve({ [browseKey()]: page([card()]) });
    renderAt('/browse?category=gone');

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(selected('Topic')).toBe('');
  });

  it('still browses when the categories cannot be loaded, and offers a retry', async () => {
    let attempts = 0;
    serve({
      'GET /v1/taxonomy': () => (++attempts === 1 ? json({}, 500) : json(taxonomy)),
      [browseKey()]: page([card()]),
    });
    renderAt('/browse');

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(await screen.findByText("Couldn't load categories.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('combobox', { name: 'Topic' })).toBeInTheDocument();
  });

  it('never shows or appends a response for an earlier category', async () => {
    const morePage = deferred();
    const electronics = deferred();
    serve({
      [browseKey()]: page([card()], 'c1'),
      [browseKey('&cursor=c1')]: morePage.handler,
      [browseKey('&categoryId=electronics')]: electronics.handler,
      [browseKey('&categoryId=books')]: page([card({ title: 'A novel' })]),
    });
    renderAt('/browse');
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await screen.findByRole('combobox', { name: 'Topic' });

    choose('Topic', 'electronics');
    choose('Topic', 'books');
    await screen.findByRole('link', { name: /A novel/ });
    morePage.resolve({ items: [lamp], nextCursor: null });
    electronics.resolve({ items: [card({ title: 'A radio' })], nextCursor: null });
    await new Promise((done) => setTimeout(done, 0));

    expect(screen.queryByRole('link', { name: /Desk lamp|A radio|Road bike/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /A novel/ })).toBeInTheDocument();
  });
});

describe('Listing detail', () => {
  it('shows the listing and its owner', async () => {
    serve({ [detailKey(bikeId)]: () => json(detail()), [ownerKey]: () => json(owner) });
    renderAt(`/listings/${bikeId}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'Road bike' })).toHaveFocus();
    expect(document.title).toBe('Road bike · swapr');
    expect(screen.getByRole('img', { name: 'Road bike' })).toHaveAttribute('src', 'https://photos.test/1');
    expect(screen.getByText('Good')).toBeInTheDocument();
    expect(screen.getByText('~3 km away')).toBeInTheDocument();
    expect(screen.getByText('Uster')).toBeInTheDocument();
    expect(screen.getByText(/Barely used/).textContent).toBe('Fast.\nBarely used.');
    const listedBy = screen.getByRole('region', { name: 'Listed by' });
    expect(await within(listedBy).findByText('Grace')).toBeInTheDocument();
    expect(listedBy).toHaveTextContent('Winterthur');
    expect(screen.queryByRole('button', { name: /Photo/ })).not.toBeInTheDocument();
  });

  it('switches the large photo with a thumbnail per photo', async () => {
    const photos = [1, 2, 3].map((n) => ({ id: `photo-${n}`, url: `https://photos.test/${n}` }));
    serve({ [detailKey(bikeId)]: () => json(detail({ photos })), [ownerKey]: () => json(owner) });
    renderAt(`/listings/${bikeId}`);

    const first = await screen.findByRole('button', { name: 'Photo 1 of 3' });
    const third = screen.getByRole('button', { name: 'Photo 3 of 3' });
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(third).not.toHaveAttribute('aria-current');

    fireEvent.click(third);

    expect(screen.getByRole('img', { name: 'Road bike' })).toHaveAttribute('src', 'https://photos.test/3');
    expect(third).toHaveAttribute('aria-current', 'true');
    expect(first).not.toHaveAttribute('aria-current');
  });

  it('shows the placeholder when the listing has no photos', async () => {
    serve({ [detailKey(bikeId)]: () => json(detail({ photos: [] })), [ownerKey]: () => json(owner) });
    renderAt(`/listings/${bikeId}`);

    expect(await screen.findByText('No photo')).toBeInTheDocument();
  });

  it('keeps the listing visible while the owner fails to load, and retries the owner', async () => {
    let attempts = 0;
    serve({
      [detailKey(bikeId)]: () => json(detail()),
      [ownerKey]: () => (++attempts === 1 ? json({}, 500) : json(owner)),
    });
    renderAt(`/listings/${bikeId}`);

    expect(await screen.findByText("Couldn't load this profile.")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Road bike' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Grace')).toBeInTheDocument();
  });

  it('says the profile is not available when the owner is not found', async () => {
    serve({ [detailKey(bikeId)]: () => json(detail()), [ownerKey]: () => json({}, 404) });
    renderAt(`/listings/${bikeId}`);

    expect(await screen.findByText("This profile isn't available.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('marks the user own listing without distance, owner, value band or status', async () => {
    const mine = detail({ ownerId: completeProfile.id, distanceKm: undefined, valueBand: 'MEDIUM', status: 'ACTIVE' });
    serve({ [detailKey(bikeId)]: () => json(mine) });
    renderAt(`/listings/${bikeId}`);

    expect(await screen.findByText('This is your listing')).toBeInTheDocument();
    expect(screen.queryByText(/km away|Listed by|medium|active/i)).not.toBeInTheDocument();
    expect(requested().filter((url) => url.includes('/v1/users/'))).toEqual([expect.stringContaining('/v1/users/me')]);
  });

  it.each([
    ['an unknown ID', bikeId],
    ['an ID that is not a UUID', 'not-a-uuid'],
  ])('says %s is not available, with a way back to Browse', async (_case, id) => {
    serve({ [detailKey(bikeId)]: () => json({}, 404) });
    renderAt(`/listings/${id}`);

    expect(await screen.findByRole('heading', { name: "This listing isn't available" })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Browse other listings' })).toHaveAttribute('href', '/browse');
    expect(requested().filter((url) => url.includes('not-a-uuid'))).toEqual([]);
  });

  it('offers a retry when the listing fails to load', async () => {
    let attempts = 0;
    serve({
      [detailKey(bikeId)]: () => (++attempts === 1 ? json({}, 500) : json(detail())),
      [ownerKey]: () => json(owner),
    });
    renderAt(`/listings/${bikeId}`);

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this listing.");

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'Road bike' })).toBeInTheDocument();
  });

  it('never shows the previous listing after moving to another ID', async () => {
    const second = deferred();
    serve({
      [detailKey(bikeId)]: () => json(detail()),
      [detailKey(lampId)]: second.handler,
      [ownerKey]: () => json(owner),
    });
    renderAt(`/listings/${bikeId}`);
    await screen.findByText('Grace');

    window.history.pushState({}, '', `/listings/${lampId}`);
    fireEvent.popState(window);

    expect(screen.queryByText('Road bike')).not.toBeInTheDocument();
    expect(screen.queryByText('Grace')).not.toBeInTheDocument();
    second.resolve(detail({ id: lampId, title: 'Desk lamp' }));
    expect(await screen.findByRole('heading', { name: 'Desk lamp' })).toBeInTheDocument();
  });
});
