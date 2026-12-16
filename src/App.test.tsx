import { fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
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
    resend: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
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

function stubServer(handlers: Record<string, Handler> = {}, config: object = validConfig) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/config.json') {
        return json(config);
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

  it('sees a plain sentence when sign-in fails, with the button saying it is working and disabled meanwhile', async () => {
    let finish: (value: unknown) => void = () => {};
    supabase.auth.signInWithPassword.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    stubServer();
    renderAt('/sign-in');

    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'wrong-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled());
    finish({ data: { session: null }, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it.each([
    ['email_not_confirmed', 'Confirm your email first. Check your inbox for the link.'],
    ['over_request_rate_limit', 'Too many attempts. Wait a few minutes and try again.'],
    ['unexpected_failure', 'Something went wrong. Try again.'],
  ])('maps the Supabase code %s to a sentence on sign-in', async (code, sentence) => {
    supabase.auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: { code, message: 'raw text' } });
    stubServer();
    renderAt('/sign-in');

    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(sentence);
    expect(screen.queryByText('raw text')).not.toBeInTheDocument();
  });

  it('sees a connection sentence when Supabase cannot be reached', async () => {
    supabase.auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' },
    });
    stubServer();
    renderAt('/sign-in');

    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't reach the sign-in service. Check your connection and try again.",
    );
  });

  it('clears a form error when a field is edited', async () => {
    supabase.auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { code: 'invalid_credentials', message: 'x' },
    });
    stubServer();
    renderAt('/sign-in');
    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('alert');

    await fillIn('Password', 'secret-pass-2');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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
  });

  it('passes the app origin as the confirmation redirect when signing up', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { session }, error: null });
    stubServer({ 'GET /v1/users/me': () => json(newProfile) });
    renderAt('/sign-up');

    await fillIn('Email', 'new@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    await vi.waitFor(() =>
      expect(supabase.auth.signUp).toHaveBeenCalledWith({
        email: 'new@example.com',
        password: 'secret-pass',
        options: { emailRedirectTo: `${window.location.origin}/` },
      }),
    );
  });

  it('sees a plain sentence when the account already exists', async () => {
    supabase.auth.signUp.mockResolvedValue({
      data: { session: null, user: null },
      error: { code: 'user_already_exists', message: 'User already registered' },
    });
    stubServer();
    renderAt('/sign-up');

    await fillIn('Email', 'ada@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('An account with this email already exists.');
  });

  it('states the password rule up front and blocks a short password with a field error', async () => {
    stubServer();
    renderAt('/sign-up');

    expect(await screen.findByLabelText('Password')).toHaveAccessibleDescription('At least 6 characters');
    await fillIn('Email', 'new@example.com');
    await fillIn('Password', 'short');
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    await vi.waitFor(() =>
      expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/Password must be at least 6 characters\./),
    );
    expect(screen.getByLabelText('Password')).toBeInvalid();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it('replaces the sign-up form with a confirmation message when no session comes back, and can resend', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { session: null, user: { id: 'u' } }, error: null });
    supabase.auth.resend.mockResolvedValue({ data: {}, error: null });
    stubServer();
    renderAt('/sign-up');

    await fillIn('Email', 'new@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    expect(
      await screen.findByText('We sent a confirmation link to new@example.com. Open it to finish signing up.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Resend email' }));

    expect(await screen.findByText('Email sent again.')).toBeInTheDocument();
    expect(supabase.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'new@example.com' });
  });

  it('shows the mapped error when resending the confirmation fails', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { session: null, user: { id: 'u' } }, error: null });
    supabase.auth.resend.mockResolvedValue({ data: {}, error: { code: 'over_email_send_rate_limit', message: 'x' } });
    stubServer();
    renderAt('/sign-up');
    await fillIn('Email', 'new@example.com');
    await fillIn('Password', 'secret-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Resend email' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a few minutes and try again.');
  });
});

