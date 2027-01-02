import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

interface FakeSession {
  access_token: string;
}

const supabase = vi.hoisted(() => {
  const auth = {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => undefined } } })),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    resend: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    signOut: vi.fn(),
  };
  return { auth, createClient: vi.fn(() => ({ auth })) };
});

vi.mock('@supabase/supabase-js', () => ({ createClient: supabase.createClient }));

const userServiceUrl = 'https://user-service-qa.onrender.com';

const validConfig = {
  environment: 'qa',
  supabaseUrl: 'https://qa-project.supabase.co',
  supabaseAnonKey: 'qa-anon-key',
  userServiceUrl,
  listingServiceUrl: 'https://listing-service-qa.onrender.com',
  chatServiceUrl: 'https://chat-service-qa.onrender.com',
  feedServiceUrl: 'https://feed-service-qa.onrender.com',
  tradeServiceUrl: 'https://trade-service-qa.onrender.com',
};

const session: FakeSession = { access_token: 'access-token-1' };

const zurich = { id: 'city-zurich', name: 'Zürich', region: 'Zurich', countryCode: 'CH' };
const completeProfile = { id: 'user-1', displayName: 'Ada', radiusKm: 40, city: zurich, onboarded: true };
const newUser = { ...completeProfile, onboarded: false };
const newIncompleteUser = { id: 'user-1', displayName: null, radiusKm: 25, city: null, onboarded: false };

interface Node {
  id: string;
  name: string;
  leaf: boolean;
  children: Node[];
}

function node(id: string, name: string, children: Node[] = []): Node {
  return { id, name, leaf: children.length === 0, children };
}

const taxonomy = [
  node('electronics', 'Electronics', [
    node('phones', 'Phones', [node('smartphones', 'Smartphones'), node('feature-phones', 'Feature phones')]),
    node('audio', 'Audio', [node('headphones', 'Headphones'), node('speakers', 'Speakers')]),
  ]),
  node('books', 'Books', [
    node('fiction', 'Fiction', [node('novels', 'Novels'), node('poetry', 'Poetry')]),
    node('comics', 'Comics'),
  ]),
  node('sports', 'Sports', [node('cycling', 'Cycling', [node('road-bikes', 'Road bikes')])]),
  node('garden', 'Garden', [node('tools', 'Tools')]),
];

type Handler = (init?: RequestInit) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stubServer(handlers: Record<string, Handler>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/config.json') {
        return json(validConfig);
      }
      const key = `${init?.method ?? 'GET'} ${url.replace(userServiceUrl, '')}`;
      const feed = `GET ${validConfig.feedServiceUrl}/v1/feed?limit=20`;
      const handler = handlers[key] ?? (key === feed ? () => json({ items: [], nextCursor: null }) : undefined);
      if (handler === undefined) {
        throw new Error(`Unexpected request ${key}`);
      }
      return handler(init);
    }),
  );
}

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  render(<App />);
}

function savedPayload(call: number): { categoryIds: string[] } {
  const puts = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PUT');
  return JSON.parse(String(puts[call][1]?.body));
}

async function bubble(name: string) {
  return screen.findByRole('button', { name });
}

async function pick(...names: string[]) {
  for (const name of names) {
    fireEvent.click(await bubble(name));
  }
}

async function advance(label: 'Next' | 'Save interests' = 'Next') {
  fireEvent.click(await screen.findByRole('button', { name: label }));
}

