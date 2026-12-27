import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chatServiceUrl,
  completeProfile,
  deferred,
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
const graceId = '33333333-3333-4333-8333-333333333333';
const chatId = '44444444-4444-4444-8444-444444444444';
const alanId = '55555555-5555-4555-8555-555555555555';
const lampId = '22222222-2222-4222-8222-222222222222';
const me = completeProfile.id;

const city = { name: 'Uster', region: 'Zurich', countryCode: 'CH' };

function listing(overrides: object = {}) {
  return {
    id: bikeId,
    ownerId: graceId,
    title: 'Road bike',
    description: 'Fast',
    condition: 'GOOD',
    city,
    distanceKm: 3,
    photos: [{ id: 'photo-1', url: 'https://photos.test/1' }],
    ...overrides,
  };
}

const grace = { id: graceId, displayName: 'Grace', city: { name: 'Winterthur' } };

function conversation(overrides: object = {}) {
  return {
    id: chatId,
    listingId: bikeId,
    ownerId: graceId,
    interestedUserId: me,
    createdAt: '2026-12-01T10:00:00Z',
    lastActivityAt: '2026-12-01T10:00:00Z',
    latestMessage: null,
    ...overrides,
  };
}

const alan = { id: alanId, displayName: 'Alan', city: { name: 'Uster' } };

function message(overrides: object = {}) {
  return {
    id: 'message-1',
    conversationId: chatId,
    type: 'USER',
    senderId: graceId,
    offerId: null,
    body: 'Is it still available?',
    createdAt: '2026-12-02T12:00:00Z',
    ...overrides,
  };
}

const conversationsUrl = `${chatServiceUrl}/v1/conversations`;
const detailKey = `GET ${listingServiceUrl}/v1/listings/${bikeId}?latitude=47.3769&longitude=8.5417`;
const graceKey = `GET /v1/users/${graceId}`;

function serve(handlers: Record<string, Handler>) {
  stubServer({ 'GET /v1/users/me': () => json(completeProfile), [graceKey]: () => json(grace), ...handlers });
}