describe('Password reset', () => {
  it('is reached from the sign-in page and always says a link was sent if the account exists', async () => {
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: { code: 'user_not_found', message: 'x' } });
    stubServer();
    renderAt('/sign-in');

    fireEvent.click(await screen.findByRole('link', { name: 'Forgot password?' }));
    await fillIn('Email', 'ghost@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(
      await screen.findByText('If an account exists for ghost@example.com, we sent a link to reset your password.'),
    ).toBeInTheDocument();
    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('ghost@example.com', {
      redirectTo: `${window.location.origin}/reset-password`,
    });
  });

  it('shows the rate-limit sentence when the reset request is rate limited', async () => {
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: { code: 'over_email_send_rate_limit', message: 'x' } });
    stubServer();
    renderAt('/forgot-password');

    await fillIn('Email', 'ada@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a few minutes and try again.');
  });

  it('lets a user with a recovery session set a new password and go on signed in', async () => {
    signedInAtBoot();
    supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null });
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });
    renderAt('/reset-password');

    expect(await screen.findByLabelText('New password')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('New password')).toHaveAccessibleDescription('At least 6 characters');
    await fillIn('New password', 'brand-new-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }));

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'brand-new-pass' });
  });

  it('shows the mapped error when the new password equals the old one', async () => {
    signedInAtBoot();
    supabase.auth.updateUser.mockResolvedValue({ data: {}, error: { code: 'same_password', message: 'x' } });
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });
    renderAt('/reset-password');

    await fillIn('New password', 'brand-new-pass');
    fireEvent.click(await screen.findByRole('button', { name: 'Set password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a password different from your current one.');
  });

  it.each([
    ['there is no session', '/reset-password'],
    ['the link carries an auth error', '/reset-password#error=access_denied&error_code=otp_expired'],
  ])('shows the expired message with a way to request a new link when %s', async (_case, path) => {
    if (path.includes('error')) {
      signedInAtBoot();
      stubServer({ 'GET /v1/users/me': () => json(completeProfile) });
    } else {
      stubServer();
    }
    renderAt(path);

    expect(await screen.findByRole('alert')).toHaveTextContent('This reset link has expired or was already used.');
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password');
  });
});

