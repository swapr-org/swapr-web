import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  completeProfile,
  deferred,
  json,
  listingServiceUrl,
  renderAt,
  session,
  stubServer,
  tradeServiceUrl,
  validConfig,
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
  return { auth, createClient: vi.fn(() => ({ auth })) };
});

vi.mock('@supabase/supabase-js', () => ({ createClient: supabase.createClient }));

const me = completeProfile.id;
const owner = 'user-2';
const uid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const targetId = uid(1);
const tentId = uid(2);
const lampId = uid(3);
const skisId = uid(4);

const listings = `${listingServiceUrl}/v1/listings`;
const listingKey = (id: string) => `GET ${listings}/${id}`;
const targetKey = listingKey(targetId);
const detailKeyWithPoint = `${targetKey}?latitude=47.3769&longitude=8.5417`;
const availableKey = (userId: string) => `GET ${listingServiceUrl}/v1/users/${userId}/listings?limit=20`;
const offers = `${tradeServiceUrl}/v1/offers`;
const createKey = `POST ${offers}`;
const sentKey = `GET ${offers}/sent?limit=20`;
const receivedKey = `GET ${offers}/received?limit=20`;

function listing(id: string, title: string, ownerId = me, overrides: object = {}) {
  return {
    id,
    ownerId,
    title,
    description: 'Nice',
    condition: 'GOOD',
    city: { name: 'Uster' },
    distanceKm: null,
    photos: [{ id: `photo-${id}`, url: `https://photos.test/${id}` }],
    ...overrides,
  };
}

const target = listing(targetId, 'Road bike', owner);
const tent = listing(tentId, 'Blue tent');
const lamp = listing(lampId, 'Desk lamp', me, { condition: 'NEW', photos: [] });
const skis = listing(skisId, 'Old skis', owner);

function page(items: object[], nextCursor: string | null = null): Handler {
  return () => json({ items, nextCursor });
}

function serve(handlers: Record<string, Handler>) {
  stubServer({ 'GET /v1/users/me': () => json(completeProfile), ...handlers });
}