beforeEach(() => {
  supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('onboarding gate', () => {
  it.each(['/', '/profile'])('sends a not-onboarded user from %s to the questionnaire and hides the nav links', async (path) => {
    stubServer({ 'GET /v1/users/me': () => json(newUser), 'GET /v1/taxonomy': () => json(taxonomy) });

    renderAt(path);

    expect(await bubble('Electronics')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/onboarding');
    expect(screen.queryByRole('link', { name: 'Home' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Profile' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
});

describe('questionnaire levels', () => {
  beforeEach(() => {
    stubServer({ 'GET /v1/users/me': () => json(newUser), 'GET /v1/taxonomy': () => json(taxonomy) });
  });

  it('shows the roots, then the children of picked roots under their parent, then the children of picked subtopics', async () => {
    renderAt('/onboarding');

    await pick('Electronics', 'Books');
    await advance();

    expect(await screen.findByRole('heading', { name: 'Electronics' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Books' })).toBeInTheDocument();
    for (const name of ['Phones', 'Audio', 'Fiction', 'Comics']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    for (const name of ['Sports', 'Cycling', 'Garden', 'Electronics', 'Books']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }

    await pick('Phones', 'Fiction');
    await advance();

    for (const name of ['Smartphones', 'Feature phones', 'Novels', 'Poetry']) {
      expect(await bubble(name)).toBeInTheDocument();
    }
    for (const name of ['Headphones', 'Speakers', 'Phones', 'Fiction']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('disables the root round until a topic is picked, then lets later rounds advance with nothing picked', async () => {
    renderAt('/onboarding');

    const next = await screen.findByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    expect(screen.getByText('Pick at least one topic')).toBeInTheDocument();

    await pick('Electronics');
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect(screen.queryByText('Pick at least one topic')).not.toBeInTheDocument();

    await advance();
    expect(await bubble('Phones')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  it('keeps the forward label and shows progress that grows with selections, with Back keeping picks', async () => {
    renderAt('/onboarding');

    expect(await screen.findByText('Step 1 of 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    await pick('Books');
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    await advance();
    expect(await bubble('Comics')).toBeInTheDocument();
    expect(screen.getByText('Step 2 of 2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();

    await pick('Fiction');
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
    await pick('Comics');
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    await advance();
    expect(await bubble('Novels')).toBeInTheDocument();
    expect(screen.getByText('Step 3 of 3')).toBeInTheDocument();
    await pick('Novels');
    expect(screen.getByRole('button', { name: 'Save interests' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await bubble('Fiction')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Comics' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('drops later selections when an earlier pick is undone', async () => {
    renderAt('/onboarding');

    await pick('Books');
    await advance();
    await pick('Fiction');
    await advance();
    await pick('Novels');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await pick('Books', 'Books');
    await advance();
    await pick('Fiction');
    await advance();

    expect(await bubble('Novels')).toHaveAttribute('aria-pressed', 'false');
  });

  it('splits a level of more than 25 bubbles across rounds, keeping siblings together', async () => {
    const children = (prefix: string) =>
      Array.from({ length: 10 }, (_, index) => node(`${prefix}${index}`, `${prefix}${index}`));
    stubServer({
      'GET /v1/users/me': () => json(newUser),
      'GET /v1/taxonomy': () =>
        json([node('a', 'Alpha', children('a')), node('b', 'Beta', children('b')), node('c', 'Gamma', children('c'))]),
    });
    renderAt('/onboarding');

    await pick('Alpha', 'Beta', 'Gamma');
    await advance();

    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Gamma' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Beta' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(20);

    await advance();

    expect(await screen.findByRole('heading', { name: 'Beta' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });
});

describe('why the questionnaire comes first', () => {
  const reason = "Tell us what you're into first, so we can pick items for your home feed.";

  it('is said on the first step only to a user who has not onboarded', async () => {
    stubServer({ 'GET /v1/users/me': () => json(newUser), 'GET /v1/taxonomy': () => json(taxonomy) });
    renderAt('/');

    await pick('Garden');
    expect(screen.getByText(reason)).toBeInTheDocument();
    await advance();

    expect(await bubble('Tools')).toBeInTheDocument();
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });

  it('is not said when redoing the questionnaire', async () => {
    stubServer({
      'GET /v1/users/me': () => json(completeProfile),
      'GET /v1/taxonomy': () => json(taxonomy),
      'GET /v1/users/me/interests': () => json({ categoryIds: [] }),
    });
    renderAt('/onboarding');

    expect(await bubble('Books')).toBeInTheDocument();
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });
});

describe('finishing', () => {
  it('saves every selected node once, then lands on Home for a complete profile', async () => {
    stubServer({
      'GET /v1/users/me': () => json(newUser),
      'GET /v1/taxonomy': () => json(taxonomy),
      'PUT /v1/users/me/interests': () => json({ categoryIds: [] }),
    });
    renderAt('/');

    await pick('Electronics', 'Garden');
    await advance();
    await pick('Phones');
    await advance();
    await pick('Smartphones');
    await advance('Save interests');

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(savedPayload(0).categoryIds.toSorted()).toEqual(['electronics', 'garden', 'phones', 'smartphones']);
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument();
  });

  it('shows Saving… on the disabled forward button while the interests save', async () => {
    stubServer({
      'GET /v1/users/me': () => json(newUser),
      'GET /v1/taxonomy': () => json(taxonomy),
      'PUT /v1/users/me/interests': () => new Promise<Response>(() => {}),
    });
    renderAt('/');

    await pick('Garden');
    await advance();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
  });

  it('sends a user with an incomplete profile on to the profile screen', async () => {
    stubServer({
      'GET /v1/users/me': () => json(newIncompleteUser),
      'GET /v1/taxonomy': () => json(taxonomy),
      'PUT /v1/users/me/interests': () => json({ categoryIds: ['garden'] }),
    });
    renderAt('/');

    await pick('Garden');
    await advance();
    await advance('Next');

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/profile');
  });

  it('shows an alert on a failed save, keeps the selections, and succeeds on retry', async () => {
    let attempts = 0;
    stubServer({
      'GET /v1/users/me': () => json(newUser),
      'GET /v1/taxonomy': () => json(taxonomy),
      'PUT /v1/users/me/interests': () => {
        attempts++;
        return attempts === 1 ? json({}, 500) : json({ categoryIds: ['garden', 'tools'] });
      },
    });
    renderAt('/onboarding');

    await pick('Garden');
    await advance();
    await pick('Tools');
    await advance('Next');

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your interests. Try again.");
    expect(screen.getByRole('button', { name: 'Tools' })).toHaveAttribute('aria-pressed', 'true');

    await advance('Next');

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(savedPayload(1).categoryIds.toSorted()).toEqual(['garden', 'tools']);
  });
});

describe('loading the taxonomy', () => {
  it('shows Loading, then a retryable failure that loads the categories again', async () => {
    let attempts = 0;
    stubServer({
      'GET /v1/users/me': () => json(newUser),
      'GET /v1/taxonomy': () => {
        attempts++;
        return attempts === 1 ? json({}, 500) : json(taxonomy);
      },
    });
    renderAt('/onboarding');

    expect(await screen.findByText("Couldn't load categories")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await bubble('Electronics')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load categories")).not.toBeInTheDocument();
  });

  it('treats an empty taxonomy as a load failure', async () => {
    stubServer({ 'GET /v1/users/me': () => json(newUser), 'GET /v1/taxonomy': () => json([]) });
    renderAt('/onboarding');

    expect(await screen.findByText("Couldn't load categories")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('treats a category with more children than a round holds as a load failure', async () => {
    const crowded = Array.from({ length: 26 }, (_, index) => node(`sub-${index}`, `Sub ${index}`));
    const oversized = [...taxonomy, node('crowded', 'Crowded', crowded)];
    stubServer({ 'GET /v1/users/me': () => json(newUser), 'GET /v1/taxonomy': () => json(oversized) });
    renderAt('/onboarding');

    expect(await screen.findByText("Couldn't load categories")).toBeInTheDocument();
  });
});

describe('redo', () => {
  function onboarded() {
    stubServer({
      'GET /v1/users/me': () => json(completeProfile),
      'GET /v1/taxonomy': () => json(taxonomy),
      'GET /v1/users/me/interests': () => json({ categoryIds: ['books', 'fiction', 'novels', 'gone-from-taxonomy'] }),
      'PUT /v1/users/me/interests': () => json({ categoryIds: [] }),
    });
  }

  it('opens from Edit interests with the saved interests selected and a Cancel that returns without saving', async () => {
    onboarded();
    renderAt('/profile');

    fireEvent.click(await screen.findByRole('link', { name: 'Edit interests' }));

    expect(await bubble('Books')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Electronics' })).toHaveAttribute('aria-pressed', 'false');
    await advance();
    expect(await bubble('Fiction')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/profile');
    expect(screen.queryByText('Interests saved')).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it('saves the edited interests and returns to the profile with a status', async () => {
    onboarded();
    renderAt('/onboarding');

    await pick('Garden');
    await advance();
    await advance();
    await advance('Save interests');

    expect(await screen.findByText('Interests saved')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/profile');
    expect(savedPayload(0).categoryIds.toSorted()).toEqual(['books', 'fiction', 'garden', 'novels']);
  });

  it('shows the retryable failure when the saved interests cannot be loaded', async () => {
    stubServer({
      'GET /v1/users/me': () => json(completeProfile),
      'GET /v1/taxonomy': () => json(taxonomy),
      'GET /v1/users/me/interests': () => json({}, 500),
    });
    renderAt('/onboarding');

    expect(await screen.findByText("Couldn't load categories")).toBeInTheDocument();
  });

  it('gives a user who has not onboarded no Cancel and a blank start', async () => {
    stubServer({ 'GET /v1/users/me': () => json(newUser), 'GET /v1/taxonomy': () => json(taxonomy) });
    renderAt('/onboarding');

    expect(await bubble('Books')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });
});
