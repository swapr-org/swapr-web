import { createContext, useContext, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import { isUnauthorized } from './api';
import { useUserService, type Profile } from './userService';

export type ProfileState =
  | { status: 'loading' }
  | { status: 'failed'; retry: () => void }
  | { status: 'loaded'; profile: Profile; replace: (profile: Profile) => void };

type Stored = { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; profile: Profile };

const ProfileContext = createContext<ProfileState | null>(null);

export function isComplete(profile: Profile): boolean {
  return profile.displayName !== null && profile.city !== null;
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const userService = useUserService();
  const signedIn = status === 'signedIn';
  const [stored, setStored] = useState<Stored>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [wasSignedIn, setWasSignedIn] = useState(signedIn);

  if (signedIn !== wasSignedIn) {
    setWasSignedIn(signedIn);
    setStored({ status: 'loading' });
  }

  const load = useEffectEvent(() => userService.getProfile());

  useEffect(() => {
    if (!signedIn) {
      return;
    }
    let active = true;
    load().then(
      (profile) => active && setStored({ status: 'loaded', profile }),
      (error: unknown) => active && !isUnauthorized(error) && setStored({ status: 'failed' }),
    );
    return () => {
      active = false;
    };
  }, [signedIn, attempt]);

  let state: ProfileState;
  if (stored.status === 'failed') {
    state = {
      status: 'failed',
      retry: () => {
        setStored({ status: 'loading' });
        setAttempt((current) => current + 1);
      },
    };
  } else if (stored.status === 'loaded') {
    state = { ...stored, replace: (profile) => setStored({ status: 'loaded', profile }) };
  } else {
    state = stored;
  }

  return <ProfileContext.Provider value={state}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileState {
  const state = useContext(ProfileContext);
  if (state === null) {
    throw new Error('useProfile must be used inside ProfileProvider');
  }
  return state;
}

export function useLoadedProfile(): { profile: Profile; replace: (profile: Profile) => void } {
  const state = useProfile();
  if (state.status !== 'loaded') {
    throw new Error('useLoadedProfile must be used once the profile has loaded');
  }
  return state;
}