function calls(key: string) {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}` === key);
}

beforeEach(() => {
  supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('Runtime config', () => {
  it('shows the configuration error screen when the trade-service URL is missing', async () => {
    stubServer({}, { ...validConfig, tradeServiceUrl: undefined });
    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Configuration error' })).toBeInTheDocument();
  });
});

describe('Listing detail', () => {
  it("offers to make an offer first, and to message second, on another user's listing", async () => {
    serve({
      [detailKeyWithPoint]: () => json({ ...target, distanceKm: 3 }),
      [`GET /v1/users/${owner}`]: () => json({ id: owner, displayName: 'Grace', city: { name: 'Uster' } }),
    });
    renderAt(`/listings/${targetId}`);

    const offer = await screen.findByRole('link', { name: 'Make an offer' });
    expect(offer).toHaveAttribute('href', `/listings/${targetId}/offer`);
    expect(offer).toHaveClass('button-primary');
    expect(screen.getByRole('button', { name: 'Message owner' })).toHaveClass('button-secondary');
  });

  it("offers no offer on the user's own listing", async () => {
    serve({ [detailKeyWithPoint]: () => json({ ...target, ownerId: me }) });
    renderAt(`/listings/${targetId}`);

    await screen.findByText('This is your listing');
    expect(screen.queryByRole('link', { name: 'Make an offer' })).not.toBeInTheDocument();
  });
});

const mine = [tent, lamp];
const theirs = [target, skis];

function serveOffer(handlers: Record<string, Handler> = {}) {
  serve({
    [targetKey]: () => json(target),
    [availableKey(me)]: page(mine),
    [availableKey(owner)]: page(theirs),
    [sentKey]: page([]),
    ...handlers,
  });
}

const many = (count: number, ownerId = me, prefix = 'Item') =>
  Array.from({ length: count }, (_, n) =>
    listing(`aaaaaaaa-1111-4111-8111-${String(n).padStart(12, ownerId === me ? '0' : '1')}`, `${prefix} ${n + 1}`, ownerId),
  );

const yours = () => screen.getByRole('group', { name: 'Your items' });
const asked = () => screen.getByRole('group', { name: "Items you're asking for" });
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const pick = (name: string) => fireEvent.click(box(name));
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send offer' }));

async function openOffer() {
  renderAt(`/listings/${targetId}/offer`);
  await screen.findByRole('checkbox', { name: 'Blue tent' });
  await screen.findByRole('checkbox', { name: 'Old skis' });
}

describe('Offer page', () => {
  it('shows both groups of items under its title and focused heading', async () => {
    serveOffer();
    await openOffer();

    const heading = screen.getByRole('heading', { level: 1, name: 'Make an offer' });
    await vi.waitFor(() => expect(heading).toHaveFocus());
    expect(document.title).toBe('Make an offer · swapr');
    expect(yours()).toHaveTextContent('Choose 1 to 5');
    expect(yours()).toHaveTextContent('0 of 5 chosen');
    expect(box('Blue tent')).toHaveAccessibleDescription('Good');
    expect(box('Desk lamp')).toHaveAccessibleDescription('New');
    expect(yours()).toHaveTextContent('No photo');
    expect(asked()).toHaveTextContent('1 of 5 chosen');
    expect(asked()).toHaveTextContent('Road bike');
    expect(within(asked()).getAllByRole('checkbox')).toEqual([box('Old skis')]);
    expect(within(asked()).getAllByText('Road bike')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', `/listings/${targetId}`);
  });

  it('allows 5 of your items and 4 more of theirs', async () => {
    serveOffer({
      [availableKey(me)]: page([tent, ...many(5)]),
      [availableKey(owner)]: page([target, skis, ...many(4, owner, 'Theirs')]),
    });
    await openOffer();

    ['Blue tent', 'Item 1', 'Item 2', 'Item 3', 'Item 4'].forEach(pick);
    ['Old skis', 'Theirs 1', 'Theirs 2', 'Theirs 3'].forEach(pick);

    expect(yours()).toHaveTextContent('5 of 5 chosen');
    expect(box('Item 5')).toBeDisabled();
    expect(box('Blue tent')).toBeEnabled();
    expect(asked()).toHaveTextContent('5 of 5 chosen');
    expect(box('Theirs 4')).toBeDisabled();
    pick('Blue tent');
    expect(box('Item 5')).toBeEnabled();
  });

  it('says when you have nothing to offer, with no send button, and when they have nothing else', async () => {
    serveOffer({ [availableKey(me)]: page([]), [availableKey(owner)]: page([target]) });
    renderAt(`/listings/${targetId}/offer`);

    expect(await screen.findByText('You have no available items to offer.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'List an item' })).toHaveAttribute('href', '/listings/new');
    expect(await screen.findByText('The owner has no other available items.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send offer' })).not.toBeInTheDocument();
  });

  it('loads and fails each group on its own, and can send without the owner group', async () => {
    let attempts = 0;
    serveOffer({
      [availableKey(owner)]: () => (++attempts < 2 ? json({}, 500) : json({ items: theirs, nextCursor: null })),
      [createKey]: () => json({}, 201),
    });
    renderAt(`/listings/${targetId}/offer`);

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load their items.");
    await screen.findByRole('checkbox', { name: 'Blue tent' });
    pick('Blue tent');
    fireEvent.click(within(asked()).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('checkbox', { name: 'Old skis' })).toBeInTheDocument();
    expect(box('Blue tent')).toBeChecked();
  });

  it('sends the offer when only the owner group failed', async () => {
    serveOffer({ [availableKey(owner)]: () => json({}, 500), [createKey]: () => json({}, 201) });
    renderAt(`/listings/${targetId}/offer`);

    await screen.findByRole('alert');
    await screen.findByRole('checkbox', { name: 'Blue tent' });
    pick('Blue tent');
    send();

    await vi.waitFor(() => expect(window.location.pathname).toBe('/offers'));
  });

  it('offers a retry when your items fail to load', async () => {
    let attempts = 0;
    serveOffer({
      [availableKey(me)]: () => (++attempts === 1 ? json({}, 500) : json({ items: mine, nextCursor: null })),
    });
    renderAt(`/listings/${targetId}/offer`);

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your items.");
    fireEvent.click(within(yours()).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('checkbox', { name: 'Blue tent' })).toBeInTheDocument();
  });

  it('loads more of each group, keeping the choices', async () => {
    serveOffer({
      [availableKey(me)]: page([tent], 'm1'),
      [`${availableKey(me)}&cursor=m1`]: page([lamp]),
      [availableKey(owner)]: page([skis], 't1'),
      [`${availableKey(owner)}&cursor=t1`]: page([target, ...many(1, owner, 'Theirs')]),
    });
    await openOffer();
    pick('Blue tent');
    pick('Old skis');

    fireEvent.click(within(yours()).getByRole('button', { name: 'Load more' }));
    fireEvent.click(within(asked()).getByRole('button', { name: 'Load more' }));

    await screen.findByRole('checkbox', { name: 'Desk lamp' });
    await screen.findByRole('checkbox', { name: 'Theirs 1' });
    expect(box('Blue tent')).toBeChecked();
    expect(box('Old skis')).toBeChecked();
    expect(within(asked()).getAllByText('Road bike')).toHaveLength(1);
  });

  it('asks for an item of yours before sending anything', async () => {
    serveOffer();
    await openOffer();
    pick('Old skis');

    send();

    expect(screen.getByRole('alert')).toHaveTextContent('Choose at least one of your items to offer');
    expect(yours()).toHaveAccessibleDescription('Choose at least one of your items to offer');
    expect(calls(createKey)).toHaveLength(0);
    pick('Blue tent');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends the chosen items and shows the message on My offers', async () => {
    const created = deferred();
    serveOffer({ [createKey]: created.handler });
    await openOffer();
    pick('Blue tent');
    pick('Old skis');

    send();

    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    expect(JSON.parse(String(calls(createKey)[0][1]!.body))).toEqual({
      listingId: targetId,
      offeredItemIds: [tentId],
      additionalItemIds: [skisId],
    });
    created.resolve({}, 201);
    expect(await screen.findByText("Your offer for 'Road bike' is sent.")).toHaveAttribute('role', 'status');
    expect(window.location.pathname).toBe('/offers');
  });

  it('stays put when the user has moved on before the offer is sent', async () => {
    const created = deferred();
    serveOffer({ [createKey]: created.handler, [detailKeyWithPoint]: () => json({ ...target, ownerId: me }) });
    await openOffer();
    pick('Blue tent');
    send();

    fireEvent.click(screen.getByRole('link', { name: 'Cancel' }));
    await screen.findByText('This is your listing');
    await act(async () => created.resolve({}, 201));

    expect(window.location.pathname).toBe(`/listings/${targetId}`);
  });

  it('points to My offers when an offer is already pending', async () => {
    serveOffer({ [createKey]: () => json({}, 409) });
    await openOffer();
    pick('Blue tent');

    send();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'You already have a pending offer for this listing. Withdraw it before making a new one.',
    );
    expect(within(alert).getByRole('link', { name: 'My offers' })).toHaveAttribute('href', '/offers');
    pick('Desk lamp');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says the listing is gone when the conflict names it', async () => {
    serveOffer({ [createKey]: () => json({ itemIds: [targetId, tentId] }, 409) });
    await openOffer();
    pick('Blue tent');

    send();

    expect(await screen.findByRole('alert')).toHaveTextContent("This listing isn't available any more.");
    expect(box('Blue tent')).toBeChecked();
  });

  it('names and removes items that are gone, keeping the other choices', async () => {
    let attempts = 0;
    serveOffer({
      [createKey]: () => (++attempts === 1 ? json({ itemIds: [tentId, skisId] }, 409) : json({}, 201)),
    });
    await openOffer();
    ['Blue tent', 'Desk lamp', 'Old skis'].forEach(pick);

    send();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("'Blue tent' isn't available any more");
    expect(alert).toHaveTextContent("'Old skis' isn't available any more");
    expect(screen.queryByRole('checkbox', { name: 'Blue tent' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Old skis' })).not.toBeInTheDocument();
    expect(box('Desk lamp')).toBeChecked();
    expect(yours()).toHaveTextContent('1 of 5 chosen');
    send();
    await vi.waitFor(() => expect(window.location.pathname).toBe('/offers'));
    expect(JSON.parse(String(calls(createKey)[1][1]!.body))).toMatchObject({
      offeredItemIds: [lampId],
      additionalItemIds: [],
    });
  });

  it('keeps the choices on any other failure and clears the message on the next send', async () => {
    const retry = deferred();
    let attempts = 0;
    serveOffer({ [createKey]: () => (++attempts === 1 ? json({}, 503) : retry.handler()) });
    await openOffer();
    pick('Blue tent');

    send();

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't send your offer. Try again.");
    expect(box('Blue tent')).toBeChecked();
    send();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("shows no form on the user's own listing", async () => {
    serveOffer({ [targetKey]: () => json({ ...target, ownerId: me }) });
    renderAt(`/listings/${targetId}/offer`);

    expect(await screen.findByText("You can't make an offer on your own listing")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to your listing' })).toHaveAttribute('href', `/listings/${targetId}`);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send offer' })).not.toBeInTheDocument();
  });

  it.each([
    ['a missing listing', targetId],
    ['a bad ID', 'nonsense'],
  ])('says %s is not available', async (_case, id) => {
    serveOffer({ [targetKey]: () => json({}, 404) });
    renderAt(`/listings/${id}/offer`);

    expect(await screen.findByRole('heading', { name: "This listing isn't available" })).toBeInTheDocument();
  });

  it('shows Loading, then a failure that can be retried', async () => {
    const failure = deferred();
    let attempts = 0;
    serveOffer({ [targetKey]: () => (++attempts === 1 ? failure.handler() : json(target)) });
    renderAt(`/listings/${targetId}/offer`);

    await screen.findByRole('heading', { name: 'Make an offer' });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    failure.resolve({}, 500);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this listing.");
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('checkbox', { name: 'Blue tent' })).toBeInTheDocument();
  });
});

const sentOfferId = uid(5);
const otherOfferId = uid(6);

function offer(overrides: object = {}) {
  return {
    id: sentOfferId,
    offererId: me,
    recipientId: owner,
    listingId: targetId,
    offeredItemIds: [tentId],
    requestedItemIds: [targetId, skisId],
    status: 'PENDING',
    createdAt: '2026-12-20T12:00:00Z',
    updatedAt: '2026-12-20T12:00:00Z',
    ...overrides,
  };
}

const personKey = `GET /v1/users/${owner}`;

function serveOffers(handlers: Record<string, Handler> = {}) {
  serve({
    [personKey]: () => json({ id: owner, displayName: 'Grace', city: { name: 'Uster' } }),
    [targetKey]: () => json(target),
    [listingKey(tentId)]: () => json(tent),
    [listingKey(skisId)]: () => json(skis),
    [listingKey(lampId)]: () => json(lamp),
    [sentKey]: page([offer()]),
    [receivedKey]: page([offer({ offererId: owner, recipientId: me })]),
    ...handlers,
  });
}

const row = (name = 'Grace') => screen.getByRole('heading', { level: 2, name }).closest('li')!;
const items = (name: string) => within(screen.getByRole('list', { name }));

async function loadedRow() {
  await screen.findByRole('link', { name: 'Road bike' });
  await screen.findByRole('heading', { level: 2, name: 'Grace' });
  return row();
}

describe('My offers', () => {
  it('opens from the header on Sent and switches to Received', async () => {
    serveOffers({ 'GET /v1/taxonomy': () => json([]) });
    renderAt('/listings/new');

    fireEvent.click(await screen.findByRole('link', { name: 'My offers' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'My offers' });
    await vi.waitFor(() => expect(heading).toHaveFocus());
    expect(document.title).toBe('Sent offers · swapr');
    expect(screen.getByRole('link', { name: 'Sent' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Received' })).not.toHaveAttribute('aria-current');

    fireEvent.click(screen.getByRole('link', { name: 'Received' }));

    await screen.findByRole('list', { name: 'They offer' });
    expect(document.title).toBe('Received offers · swapr');
    expect(window.location.pathname).toBe('/offers/received');
    expect(screen.getByRole('link', { name: 'Received' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Sent' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'My offers' })).toHaveClass('active');
  });

  it.each([
    ['/offers', 'You offer', 'You ask for'],
    ['/offers/received', 'They offer', 'They ask for'],
  ])('shows each offer on %s with the person, date, status and both sides', async (path, offered, wanted) => {
    serveOffers();
    renderAt(path);

    const shown = await loadedRow();
    expect(shown).toHaveTextContent('Dec 20, 2026');
    expect(shown).toHaveTextContent('Pending');
    const tentLink = await items(offered).findByRole('link', { name: 'Blue tent' });
    expect(tentLink).toHaveAttribute('href', `/listings/${tentId}`);
    expect(tentLink.querySelector('img')).toHaveAttribute('src', `https://photos.test/${tentId}`);
    expect(await items(wanted).findByRole('link', { name: 'Old skis' })).toBeInTheDocument();
    expect(items(wanted).getByRole('link', { name: 'Road bike' })).toBeInTheDocument();
  });

  it('looks up each item and person once', async () => {
    serveOffers({ [sentKey]: page([offer(), offer({ id: otherOfferId, status: 'DECLINED' })]) });
    renderAt('/offers');

    await vi.waitFor(() => expect(screen.getAllByRole('link', { name: 'Road bike' })).toHaveLength(2));
    expect(calls(targetKey)).toHaveLength(1);
    expect(calls(`GET https://user-service-qa.onrender.com/v1/users/${owner}`)).toHaveLength(1);
  });

  it('says when an item is gone or could not be loaded', async () => {
    serveOffers({
      [targetKey]: () => json({}, 404),
      [listingKey(skisId)]: () => json({}, 500),
    });
    renderAt('/offers');

    expect(await screen.findByText('No longer available')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /No longer available/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: "Couldn't load listing" })).toHaveAttribute(
      'href',
      `/listings/${skisId}`,
    );
  });

  it.each([
    ['ACCEPTED', 'Accepted'],
    ['DECLINED', 'Declined'],
    ['WITHDRAWN', 'Withdrawn'],
    ['CANCELLED', 'Cancelled: an item is no longer available'],
    ['INVALID', 'No longer valid: an item is no longer available'],
  ])('labels a %s offer, without a Withdraw button', async (status, label) => {
    serveOffers({ [sentKey]: page([offer({ status })]) });
    renderAt('/offers');

    expect(within(await loadedRow()).getByText(label)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Withdraw/ })).not.toBeInTheDocument();
  });

  it('keeps received offers read-only', async () => {
    serveOffers();
    renderAt('/offers/received');

    await loadedRow();
    expect(within(row()).queryByRole('button')).not.toBeInTheDocument();
  });

  it('links to Browse when nothing was sent', async () => {
    serveOffers({ [sentKey]: page([]) });
    renderAt('/offers');

    expect(await screen.findByText("You haven't sent any offers yet.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse nearby items' })).toHaveAttribute('href', '/browse');
  });

  it('says where received offers appear', async () => {
    serveOffers({ [receivedKey]: page([]) });
    renderAt('/offers/received');

    expect(await screen.findByText('Offers on your listings appear here.')).toBeInTheDocument();
  });

  it('shows Loading, then a failure that can be retried', async () => {
    const failure = deferred();
    let attempts = 0;
    serveOffers({
      [sentKey]: () => (++attempts === 1 ? failure.handler() : json({ items: [offer()], nextCursor: null })),
    });
    renderAt('/offers');

    await screen.findByRole('heading', { name: 'My offers' });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    failure.resolve({}, 500);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your offers.");
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await loadedRow()).toBeInTheDocument();
  });

  it.each([
    ['/offers', sentKey],
    ['/offers/received', receivedKey],
  ])('loads more offers on %s', async (path, key) => {
    serveOffers({
      [key]: page([offer()], 'c1'),
      [`${key}&cursor=c1`]: page([offer({ id: otherOfferId, status: 'DECLINED' })]),
    });
    renderAt(path);

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Declined')).toBeInTheDocument();
    expect(screen.getByText('1 more offer loaded')).toHaveAttribute('role', 'status');
  });
});

