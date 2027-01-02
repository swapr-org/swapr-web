import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  completeProfile,
  deferred,
  feedKey,
  json,
  listingServiceUrl,
  renderAt,
  requested,
  session,
  stubServer,
  type Handler,
} from './testSupport';

const supabase = vi.hoisted(() => {
  const auth = {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
  };
  return { auth, createClient: vi.fn(() => ({ auth })) };
});

vi.mock('@supabase/supabase-js', () => ({ createClient: supabase.createClient }));

const bikeId = '11111111-1111-4111-8111-111111111111';
const lampId = '22222222-2222-4222-8222-222222222222';

function detail(id: string, title: string, overrides: object = {}) {
  return {
    id,
    ownerId: '33333333-3333-4333-8333-333333333333',
    title,
    description: 'Used',
    condition: 'GOOD',
    city: { name: 'Uster' },
    photos: [{ id: 'photo-1', url: `https://photos.test/${id}` }],
    ...overrides,
  };
}

const bike = detail(bikeId, 'Road bike');
const lamp = detail(lampId, 'Desk lamp', { condition: 'LIKE_NEW', photos: [] });

function detailKey(id: string) {
  return `GET ${listingServiceUrl}/v1/listings/${id}`;
}

function feed(ids: string[], nextCursor: string | null = null): Handler {
  return () => json({ items: ids.map((listingId, index) => ({ listingId, distanceKm: index + 3 })), nextCursor });
}

let endNear = false;
const observers = new Map<object, IntersectionObserverCallback>();

function report(observer: object, callback: IntersectionObserverCallback) {
  callback([{ isIntersecting: endNear } as IntersectionObserverEntry], observer as IntersectionObserver);
}

class FakeIntersectionObserver {
  constructor(private callback: IntersectionObserverCallback) {}

  observe() {
    observers.set(this, this.callback);
    queueMicrotask(() => observers.has(this) && report(this, this.callback));
  }

  disconnect() {
    observers.delete(this);
  }
}

function scrollEnd(near: boolean) {
  endNear = near;
  act(() => observers.forEach((callback, observer) => report(observer, callback)));
}

function pageKey(cursor: string) {
  return `${feedKey}&cursor=${cursor}`;
}

function feedRequests() {
  return requested().filter((url) => url.includes('/v1/feed'));
}

function settle() {
  return act(() => new Promise((done) => setTimeout(done, 0)));
}

function mainStatuses() {
  return within(screen.getByRole('main')).getAllByRole('status');
}

function serve(handlers: Record<string, Handler>) {
  stubServer({
    'GET /v1/users/me': () => json(completeProfile),
    [detailKey(bikeId)]: () => json(bike),
    [detailKey(lampId)]: () => json(lamp),
    ...handlers,
  });
}

