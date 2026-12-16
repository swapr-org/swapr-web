import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

type AuthListener = (event: string, session: FakeSession | null) => void;

interface FakeSession {
  access_token: string;
}

const supabase = vi.hoisted(() => {
  const listeners = new Set<AuthListener>();
  const auth = {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn((listener: AuthListener) => {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    }),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
  };
  return {
    auth,
    emit: (event: string, session: FakeSession | null) => listeners.forEach((listener) => listener(event, session)),
    createClient: vi.fn(() => ({ auth })),
  };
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
const zug = { id: 'city-zug', name: 'Zug', region: null, countryCode: 'CH' };

const completeProfile = { id: 'user-1', displayName: 'Ada', radiusKm: 40, city: zurich, onboarded: true };
const newProfile = { id: 'user-1', displayName: null, radiusKm: 25, city: null, onboarded: true };

type Handler = (init?: RequestInit) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stubServer(handlers: Record<string, Handler> = {}) {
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

function stubConfigResponse(body: string, status = 200) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status })));
}

function signedInAtBoot() {
  supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null });
}

async function fillIn(label: string, value: string) {
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
}

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cityRequests(): string[] {
  return vi
    .mocked(fetch)
    .mock.calls.map(([input]) => String(input))
    .filter((url) => url.includes('/v1/cities'));
}

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  render(<App />);
}