const withdrawKey = `POST ${offers}/${sentOfferId}/withdraw`;

async function openWithdraw() {
  renderAt('/offers');
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw offer for Road bike' }));
  return screen.getByRole('dialog');
}

const confirm = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw offer' }));

describe('Withdrawing an offer', () => {
  it('asks first, and Keep offer closes the dialog without a request', async () => {
    serveOffers();

    const dialog = await openWithdraw();
    expect(dialog).toHaveTextContent("Withdraw your offer for 'Road bike'? You can't undo this.");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep offer' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls(withdrawKey)).toHaveLength(0);
  });

  it('marks the row withdrawn, says so and focuses the row', async () => {
    const pending = deferred();
    serveOffers({ [withdrawKey]: pending.handler });

    const dialog = await openWithdraw();
    confirm(dialog);
    expect(within(dialog).getByRole('button', { name: 'Withdrawing…' })).toBeDisabled();
    pending.resolve(offer({ status: 'WITHDRAWN' }));

    expect(await screen.findByText("Your offer for 'Road bike' is withdrawn.")).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(row()).getByText('Withdrawn')).toBeInTheDocument();
    expect(within(row()).queryByRole('button')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(row()).toHaveFocus());
  });

  it.each([409, 404])('says the offer cannot be withdrawn on a %s and reloads the list', async (status) => {
    let loads = 0;
    serveOffers({
      [sentKey]: () => json({ items: [offer({ status: ++loads === 1 ? 'PENDING' : 'DECLINED' })], nextCursor: null }),
      [withdrawKey]: () => json({}, status),
    });

    confirm(await openWithdraw());

    expect(await screen.findByText('Declined')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("This offer can't be withdrawn any more");
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the dialog open with an error on any other failure', async () => {
    serveOffers({ [withdrawKey]: () => json({}, 500) });

    const dialog = await openWithdraw();
    confirm(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Couldn't withdraw this offer. Try again.");
    expect(within(dialog).getByRole('button', { name: 'Withdraw offer' })).toBeEnabled();
  });
});