beforeEach(() => {
  endNear = false;
  observers.clear();
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('Home feed', () => {
  it('asks feed-service for the feed and says where it is picked from', async () => {
    serve({ [feedKey]: feed([bikeId]) });
    renderAt('/');

    await screen.findByRole('link', { name: /Road bike/ }, { timeout: 5000 });
    expect(fetch).toHaveBeenCalledWith(
      feedKey.replace('GET ', ''),
      expect.objectContaining({ headers: { Authorization: 'Bearer access-token-1' } }),
    );
    expect(screen.getByRole('heading', { name: 'Home' })).toHaveFocus();
    expect(document.title).toBe('Home · swapr');
    expect(screen.getByText('Picked for you within 40 km of Zürich')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse nearby items' })).toHaveAttribute('href', '/browse');
    expect(screen.queryByText(/trade your own for them/)).not.toBeInTheDocument();
  });

  it('shows one card link per item in feed order, with the distance from the feed', async () => {
    serve({ [feedKey]: feed([lampId, bikeId]) });
    renderAt('/');

    const bikeCard = await screen.findByRole('link', { name: /Road bike/ });
    const lampCard = await screen.findByRole('link', { name: /Desk lamp/ });
    const cards = within(screen.getByRole('main')).getAllByRole('link', { name: /km away/ });
    expect(cards).toEqual([lampCard, bikeCard]);
    expect(bikeCard).toHaveAttribute('href', `/listings/${bikeId}`);
    expect(within(bikeCard).getByRole('img', { name: 'Road bike' })).toHaveAttribute(
      'src',
      `https://photos.test/${bikeId}`,
    );
    expect(bikeCard).toHaveTextContent('Good');
    expect(bikeCard).toHaveTextContent('Uster');
    expect(bikeCard).toHaveTextContent('~4 km away');
    expect(lampCard).toHaveTextContent('Like new');
    expect(lampCard).toHaveTextContent('~3 km away');
    expect(lampCard).toHaveTextContent('No photo');
  });
});

describe('Feed states', () => {
  it('shows Loading, then a failure that can be retried', async () => {
    const first = deferred();
    let attempts = 0;
    serve({ [feedKey]: () => (++attempts === 1 ? first.handler() : feed([bikeId])()) });
    renderAt('/');

    await screen.findByRole('heading', { name: 'Home' });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    first.resolve({}, 409);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your feed.");

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('shows each card as soon as its own details arrive', async () => {
    const slow = deferred();
    serve({ [feedKey]: feed([bikeId, lampId]), [detailKey(bikeId)]: slow.handler });
    renderAt('/');

    await screen.findByRole('link', { name: /Desk lamp/ });
    const [pending] = screen.getAllByRole('listitem');
    expect(pending).toHaveTextContent('Loading…');

    slow.resolve(bike);

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('drops an item whose listing is gone, without a message', async () => {
    serve({ [feedKey]: feed([bikeId, lampId]), [detailKey(bikeId)]: () => json({}, 404) });
    renderAt('/');

    await screen.findByRole('link', { name: /Desk lamp/ });

    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('retries only the card whose details failed', async () => {
    let attempts = 0;
    serve({
      [feedKey]: feed([bikeId, lampId]),
      [detailKey(bikeId)]: () => (++attempts === 1 ? json({}, 500) : json(bike)),
    });
    renderAt('/');

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this listing.");
    await screen.findByRole('link', { name: /Desk lamp/ });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('link', { name: /Road bike/ })).toBeInTheDocument();
    expect(requested().filter((url) => url.endsWith(lampId))).toHaveLength(1);
  });

  it.each([
    ['the feed is empty', []],
    ['every item is dropped', [bikeId]],
  ])('suggests a wider radius when %s', async (_case, ids) => {
    serve({ [feedKey]: feed(ids), [detailKey(bikeId)]: () => json({}, 404) });
    renderAt('/');

    expect(await screen.findByText('Nothing to show within 40 km of Zürich right now.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try a wider radius' })).toHaveAttribute('href', '/profile');
  });
});

describe('Loading more of the feed', () => {
  const plantId = '44444444-4444-4444-8444-444444444444';
  const plantKey = detailKey(plantId);
  const plant = () => json(detail(plantId, 'Fern'));

  it('loads the next page once the end comes near, one request at a time, and announces it', async () => {
    const second = deferred();
    serve({ [feedKey]: feed([bikeId], 'c1'), [pageKey('c1')]: second.handler });
    renderAt('/');
    await screen.findByRole('link', { name: /Road bike/ });
    const [status] = mainStatuses();
    expect(status).toHaveTextContent('1 listing loaded');
    await settle();
    expect(feedRequests()).toHaveLength(1);

    scrollEnd(true);
    scrollEnd(true);

    expect(screen.getByRole('button', { name: 'Loading more…' })).toBeDisabled();
    expect(feedRequests()).toHaveLength(2);
    second.resolve({ items: [{ listingId: lampId, distanceKm: 9 }], nextCursor: null });
    expect(await screen.findByRole('link', { name: /Desk lamp/ })).toBeInTheDocument();
    expect(status).toHaveTextContent('1 more listing loaded');
    expect(screen.queryByRole('button', { name: /Load/ })).not.toBeInTheDocument();
  });

  it('keeps loading while the end is still near, without repeating an item, until there is no cursor', async () => {
    serve({
      [feedKey]: feed([bikeId], 'c1'),
      [pageKey('c1')]: feed([bikeId, lampId], 'c2'),
      [pageKey('c2')]: feed([plantId]),
      [plantKey]: plant,
    });
    endNear = true;
    renderAt('/');

    expect(await screen.findByRole('link', { name: /Fern/ })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Road bike/ })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Desk lamp/ })).toBeInTheDocument();
    expect(feedRequests()).toHaveLength(3);
  });

  it('loads on the Load more button', async () => {
    serve({ [feedKey]: feed([bikeId], 'c1'), [pageKey('c1')]: feed([lampId]) });
    renderAt('/');

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByRole('link', { name: /Desk lamp/ })).toBeInTheDocument();
  });

  it('stops loading by itself after a failed page until Retry succeeds', async () => {
    let attempts = 0;
    serve({
      [feedKey]: feed([bikeId], 'c1'),
      [pageKey('c1')]: () => (++attempts === 1 ? json({}, 500) : feed([lampId], 'c2')()),
      [pageKey('c2')]: feed([plantId]),
      [plantKey]: plant,
    });
    endNear = true;
    renderAt('/');

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load more listings.");
    scrollEnd(false);
    scrollEnd(true);
    await settle();
    expect(feedRequests()).toHaveLength(2);
    expect(screen.getByRole('link', { name: /Road bike/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('link', { name: /Fern/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Dismissing', () => {
  const dismissal = (method: 'PUT' | 'DELETE', id: string) => `${method} /v1/users/me/dismissals/${id}`;
  const noContent: Handler = () => new Response(null, { status: 204 });

  function calls() {
    return vi
      .mocked(fetch)
      .mock.calls.filter(([input]) => String(input).includes('/dismissals/'))
      .map(([input, init]) => `${init?.method} ${String(input).split('/').at(-1)}`);
  }

  function dismissButton(title: string) {
    return screen.findByRole('button', { name: `Not interested in ${title}` });
  }

  function cardLinks() {
    return screen.queryAllByRole('link', { name: /km away/ }).map((link) => link.getAttribute('href'));
  }

  const bikeHref = `/listings/${bikeId}`;
  const lampHref = `/listings/${lampId}`;

  async function open(handlers: Record<string, Handler>, nextCursor: string | null = null) {
    serve({ [feedKey]: feed([bikeId, lampId], nextCursor), ...handlers });
    renderAt('/');
    await dismissButton('Road bike');
    await dismissButton('Desk lamp');
  }

  function undoButton() {
    return screen.getByRole('button', { name: 'Undo' });
  }

  function bar() {
    return mainStatuses().at(-1)!;
  }

  it('removes the card before the server answers and offers Undo with focus', async () => {
    const put = deferred();
    await open({ [dismissal('PUT', bikeId)]: put.handler });
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    const button = await dismissButton('Road bike');
    expect(button).toHaveTextContent(/^Not interested$/);
    expect(screen.getByRole('link', { name: /Road bike/ })).not.toContainElement(button);

    fireEvent.click(button);

    expect(cardLinks()).toEqual([lampHref]);
    expect(bar()).toHaveTextContent('Dismissed Road bike');
    expect(undoButton()).toHaveFocus();
    expect(calls()).toEqual([`PUT ${bikeId}`]);
  });

  it('undoes after the dismissal settles, returning the card to its place with focus', async () => {
    const put = deferred();
    const remove = deferred();
    await open({ [dismissal('PUT', bikeId)]: put.handler, [dismissal('DELETE', bikeId)]: remove.handler });
    fireEvent.click(await dismissButton('Road bike'));

    fireEvent.click(undoButton());
    const undoing = screen.getByRole('button', { name: 'Undoing…' });
    expect(undoing).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(undoing);
    await settle();
    expect(calls()).toEqual([`PUT ${bikeId}`]);

    put.resolve(null);
    await settle();
    expect(calls()).toEqual([`PUT ${bikeId}`, `DELETE ${bikeId}`]);
    expect(cardLinks()).toEqual([lampHref]);

    remove.resolve(null);
    await settle();
    expect(cardLinks()).toEqual([bikeHref, lampHref]);
    expect(screen.queryByText(/Dismissed/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Road bike/ })).toHaveFocus();
  });

  it('keeps Undo for the latest dismissal only', async () => {
    await open({
      [dismissal('PUT', bikeId)]: noContent,
      [dismissal('PUT', lampId)]: noContent,
      [dismissal('DELETE', lampId)]: noContent,
    });
    fireEvent.click(await dismissButton('Road bike'));

    fireEvent.click(await dismissButton('Desk lamp'));

    expect(bar()).toHaveTextContent('Dismissed Desk lamp');
    expect(undoButton()).toHaveFocus();
    expect(screen.getByText('Nothing to show within 40 km of Zürich right now.')).toBeInTheDocument();

    fireEvent.click(undoButton());

    expect(await screen.findByRole('link', { name: /Desk lamp/ })).toHaveFocus();
    expect(cardLinks()).toEqual([lampHref]);
  });

  it('brings the card back with an error when the dismissal fails', async () => {
    const put = deferred();
    await open({ [dismissal('PUT', bikeId)]: put.handler });
    fireEvent.click(await dismissButton('Road bike'));

    put.resolve({}, 500);
    await settle();

    expect(cardLinks()).toEqual([bikeHref, lampHref]);
    expect(bar()).toHaveTextContent("Couldn't dismiss Road bike. Try again.");
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Road bike/ })).toHaveFocus();
  });

  it('sends no undo call when a dismissal fails after Undo was pressed', async () => {
    const put = deferred();
    await open({ [dismissal('PUT', bikeId)]: put.handler });
    fireEvent.click(await dismissButton('Road bike'));
    fireEvent.click(undoButton());

    put.resolve({}, 500);
    await settle();

    expect(calls()).toEqual([`PUT ${bikeId}`]);
    expect(cardLinks()).toEqual([bikeHref, lampHref]);
    expect(screen.queryByRole('button', { name: /Undo/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Road bike/ })).toHaveFocus();
  });

  it('keeps the later Undo beside the error of an earlier failed dismissal', async () => {
    const put = deferred();
    await open({ [dismissal('PUT', bikeId)]: put.handler, [dismissal('PUT', lampId)]: noContent });
    fireEvent.click(await dismissButton('Road bike'));
    fireEvent.click(await dismissButton('Desk lamp'));

    put.resolve({}, 500);
    await settle();

    expect(cardLinks()).toEqual([bikeHref]);
    expect(bar()).toHaveTextContent("Couldn't dismiss Road bike. Try again.");
    expect(bar()).toHaveTextContent('Dismissed Desk lamp');
    expect(undoButton()).toHaveFocus();
  });

  it('leaves the item dismissed when the undo fails, and lets Undo be pressed again', async () => {
    let attempts = 0;
    await open({
      [dismissal('PUT', bikeId)]: noContent,
      [dismissal('DELETE', bikeId)]: () => (++attempts === 1 ? json({}, 500) : new Response(null, { status: 204 })),
    });
    fireEvent.click(await dismissButton('Road bike'));

    fireEvent.click(undoButton());
    await settle();

    expect(cardLinks()).toEqual([lampHref]);
    expect(bar()).toHaveTextContent("Couldn't undo. Try again.");
    expect(undoButton()).toHaveFocus();

    fireEvent.click(undoButton());
    await settle();

    expect(cardLinks()).toEqual([bikeHref, lampHref]);
    expect(screen.queryByText("Couldn't undo. Try again.")).not.toBeInTheDocument();
  });

  it('names the item whose undo failed beside the Undo of a later dismissal', async () => {
    const remove = deferred();
    await open({
      [dismissal('PUT', bikeId)]: noContent,
      [dismissal('DELETE', bikeId)]: remove.handler,
      [dismissal('PUT', lampId)]: noContent,
    });
    fireEvent.click(await dismissButton('Road bike'));
    fireEvent.click(undoButton());
    await settle();
    fireEvent.click(await dismissButton('Desk lamp'));

    remove.resolve({}, 500);
    await settle();

    expect(cardLinks()).toEqual([]);
    expect(bar()).toHaveTextContent("Couldn't undo dismissing Road bike.");
    expect(bar()).toHaveTextContent('Dismissed Desk lamp');
    expect(undoButton()).toHaveFocus();
  });

  it('never brings back a dismissed item with a later page', async () => {
    await open({ [dismissal('PUT', bikeId)]: noContent, [pageKey('c1')]: feed([bikeId]) }, 'c1');
    fireEvent.click(await dismissButton('Road bike'));

    scrollEnd(true);
    await settle();

    expect(cardLinks()).toEqual([lampHref]);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });
});