beforeEach(() => {
  supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  supabase.auth.signOut.mockImplementation(async () => {
    supabase.emit('SIGNED_OUT', null);
    return { error: null };
  });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('App at boot', () => {
  it('renders the shell with header, nav and home page when the config is valid', async () => {
    stubConfigResponse(JSON.stringify(validConfig));

    render(<App />);

    expect(await screen.findByRole('banner')).toHaveTextContent('swapr');
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/config.json');
  });

  it.each(['local', 'qa'])('shows the %s environment badge in the header', async (environment) => {
    stubConfigResponse(JSON.stringify({ ...validConfig, environment }));

    render(<App />);

    expect(await screen.findByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Environment' })).toHaveTextContent(environment);
  });

  it('shows no environment badge in prod', async () => {
    stubConfigResponse(JSON.stringify({ ...validConfig, environment: 'prod' }));

    render(<App />);

    expect(await screen.findByRole('banner')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Environment' })).not.toBeInTheDocument();
  });

  it('shows the configuration error screen when the config fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Configuration error' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  it.each([
    ['the response status is not OK', JSON.stringify(validConfig), 404],
    ['the body is not valid JSON', '<!doctype html><html></html>', 200],
    ['a key is missing', JSON.stringify({ ...validConfig, supabaseAnonKey: undefined }), 200],
    ['a key is empty', JSON.stringify({ ...validConfig, userServiceUrl: '' }), 200],
    ['a key is not a string', JSON.stringify({ ...validConfig, supabaseUrl: 42 }), 200],
    ['the environment is unknown', JSON.stringify({ ...validConfig, environment: 'staging' }), 200],
  ])('shows the configuration error screen when %s', async (_case, body, status) => {
    stubConfigResponse(body, status);

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Configuration error' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });
});

describe('Signed-out visitor', () => {
  it.each(['/', '/profile', '/no-such-page'])('is sent from %s to the sign-in screen with no nav links', async (path) => {
    stubServer();

    renderAt(path);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sign-in');
    expect(within(screen.getByRole('navigation')).queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(supabase.createClient).toHaveBeenCalledWith(validConfig.supabaseUrl, validConfig.supabaseAnonKey);
  });

  it('can switch between the sign-in and sign-up screens', async () => {
    stubServer();
    renderAt('/sign-in');

    fireEvent.click(await screen.findByRole('link', { name: 'Sign up' }));
    expect(await screen.findByRole('heading', { name: 'Sign up' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('signs in with email and password and lands on Home', async () => {
    supabase.auth.signInWithPassword.mockImplementation(async () => {
      supabase.emit('SIGNED_IN', session);
      return { data: { session }, error: null };
    });
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });
    renderAt('/sign-in');

    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'ada@example.com', password: 'secret-pass' });
  });

  it('sees the Supabase message when sign-in fails, with the button disabled while it runs', async () => {
    let finish: (value: unknown) => void = () => {};
    supabase.auth.signInWithPassword.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    stubServer();
    renderAt('/sign-in');

    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'wrong-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled());
    finish({ data: { session: null }, error: { message: 'Invalid login credentials' } });
    expect(await screen.findByText('Invalid login credentials')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('signs up with email and password and lands on the profile screen as a new user', async () => {
    supabase.auth.signUp.mockImplementation(async () => {
      supabase.emit('SIGNED_IN', session);
      return { data: { session }, error: null };
    });
    stubServer({ 'GET /v1/users/me': () => json(newProfile) });
    renderAt('/sign-up');

    await fillIn('Email', 'new@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/profile');
    expect(supabase.auth.signUp).toHaveBeenCalledWith({ email: 'new@example.com', password: 'secret-pass' });
  });

  it('sees the Supabase message when sign-up fails', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { session: null, user: null }, error: { message: 'User already registered' } });
    stubServer();
    renderAt('/sign-up');

    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    expect(await screen.findByText('User already registered')).toBeInTheDocument();
  });
});

describe('Signed-in user', () => {
  it('is signed in at boot from the stored session and sees Home with Profile and Sign out in the header', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation');
    expect(within(nav).getByRole('link', { name: 'Home' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile');
    expect(within(nav).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('signs out from the header and lands on the sign-in screen', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });
    renderAt('/');
    await screen.findByRole('heading', { name: 'Home' });

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sign-in');
    expect(supabase.auth.signOut).toHaveBeenCalledOnce();
  });

  it.each(['/', '/no-such-page'])('is sent from %s to the profile screen while the profile is incomplete', async (path) => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json({ ...completeProfile, displayName: null }) });

    renderAt(path);

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/profile');
  });

  it('sees Loading while the session is read and then while the profile loads', async () => {
    let resolveSession: (value: unknown) => void = () => {};
    supabase.auth.getSession.mockReturnValue(new Promise((resolve) => (resolveSession = resolve)));
    let resolveProfile: (response: Response) => void = () => {};
    stubServer({ 'GET /v1/users/me': () => new Promise((resolve) => (resolveProfile = resolve)) });
    renderAt('/');

    expect(await screen.findByText('Loading…')).toBeInTheDocument();

    resolveSession({ data: { session }, error: null });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(`${userServiceUrl}/v1/users/me`, expect.anything()));
    expect(screen.getByText('Loading…')).toBeInTheDocument();

    resolveProfile(json(completeProfile));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('sees a load failure with a Retry button that loads the profile again', async () => {
    signedInAtBoot();
    const responses = [json({ title: 'Internal Server Error' }, 500), json(completeProfile)];
    stubServer({ 'GET /v1/users/me': () => responses.shift()! });
    renderAt('/');

    expect(await screen.findByText("Couldn't load your profile")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('is signed out when user-service answers 401', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json({ title: 'Unauthorized' }, 401) });

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(supabase.auth.signOut).toHaveBeenCalledOnce();
  });

  it('is signed out when user-service answers 401 even if Supabase cannot be reached', async () => {
    supabase.auth.signOut.mockImplementation(async (options?: { scope?: string }) => {
      if (options?.scope !== 'local') {
        return { error: { message: 'Failed to fetch' } };
      }
      supabase.emit('SIGNED_OUT', null);
      return { error: null };
    });
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json({ title: 'Unauthorized' }, 401) });

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it.each(['/sign-in', '/sign-up'])('is redirected from %s to Home', async (path) => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });

    renderAt(path);

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('sees Page not found for an unknown route', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });

    renderAt('/no-such-page');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});

describe('Profile screen', () => {
  it('starts with the current name, city and radius', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });

    renderAt('/profile');

    expect(await screen.findByLabelText('Display name')).toHaveValue('Ada');
    expect(screen.getByLabelText('City')).toHaveValue('Zürich, Zurich, CH');
    expect(screen.getByLabelText('Search radius')).toHaveValue('40');
    expect(screen.getByText('40 km')).toBeInTheDocument();
  });

  it('searches cities once the input has 2 characters and typing has paused, and lists them by label', async () => {
    signedInAtBoot();
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=zu': () => json([zurich, zug]),
    });
    renderAt('/profile');

    await fillIn('City', 'z');
    await pause(400);
    await fillIn('City', 'zu');
    await fillIn('City', 'z');
    await fillIn('City', 'zu');

    expect(await screen.findByRole('button', { name: 'Zürich, Zurich, CH' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zug, CH' })).toBeInTheDocument();
    expect(cityRequests()).toEqual([`${userServiceUrl}/v1/cities?query=zu`]);
  });

  it('shows only the latest search results when an earlier response arrives late', async () => {
    signedInAtBoot();
    let answerFirst: (response: Response) => void = () => {};
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=zu': () => new Promise((resolve) => (answerFirst = resolve)),
      'GET /v1/cities?query=zug': () => json([zug]),
    });
    renderAt('/profile');

    await fillIn('City', 'zu');
    await vi.waitFor(() => expect(cityRequests()).toHaveLength(1));
    await fillIn('City', 'zug');
    expect(await screen.findByRole('button', { name: 'Zug, CH' })).toBeInTheDocument();
    answerFirst(json([zurich]));
    await pause(50);

    expect(screen.queryByRole('button', { name: 'Zürich, Zurich, CH' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zug, CH' })).toBeInTheDocument();
  });

  it('shows a message when the city search fails', async () => {
    signedInAtBoot();
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=zu': () => json({ title: 'Service Unavailable' }, 503),
    });
    renderAt('/profile');

    await fillIn('City', 'zu');

    expect(await screen.findByText('City search failed. Try again.')).toBeInTheDocument();
  });

  it('saves the name as typed, the picked city and the radius, then goes Home after the first save', async () => {
    signedInAtBoot();
    let putBody: unknown;
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=zu': () => json([zurich, zug]),
      'PUT /v1/users/me': (init) => {
        putBody = JSON.parse(String(init?.body));
        return json({ ...completeProfile, displayName: 'Ada', radiusKm: 60 });
      },
    });
    renderAt('/profile');

    expect(await screen.findByLabelText('Search radius')).toHaveValue('25');
    await fillIn('Display name', ' Ada ');
    await fillIn('City', 'zu');
    fireEvent.click(await screen.findByRole('button', { name: 'Zürich, Zurich, CH' }));
    await fillIn('Search radius', '60');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(putBody).toEqual({ displayName: ' Ada ', cityId: 'city-zurich', radiusKm: 60 });
    const userServiceCalls = vi.mocked(fetch).mock.calls.filter(([input]) => String(input).startsWith(userServiceUrl));
    expect(userServiceCalls).toHaveLength(3);
    for (const [, callInit] of userServiceCalls) {
      expect(new Headers(callInit?.headers).get('Authorization')).toBe('Bearer access-token-1');
    }
  });

  it('stays on the profile screen and shows Saved after a later save, with Save disabled while it runs', async () => {
    signedInAtBoot();
    let answerPut: (response: Response) => void = () => {};
    stubServer({
      'GET /v1/users/me': () => json(completeProfile),
      'PUT /v1/users/me': () => new Promise((resolve) => (answerPut = resolve)),
    });
    renderAt('/profile');

    await fillIn('Display name', 'Ada L.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
    answerPut(json({ ...completeProfile, displayName: 'Ada L.' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(window.location.pathname).toBe('/profile');
  });

  it('clears the picked city when the city is typed again and shows each validation error next to its field', async () => {
    signedInAtBoot();
    let putBody: unknown;
    stubServer({
      'GET /v1/users/me': () => json(completeProfile),
      'PUT /v1/users/me': (init) => {
        putBody = JSON.parse(String(init?.body));
        return json(
          {
            title: 'Bad Request',
            status: 400,
            errors: [
              { field: 'displayName', message: 'Display name must not be blank.' },
              { field: 'cityId', message: 'City is required.' },
              { field: 'radiusKm', message: 'Radius must be from 1 to 100.' },
            ],
          },
          400,
        );
      },
    });
    renderAt('/profile');

    await fillIn('City', 'Zürich, Zurich, C');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => expect(screen.getByLabelText('City')).toHaveAccessibleDescription('City is required.'));
    expect(putBody).toEqual({ displayName: 'Ada', cityId: null, radiusKm: 40 });
    expect(screen.getByLabelText('Display name')).toHaveAccessibleDescription('Display name must not be blank.');
    expect(screen.getByLabelText('Search radius')).toHaveAccessibleDescription('Radius must be from 1 to 100.');
    expect(screen.queryByText("Couldn't save your profile. Try again.")).not.toBeInTheDocument();
  });

  it.each([
    ['a validation error on another field', () => json({ status: 400, errors: [{ field: 'other', message: 'Bad.' }] }, 400)],
    ['a server error', () => json({ title: 'Internal Server Error' }, 500)],
    [
      'a network error',
      () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])('shows a general message when saving fails with %s', async (_case, answer: Handler) => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile), 'PUT /v1/users/me': answer });
    renderAt('/profile');

    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    expect(await screen.findByText("Couldn't save your profile. Try again.")).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });
});
