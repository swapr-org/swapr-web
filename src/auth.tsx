import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useConfig } from './config';

export type AuthStatus = 'loading' | 'signedIn' | 'signedOut';

export type AuthResult = { ok: true } | { ok: false; error: string };

export type SignUpResult = { ok: true; outcome: 'signedIn' | 'confirmationSent' } | { ok: false; error: string };

export interface Auth {
  status: AuthStatus;
  currentAccessToken: () => string | null;
  refreshAccessToken: () => Promise<void>;
  signUp: (email: string, password: string) => Promise<SignUpResult>;
  resendConfirmation: (email: string) => Promise<AuthResult>;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  updatePassword: (password: string) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
}

interface SupabaseError {
  code?: string;
  name?: string;
  status?: number;
  message?: string;
}

const networkMessage = "Couldn't reach the sign-in service. Check your connection and try again.";
const rateLimitMessage = 'Too many attempts. Wait a few minutes and try again.';
const existsMessage = 'An account with this email already exists.';

const messagesByCode: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  email_not_confirmed: 'Confirm your email first. Check your inbox for the link.',
  user_already_exists: existsMessage,
  email_exists: existsMessage,
  weak_password: 'Choose a password with at least 6 characters.',
  same_password: 'Choose a password different from your current one.',
  over_email_send_rate_limit: rateLimitMessage,
  over_request_rate_limit: rateLimitMessage,
};

export function mapAuthError(error: SupabaseError): string {
  if (error.code !== undefined && error.code in messagesByCode) {
    return messagesByCode[error.code];
  }
  const network = error.name === 'AuthRetryableFetchError' || error.status === 0;
  return network ? networkMessage : 'Something went wrong. Try again.';
}

const clients = new Map<string, SupabaseClient>();

function getClient(url: string, anonKey: string): SupabaseClient {
  const key = `${url}|${anonKey}`;
  let client = clients.get(key);
  if (client === undefined) {
    client = createClient(url, anonKey);
    clients.set(key, client);
  }
  return client;
}

async function run<T extends { error: SupabaseError | null }>(
  call: () => Promise<T>,
): Promise<{ error: string } | { error: null; response: T }> {
  try {
    const response = await call();
    return response.error === null || response.error === undefined
      ? { error: null, response }
      : { error: mapAuthError(response.error) };
  } catch {
    return { error: networkMessage };
  }
}

async function simple(call: () => Promise<{ error: SupabaseError | null }>): Promise<AuthResult> {
  const result = await run(call);
  return result.error === null ? { ok: true } : { ok: false, error: result.error };
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { supabaseUrl, supabaseAnonKey } = useConfig();
  const client = getClient(supabaseUrl, supabaseAnonKey);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const accessToken = useRef<string | null>(null);

  useLayoutEffect(() => {
    accessToken.current = session?.access_token ?? null;
  }, [session]);

  useEffect(() => {
    let active = true;
    client.auth.getSession().then(
      ({ data }) => {
        if (active) {
          setSession((current) => (current === undefined ? data.session : current));
        }
      },
      () => active && setSession((current) => (current === undefined ? null : current)),
    );
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const auth: Auth = {
    status: session === undefined ? 'loading' : session === null ? 'signedOut' : 'signedIn',
    currentAccessToken: () => accessToken.current,
    refreshAccessToken: async () => {
      const { data } = await client.auth.getSession();
      if (data.session === null) {
        throw new Error('session could not be refreshed');
      }
      accessToken.current = data.session.access_token;
    },
    signUp: async (email, password) => {
      const result = await run(() =>
        client.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/` } }),
      );
      if (result.error !== null) {
        return { ok: false, error: result.error };
      }
      return { ok: true, outcome: result.response.data.session === null ? 'confirmationSent' : 'signedIn' };
    },
    resendConfirmation: (email) => simple(() => client.auth.resend({ type: 'signup', email })),
    signIn: (email, password) => simple(() => client.auth.signInWithPassword({ email, password })),
    requestPasswordReset: async (email) => {
      const result = await simple(() =>
        client.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` }),
      );
      const reportable = [networkMessage, rateLimitMessage];
      return result.ok || reportable.includes(result.error) ? result : { ok: true };
    },
    updatePassword: (password) => simple(() => client.auth.updateUser({ password })),
    signOut: () => simple(() => client.auth.signOut({ scope: 'local' })),
  };

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (auth === null) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return auth;
}
