import { createClient, type Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useConfig } from './config';

export type AuthStatus = 'loading' | 'signedIn' | 'signedOut';

export interface Auth {
  status: AuthStatus;
  accessToken: string | null;
  signUp: (email: string, password: string) => Promise<string | undefined>;
  signIn: (email: string, password: string) => Promise<string | undefined>;
  signOut: () => Promise<string | undefined>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { supabaseUrl, supabaseAnonKey } = useConfig();
  const [client] = useState(() => createClient(supabaseUrl, supabaseAnonKey));
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    client.auth.getSession().then(({ data }) => {
      if (active) {
        setSession((current) => (current === undefined ? data.session : current));
      }
    });
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const auth: Auth = {
    status: session === undefined ? 'loading' : session === null ? 'signedOut' : 'signedIn',
    accessToken: session?.access_token ?? null,
    signUp: async (email, password) => (await client.auth.signUp({ email, password })).error?.message,
    signIn: async (email, password) => (await client.auth.signInWithPassword({ email, password })).error?.message,
    signOut: async () => (await client.auth.signOut({ scope: 'local' })).error?.message,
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
