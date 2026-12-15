import { Navigate, Outlet } from 'react-router';
import { useAuth } from './auth';
import { isComplete, useLoadedProfile, useProfile } from './profile';

function Loading() {
  return <p>Loading…</p>;
}

export function SignedOutOnly() {
  const { status } = useAuth();
  if (status === 'loading') {
    return <Loading />;
  }
  if (status === 'signedIn') {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

export function SignedInOnly() {
  const { status } = useAuth();
  if (status === 'loading') {
    return <Loading />;
  }
  if (status === 'signedOut') {
    return <Navigate to="/sign-in" replace />;
  }
  return <Outlet />;
}

export function ProfileLoaded() {
  const state = useProfile();
  if (state.status === 'loading') {
    return <Loading />;
  }
  if (state.status === 'failed') {
    return (
      <div className="load-failed">
        <p>Couldn't load your profile</p>
        <button type="button" onClick={state.retry}>
          Retry
        </button>
      </div>
    );
  }
  return <Outlet />;
}

export function CompleteProfileOnly() {
  const { profile } = useLoadedProfile();
  if (!isComplete(profile)) {
    return <Navigate to="/profile" replace />;
  }
  return <Outlet />;
}

export function OnboardedOnly() {
  const { profile } = useLoadedProfile();
  if (!profile.onboarded) {
    return <Navigate to="/onboarding" replace />;
  }
  return <Outlet />;
}