describe('Whole app', () => {
  it('creates one Supabase client under StrictMode', async () => {
    const config = { ...validConfig, supabaseUrl: 'https://strict-mode.supabase.co' };
    stubServer({}, config);
    window.history.pushState({}, '', '/sign-in');

    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await screen.findByRole('heading', { name: 'Sign in' });

    expect(supabase.createClient).toHaveBeenCalledTimes(1);
  });

  it('treats an unreadable stored session as signed out', async () => {
    supabase.auth.getSession.mockRejectedValue(new Error('storage broken'));
    stubServer();

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it.each([
    ['/sign-in', 'Sign in · swapr'],
    ['/sign-up', 'Sign up · swapr'],
    ['/forgot-password', 'Forgot password · swapr'],
  ])('titles %s and moves focus to its heading', async (path, title) => {
    stubServer();
    renderAt(path);

    const heading = await screen.findByRole('heading', { level: 1 });
    await vi.waitFor(() => expect(document.title).toBe(title));
    expect(heading).toHaveFocus();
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

    expect(await screen.findByRole('option', { name: 'Zürich, Zurich, CH' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Zug, CH' })).toBeInTheDocument();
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
    expect(await screen.findByRole('option', { name: 'Zug, CH' })).toBeInTheDocument();
    answerFirst(json([zurich]));
    await pause(50);

    expect(screen.queryByRole('option', { name: 'Zürich, Zurich, CH' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Zug, CH' })).toBeInTheDocument();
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
    fireEvent.click(await screen.findByRole('option', { name: 'Zürich, Zurich, CH' }));
    await fillIn('Search radius', '60');
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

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
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled());
    answerPut(json({ ...completeProfile, displayName: 'Ada L.' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeEnabled();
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

    fireEvent.click(await screen.findByRole('button', { name: 'Save profile' }));

    await vi.waitFor(() =>
      expect(screen.getByLabelText('City')).toHaveAccessibleDescription(/Pick your city from the list\./),
    );
    expect(putBody).toEqual({ displayName: 'Ada', cityId: 'city-zurich', radiusKm: 40 });
    expect(screen.getByLabelText('Display name')).toHaveAccessibleDescription('Enter your display name.');
    expect(screen.getByLabelText('Search radius')).toHaveAccessibleDescription('Pick a search radius from 1 to 100 km.');
    expect(screen.getByLabelText('Display name')).toHaveFocus();
    expect(screen.queryByText('City is required.')).not.toBeInTheDocument();
    expect(screen.queryByText("Couldn't save your profile. Try again.")).not.toBeInTheDocument();
  });

  it('maps a too-long name error from the server to the length sentence', async () => {
    signedInAtBoot();
    stubServer({
      'GET /v1/users/me': () => json(completeProfile),
      'PUT /v1/users/me': () =>
        json({ status: 400, errors: [{ field: 'displayName', message: 'size must be at most 50 characters' }] }, 400),
    });
    renderAt('/profile');

    fireEvent.click(await screen.findByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText('Keep your display name to 50 characters or fewer.')).toBeInTheDocument();
  });

  it('blocks the save with sentences naming each empty field, focuses the first, and clears an error on edit', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(newProfile) });
    renderAt('/profile');

    fireEvent.click(await screen.findByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText('Enter your display name.')).toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toBeInvalid();
    expect(screen.getByLabelText('Display name')).toHaveFocus();
    expect(screen.getByLabelText('City')).toHaveAccessibleDescription(/Enter your city and pick it from the list\./);
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);

    await fillIn('Display name', 'Ada');

    expect(screen.queryByText('Enter your display name.')).not.toBeInTheDocument();
    expect(screen.getByText('Enter your city and pick it from the list.')).toBeInTheDocument();
  });

  it('rejects a name over 50 characters after trimming', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });
    renderAt('/profile');

    await fillIn('Display name', `  ${'a'.repeat(51)}  `);
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText('Keep your display name to 50 characters or fewer.')).toBeInTheDocument();
  });

  it('explains an incomplete profile with an intro and no Home link', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(newProfile) });
    renderAt('/profile');

    expect(
      await screen.findByText('One more step: tell us your name and where you are so we can show items near you.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Home' })).not.toBeInTheDocument();
    expect(document.title).toBe('Profile · swapr');
  });

  it('has an Interests section with an Edit interests link separate from Save profile', async () => {
    signedInAtBoot();
    stubServer({ 'GET /v1/users/me': () => json(completeProfile) });
    renderAt('/profile');

    const section = (await screen.findByRole('heading', { name: 'Interests' })).closest('section') as HTMLElement;

    expect(within(section).getByRole('link', { name: 'Edit interests' })).toHaveAttribute('href', '/onboarding');
    expect(within(section).queryByRole('button', { name: 'Save profile' })).not.toBeInTheDocument();
  });

  it('drives the city combobox by keyboard without submitting the form', async () => {
    signedInAtBoot();
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=zu': () => json([zurich, zug]),
    });
    renderAt('/profile');

    const input = await screen.findByRole('combobox', { name: 'City' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    await fillIn('City', 'zu');
    expect(await screen.findByText('2 cities found')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('option')).toHaveLength(2);

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Zürich, Zurich, CH' })).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', 'city-option-city-zurich');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(screen.getByRole('option', { name: 'Zug, CH' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Zürich, Zurich, CH' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('picks the first option on Enter when none is active, and does not submit', async () => {
    signedInAtBoot();
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=zu': () => json([zurich, zug]),
    });
    renderAt('/profile');

    const input = await screen.findByRole('combobox', { name: 'City' });
    await fillIn('City', 'zu');
    await screen.findByRole('option', { name: 'Zug, CH' });
    const notPrevented = fireEvent.keyDown(input, { key: 'Enter' });

    expect(notPrevented).toBe(false);
    expect(input).toHaveValue('Zürich, Zurich, CH');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it('shows Searching while a search runs and No cities found when it is empty', async () => {
    signedInAtBoot();
    let answer: (response: Response) => void = () => {};
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=qq': () => new Promise((resolve) => (answer = resolve)),
    });
    renderAt('/profile');

    await fillIn('City', 'qq');
    expect(await screen.findByText('Searching…')).toBeInTheDocument();
    answer(json([]));

    expect(await screen.findByText('No cities found')).toBeInTheDocument();
  });

  it('closes the suggestions on blur and flags typed but unpicked city text', async () => {
    signedInAtBoot();
    stubServer({
      'GET /v1/users/me': () => json(newProfile),
      'GET /v1/cities?query=zu': () => json([zurich, zug]),
    });
    renderAt('/profile');

    await fillIn('City', 'zu');
    await screen.findByRole('option', { name: 'Zürich, Zurich, CH' });
    fireEvent.blur(screen.getByLabelText('City'));

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByLabelText('City')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByLabelText('City')).toHaveAccessibleDescription(/Pick your city from the list\./);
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

    fireEvent.click(await screen.findByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText("Couldn't save your profile. Try again.")).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });
});
