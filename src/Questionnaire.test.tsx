import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
      const handler = handlers[key];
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

async function advance(label: 'Next' | 'Finish' = 'Next') {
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
    expect(screen.getByRole('button', { name: 'Finish' })).toBeEnabled();
  });

  it('labels the button Next or Finish by what the current selections lead to', async () => {
    renderAt('/onboarding');

    await pick('Books');
    await advance();
    expect(await bubble('Comics')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument();

    await pick('Comics');
    expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument();

    await pick('Fiction');
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();

    await pick('Fiction');
    expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument();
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
    await advance('Finish');

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(savedPayload(0).categoryIds.toSorted()).toEqual(['electronics', 'garden', 'phones', 'smartphones']);
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument();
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
    await advance('Finish');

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
    await advance('Finish');

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your interests. Try again.");
    expect(screen.getByRole('button', { name: 'Tools' })).toHaveAttribute('aria-pressed', 'true');

    await advance('Finish');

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
  it('opens a blank questionnaire from the profile screen of an onboarded user', async () => {
    stubServer({ 'GET /v1/users/me': () => json(completeProfile), 'GET /v1/taxonomy': () => json(taxonomy) });
    renderAt('/profile');

    fireEvent.click(await screen.findByRole('link', { name: 'Redo interests questionnaire' }));

    const roots = await screen.findAllByRole('button', { pressed: false });
    expect(within(document.body).getByRole('button', { name: 'Electronics' })).toBeInTheDocument();
    expect(roots.length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByRole('button', { pressed: true })).not.toBeInTheDocument();
    await waitFor(() => expect(window.location.pathname).toBe('/onboarding'));
  });
});