beforeEach(() => {
  supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('Message owner', () => {
  const start = `POST ${conversationsUrl}`;

  it('starts the conversation about the listing and goes to it', async () => {
    const created = deferred();
    const posted = vi.fn();
    serve({
      [detailKey]: () => json(listing()),
      [start]: (init) => {
        posted(JSON.parse(String(init?.body)));
        return created.handler();
      },
    });
    renderAt(`/listings/${bikeId}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Message owner' }));
    expect(screen.getByRole('button', { name: 'Opening…' })).toBeDisabled();
    created.resolve(conversation(), 201);

    await vi.waitFor(() => expect(window.location.pathname).toBe(`/inbox/${chatId}`));
    expect(posted).toHaveBeenCalledExactlyOnceWith({ listingId: bikeId });
  });

  it.each([
    [409, "This listing isn't available any more."],
    [500, "Couldn't open the conversation. Try again."],
  ])('explains a %s and clears the message on retry', async (status, message) => {
    const retry = deferred();
    let attempts = 0;
    serve({
      [detailKey]: () => json(listing()),
      [start]: () => (++attempts === 1 ? json({}, status) : retry.handler()),
    });
    renderAt(`/listings/${bikeId}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Message owner' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);

    fireEvent.click(screen.getByRole('button', { name: 'Message owner' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('leaves the user where they are when they have moved on before it opens', async () => {
    const created = deferred();
    serve({ [detailKey]: () => json(listing()), [start]: created.handler, [inboxKey]: inbox([]) });
    renderAt(`/listings/${bikeId}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Message owner' }));

    goTo('/inbox');
    await screen.findByText(/No conversations yet/);
    await act(async () => created.resolve(conversation(), 201));

    expect(window.location.pathname).toBe('/inbox');
  });

  it("is not offered on the user's own listing", async () => {
    serve({ [detailKey]: () => json(listing({ ownerId: me })) });
    renderAt(`/listings/${bikeId}`);

    await screen.findByText('This is your listing');
    expect(screen.queryByRole('button', { name: 'Message owner' })).not.toBeInTheDocument();
  });
});

const inboxKey = `GET ${conversationsUrl}?limit=20`;
const listingKey = (id: string) => `GET ${listingServiceUrl}/v1/listings/${id}`;

function inbox(items: object[], nextCursor: string | null = null): Handler {
  return () => json({ items, nextCursor });
}

function requestsTo(key: string) {
  const url = key.replace('GET ', '').replace(/^\//, '');
  return vi.mocked(fetch).mock.calls.filter(([input]) => String(input).endsWith(url)).length;
}

async function rows() {
  return within(await screen.findByRole('list')).getAllByRole('link');
}

describe('Inbox', () => {
  it('opens from the header link', async () => {
    serve({ [inboxKey]: inbox([]) });
    renderAt('/');

    fireEvent.click(await screen.findByRole('link', { name: 'Inbox' }));

    expect(await screen.findByRole('heading', { name: 'Inbox' })).toHaveFocus();
    expect(window.location.pathname).toBe('/inbox');
    expect(document.title).toBe('Inbox · swapr');
  });

  it('shows each conversation as one link with the listing, the other person and the latest message', async () => {
    serve({
      [inboxKey]: inbox([
        conversation({ latestMessage: message() }),
        conversation({
          id: 'chat-2',
          ownerId: me,
          interestedUserId: alanId,
          latestMessage: message({ senderId: me, body: 'Yes it is' }),
        }),
        conversation({
          id: 'chat-3',
          latestMessage: message({ type: 'SYSTEM', senderId: null, offerId: 'offer-1', body: 'Offer accepted' }),
        }),
        conversation({ id: 'chat-4', lastActivityAt: '2026-11-20T12:00:00Z' }),
      ]),
      [listingKey(bikeId)]: () => json(listing()),
      [`GET /v1/users/${alanId}`]: () => json(alan),
    });
    renderAt('/inbox');

    const [theirs, mine, system, empty] = await rows();
    expect(theirs).toHaveAttribute('href', `/inbox/${chatId}`);
    expect(await within(theirs).findByText('Road bike')).toBeInTheDocument();
    expect(within(theirs).getByRole('img', { name: 'Road bike' })).toHaveAttribute('src', 'https://photos.test/1');
    expect(await within(theirs).findByText('Grace')).toBeInTheDocument();
    expect(within(theirs).getByText('Is it still available?')).toBeInTheDocument();
    expect(within(theirs).getByText(/Dec 2, 2026/)).toHaveAttribute('datetime', '2026-12-02T12:00:00Z');
    expect(await within(mine).findByText('Alan')).toBeInTheDocument();
    expect(within(mine).getByText('You: Yes it is')).toBeInTheDocument();
    expect(within(system).getByText('Offer accepted')).toBeInTheDocument();
    expect(within(empty).getByText('No messages yet')).toBeInTheDocument();
    expect(within(empty).getByText(/Nov 20, 2026/)).toBeInTheDocument();
  });

  it('shows the rows before the listings and names arrive', async () => {
    const pendingListing = deferred();
    const pendingPerson = deferred();
    serve({
      [inboxKey]: inbox([conversation({ latestMessage: message() })]),
      [listingKey(bikeId)]: pendingListing.handler,
      [graceKey]: pendingPerson.handler,
    });
    renderAt('/inbox');

    const [row] = await rows();
    expect(row).toHaveTextContent('Is it still available?');
    expect(row).not.toHaveTextContent('No photo');
    pendingListing.resolve(listing());
    pendingPerson.resolve(grace);

    expect(await within(row).findByText('Road bike')).toBeInTheDocument();
    expect(await within(row).findByText('Grace')).toBeInTheDocument();
  });

  it.each([
    [404, 'Listing no longer available'],
    [500, "Couldn't load listing"],
  ])('keeps the row when the listing answers %s and the person cannot be loaded', async (status, text) => {
    serve({
      [inboxKey]: inbox([conversation()]),
      [listingKey(bikeId)]: () => json({}, status),
      [graceKey]: () => json({}, 404),
    });
    renderAt('/inbox');

    const [row] = await rows();
    expect(await within(row).findByText(text)).toBeInTheDocument();
    expect(await within(row).findByText('Unknown user')).toBeInTheDocument();
    expect(row).toHaveTextContent('No photo');
  });

  it('loads older conversations once each, asking for every listing and person only once', async () => {
    serve({
      [inboxKey]: inbox([conversation()], 'c1'),
      [`${inboxKey}&cursor=c1`]: inbox([
        conversation(),
        conversation({ id: 'chat-2' }),
        conversation({ id: 'chat-3', listingId: lampId }),
      ]),
      [listingKey(bikeId)]: () => json(listing()),
      [listingKey(lampId)]: () => json(listing({ id: lampId, title: 'Desk lamp' })),
    });
    renderAt('/inbox');
    expect(await screen.findByText('Road bike')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Desk lamp')).toBeInTheDocument();
    expect(await rows()).toHaveLength(3);
    expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent('2 more conversations loaded');
    expect(requestsTo(listingKey(bikeId))).toBe(1);
    expect(requestsTo(graceKey)).toBe(1);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('says when older conversations could not be loaded', async () => {
    serve({
      [inboxKey]: inbox([conversation()], 'c1'),
      [`${inboxKey}&cursor=c1`]: () => json({}, 500),
      [listingKey(bikeId)]: () => json(listing()),
    });
    renderAt('/inbox');

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load more conversations.");
  });

  it('points to Browse when there are no conversations', async () => {
    serve({ [inboxKey]: inbox([]) });
    renderAt('/inbox');

    expect(
      await screen.findByText('No conversations yet. Message an owner from a listing to start one.'),
    ).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Browse nearby items' })).toHaveAttribute(
      'href',
      '/browse',
    );
  });

  it('offers a retry when the conversations cannot be loaded', async () => {
    let attempts = 0;
    serve({ [inboxKey]: () => (++attempts === 1 ? json({}, 500) : json({ items: [], nextCursor: null })) });
    renderAt('/inbox');

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your conversations.");
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText(/No conversations yet/)).toBeInTheDocument();
  });
});

const conversationKey = `GET ${conversationsUrl}/${chatId}`;
const messagesKey = `${conversationKey}/messages?limit=100`;
const afterKey = (id: string) => `${conversationKey}/messages?after=${id}&limit=100`;

function messages(...items: object[]): Handler {
  return () => json({ items });
}

function serveConversation(handlers: Record<string, Handler> = {}) {
  serve({
    [conversationKey]: () => json(conversation()),
    [messagesKey]: messages(),
    [listingKey(bikeId)]: () => json(listing()),
    ...handlers,
  });
}

function timeline() {
  return screen.getByRole('log', { name: 'Messages' });
}

function goTo(path: string) {
  act(() => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

describe('Conversation', () => {
  it('is headed by the other person, with the listing and a way back to the inbox', async () => {
    serveConversation();
    renderAt(`/inbox/${chatId}`);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Grace' });
    expect(heading).toHaveFocus();
    expect(document.title).toBe('Grace · swapr');
    expect(screen.getByRole('link', { name: 'Back to inbox' })).toHaveAttribute('href', '/inbox');
    const about = await screen.findByRole('link', { name: /Road bike/ });
    expect(about).toHaveAttribute('href', `/listings/${bikeId}`);
    expect(within(about).getByRole('img', { name: 'Road bike' })).toHaveAttribute('src', 'https://photos.test/1');
    expect(screen.getByText('No messages yet.')).toBeInTheDocument();
  });

  it('shows every page of messages, oldest first', async () => {
    const full = Array.from({ length: 100 }, (_, index) => message({ id: `m${index}`, body: `Message ${index}` }));
    const rest = deferred();
    serveConversation({ [messagesKey]: messages(...full), [afterKey('m99')]: rest.handler });
    renderAt(`/inbox/${chatId}`);

    await vi.waitFor(() => expect(requestsTo(afterKey('m99'))).toBe(1));
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
    rest.resolve({ items: [message({ id: 'm100', body: 'Message 100' })] });

    expect(await screen.findByText('Message 100')).toBeInTheDocument();
    const items = within(timeline()).getAllByRole('listitem');
    expect(items).toHaveLength(101);
    expect(items[0]).toHaveTextContent('Message 0');
    expect(items[100]).toHaveTextContent('Message 100');
  });

  it("adds the timeline only once the other person's name is known, so the history is not announced", async () => {
    const person = deferred();
    serveConversation({ [messagesKey]: messages(message()), [graceKey]: person.handler });
    renderAt(`/inbox/${chatId}`);
    await screen.findByRole('textbox', { name: 'Message' });
    expect(screen.queryByRole('log')).not.toBeInTheDocument();

    person.resolve(grace);

    expect(await screen.findByRole('log')).toHaveTextContent('Grace: Is it still available?');
  });

  it('shows who sent each message and when, keeping line breaks', async () => {
    serveConversation({
      [messagesKey]: messages(
        message({ body: 'Hello\nIs it free?' }),
        message({ id: 'm2', senderId: me, body: 'Yes' }),
        message({ id: 'm3', type: 'SYSTEM', senderId: null, offerId: 'offer-1', body: 'Offer accepted' }),
      ),
    });
    renderAt(`/inbox/${chatId}`);
    await screen.findByRole('heading', { name: 'Grace' });

    const [theirs, mine, system] = await within(await screen.findByRole('log')).findAllByRole('listitem');
    expect(theirs).toHaveClass('message-theirs');
    expect(theirs).toHaveTextContent('Grace:');
    expect(within(theirs).getByText(/Is it free/).textContent).toBe('Hello\nIs it free?');
    expect(within(theirs).getByText(/Dec 2, 2026/)).toHaveAttribute('datetime', '2026-12-02T12:00:00Z');
    expect(mine).toHaveClass('message-own');
    expect(mine).toHaveTextContent('You:');
    expect(system).toHaveClass('message-system');
    expect(system).toHaveTextContent(/^Offer accepted.*2026/);
    expect(within(system).queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    [404, 'Listing no longer available', false],
    [500, "Couldn't load listing", true],
  ])('still shows the messages when the listing answers %s', async (status, text, linked) => {
    serveConversation({
      [messagesKey]: messages(message()),
      [listingKey(bikeId)]: () => json({}, status),
      [graceKey]: () => json({}, 500),
    });
    renderAt(`/inbox/${chatId}`);

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Unknown user' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: new RegExp(text) }) !== null).toBe(linked);
    expect(screen.getByText('Is it still available?')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled();
  });

  it.each([
    ['an ID it does not know', `/inbox/${chatId}`],
    ['an ID that is not a UUID', '/inbox/abc'],
  ])('is not available for %s', async (_case, path) => {
    serveConversation({
      [conversationKey]: () => json({}, 404),
      [messagesKey]: () => json({}, 404),
    });
    renderAt(path);

    expect(await screen.findByRole('heading', { name: "This conversation isn't available" })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Back to inbox' })).toHaveAttribute(
      'href',
      '/inbox',
    );
  });

  it.each([
    ['conversation', conversationKey, () => json(conversation())],
    ['messages', messagesKey, messages()],
  ])('offers a retry when the %s cannot be loaded', async (_case, key, success: Handler) => {
    let attempts = 0;
    serveConversation({ [key]: () => (++attempts === 1 ? json({}, 500) : success()) });
    renderAt(`/inbox/${chatId}`);

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this conversation.");
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No messages yet.')).toBeInTheDocument();
  });

  it("never shows the previous conversation's data on moving to another", async () => {
    const otherId = '66666666-6666-4666-8666-666666666666';
    const otherKey = `GET ${conversationsUrl}/${otherId}`;
    const next = deferred();
    serveConversation({
      [messagesKey]: messages(message()),
      [otherKey]: next.handler,
      [`${otherKey}/messages?limit=100`]: messages(),
    });
    renderAt(`/inbox/${chatId}`);
    await screen.findByText('Is it still available?');
    await screen.findByRole('heading', { name: 'Grace' });

    goTo(`/inbox/${otherId}`);

    expect(screen.queryByText('Is it still available?')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Grace' })).not.toBeInTheDocument();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });
});

async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

async function openConversation(handlers: Record<string, Handler> = {}) {
  vi.useFakeTimers();
  serveConversation({ [messagesKey]: messages(message({ id: 'm1' })), [afterKey('m1')]: messages(), ...handlers });
  renderAt(`/inbox/${chatId}`);
  await advance(0);
}

function hideTab(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function bodies() {
  return within(timeline())
    .getAllByRole('listitem')
    .map((item) => item.querySelector('.message-body')!.textContent);
}

const trouble = "Couldn't check for new messages. Trying again…";

describe('Polling for new messages', () => {
  it('asks after the last fetched message, 3 seconds after the previous poll settles', async () => {
    const slow = deferred();
    await openConversation({ [afterKey('m1')]: slow.handler, [afterKey('m2')]: messages() });

    await advance(2999);
    expect(requestsTo(afterKey('m1'))).toBe(0);
    await advance(1);
    expect(requestsTo(afterKey('m1'))).toBe(1);
    await advance(10000);
    expect(requestsTo(afterKey('m1'))).toBe(1);

    slow.resolve({ items: [message({ id: 'm2', body: 'Still there?' })] });
    await advance(0);
    expect(within(timeline()).getByText('Still there?')).toBeInTheDocument();

    await advance(2999);
    expect(requestsTo(afterKey('m2'))).toBe(0);
    await advance(1);
    expect(requestsTo(afterKey('m2'))).toBe(1);
  });

  it('asks from the beginning while there are no messages', async () => {
    await openConversation({ [messagesKey]: messages() });

    await advance(3000);

    expect(requestsTo(messagesKey)).toBe(2);
  });

  it('follows a full page at once with the next', async () => {
    const full = Array.from({ length: 100 }, (_, index) => message({ id: `n${index}` }));
    await openConversation({ [afterKey('m1')]: messages(...full), [afterKey('n99')]: messages() });

    await advance(3000);
    await advance(1);

    expect(requestsTo(afterKey('n99'))).toBe(1);
  });

  it('stops while the tab is hidden and polls at once when it is visible again', async () => {
    await openConversation();

    hideTab(true);
    await advance(30000);
    expect(requestsTo(afterKey('m1'))).toBe(0);

    hideTab(false);
    await advance(0);
    expect(requestsTo(afterKey('m1'))).toBe(1);
  });

  it('polls with a refreshed session after the tab was hidden', async () => {
    const tokens: unknown[] = [];
    await openConversation({
      [afterKey('m1')]: (init) => {
        tokens.push(new Headers(init?.headers).get('Authorization'));
        return json({ items: [] });
      },
    });
    hideTab(true);
    supabase.auth.getSession.mockResolvedValue({ data: { session: { access_token: 'refreshed' } }, error: null });

    hideTab(false);
    await advance(0);

    expect(tokens).toEqual(['Bearer refreshed']);
  });

  it('counts a session that cannot be refreshed as a failed poll', async () => {
    await openConversation();
    supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: { status: 0 } });

    await advance(3000);

    expect(screen.getByRole('alert')).toHaveTextContent(trouble);
    expect(requestsTo(afterKey('m1'))).toBe(0);
  });

  it('ends when the screen is left', async () => {
    await openConversation({ [inboxKey]: inbox([]) });

    goTo('/inbox');
    await advance(30000);

    expect(requestsTo(afterKey('m1'))).toBe(0);
  });

  it('keeps the messages and says so while polls fail, until one succeeds', async () => {
    let attempts = 0;
    await openConversation({
      [afterKey('m1')]: () => (++attempts < 3 ? json({}, 500) : json({ items: [] })),
    });

    await advance(3000);
    expect(screen.getByRole('alert')).toHaveTextContent(trouble);
    expect(within(timeline()).getByText('Is it still available?')).toBeInTheDocument();
    await advance(3000);
    expect(screen.getByRole('alert')).toHaveTextContent(trouble);
    await advance(3000);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('signs the user out when a poll answers 401', async () => {
    await openConversation({ [afterKey('m1')]: () => json({}, 401) });

    await advance(3000);

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});

const sendKey = `POST ${conversationsUrl}/${chatId}/messages`;

function messageBox() {
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
}

function type(value: string) {
  fireEvent.change(messageBox(), { target: { value } });
}

function sends() {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init!.body)).body);
}

function accept(overrides: object = {}): Handler {
  return (init) =>
    json(message({ id: 'sent', senderId: me, body: JSON.parse(String(init!.body)).body, ...overrides }), 201);
}

describe('Sending a message', () => {
  it('shows it at once, clears the box and keeps the focus there', async () => {
    const pending = deferred();
    await openConversation({ [sendKey]: pending.handler });

    type('  Yes, it is  ');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    fireEvent.keyDown(messageBox(), { key: 'Enter' });
    pending.resolve(message({ id: 'sent', senderId: me, body: '  Yes, it is  ' }), 201);
    await advance(0);

    expect(sends()).toEqual(['  Yes, it is  ']);
    expect(bodies()).toEqual(['Is it still available?', '  Yes, it is  ']);
    expect(messageBox()).toHaveValue('');
    expect(messageBox()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  it('sends on Enter, but not on Shift+Enter or while composing', async () => {
    await openConversation({ [sendKey]: accept() });
    type('Hi');

    expect(fireEvent.keyDown(messageBox(), { key: 'Enter', shiftKey: true })).toBe(true);
    fireEvent.keyDown(messageBox(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(messageBox(), { key: 'Enter', keyCode: 229 });
    await advance(0);
    expect(sends()).toEqual([]);

    expect(fireEvent.keyDown(messageBox(), { key: 'Enter' })).toBe(false);
    await advance(0);
    expect(sends()).toEqual(['Hi']);
  });

  it.each([
    ['blank', '  \n ', 'Type a message to send.'],
    ['over 2000 characters', 'a'.repeat(2001), 'Keep your message to 2000 characters or fewer.'],
  ])('does not send a message that is %s, and says why until it is edited', async (_case, body, error) => {
    await openConversation();
    expect(messageBox()).toHaveAccessibleDescription('Up to 2000 characters');

    type(body);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByRole('alert')).toHaveTextContent(error);
    expect(messageBox()).toHaveAccessibleDescription(`Up to 2000 characters ${error}`);
    expect(sends()).toEqual([]);
    type('Hello');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends a message of exactly 2000 characters', async () => {
    await openConversation({ [sendKey]: accept() });

    type('a'.repeat(2000));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await advance(0);

    expect(sends()).toEqual(['a'.repeat(2000)]);
  });

  it('keeps the text when sending fails', async () => {
    await openConversation({ [sendKey]: () => json({}, 500) });

    type('Hello');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await advance(0);

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't send your message. Try again.");
    expect(messageBox()).toHaveValue('Hello');
  });

  it("neither duplicates the sent message nor skips the other person's from just before it", async () => {
    let polls = 0;
    const theirs = message({ id: 'm2', body: 'Wait' });
    const mine = message({ id: 'sent', senderId: me, body: 'Deal' });
    await openConversation({
      [sendKey]: accept(),
      [afterKey('m1')]: () => json({ items: ++polls === 1 ? [theirs, mine] : [] }),
      [afterKey('sent')]: messages(),
    });

    type('Deal');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await advance(0);
    await advance(3000);

    expect(bodies()).toEqual(['Is it still available?', 'Wait', 'Deal']);
    await advance(3000);
    expect(requestsTo(afterKey('sent'))).toBe(1);
  });
});

describe('Timeline scrolling', () => {
  let top = 0;

  beforeEach(() => {
    top = 0;
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(1000);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(200);
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => top);
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
      top = value;
    });
  });

  function scrollTo(value: number) {
    top = value;
    fireEvent.scroll(timeline());
  }

  const arriving = () => ({ [afterKey('m1')]: messages(message({ id: 'm2' })), [afterKey('m2')]: messages() });
  const newMessages = () => screen.queryByRole('button', { name: 'New messages' });

  it('opens at the newest message and follows new ones from the bottom', async () => {
    await openConversation(arriving());
    expect(top).toBe(1000);
    scrollTo(800);
    top = 798;

    await advance(3000);

    expect(top).toBe(1000);
    expect(newMessages()).not.toBeInTheDocument();
  });

  it('stays put when scrolled up and offers to jump to the new messages', async () => {
    await openConversation(arriving());
    scrollTo(300);

    await advance(3000);
    expect(top).toBe(300);
    fireEvent.click(newMessages()!);

    expect(top).toBe(1000);
    expect(newMessages()).not.toBeInTheDocument();
    expect(timeline()).toHaveFocus();
  });

  it('drops the New messages button on reaching the bottom', async () => {
    await openConversation(arriving());
    scrollTo(300);
    await advance(3000);

    scrollTo(800);

    expect(newMessages()).not.toBeInTheDocument();
  });

  it("always scrolls to the user's own sent message", async () => {
    await openConversation({ [sendKey]: accept() });
    scrollTo(300);

    type('Hi');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await advance(0);

    expect(top).toBe(1000);
    expect(newMessages()).not.toBeInTheDocument();
  });
});
