import { NavLink, Outlet } from 'react-router';
import { useAuth } from './auth';
import { useConfig } from './config';
import { useProfile } from './profile';

export default function Shell() {
  const { environment } = useConfig();
  const { status, signOut } = useAuth();
  const profileState = useProfile();
  const showLinks = profileState.status !== 'loaded' || profileState.profile.onboarded;

  return (
    <div className="shell">
      <header className="header">
        <span className="brand">swapr</span>
        {environment !== 'prod' && (
          <span className="badge" role="status" aria-label="Environment">
            {environment}
          </span>
        )}
        <nav className="nav">
          {status === 'signedIn' && (
            <>
              {showLinks && (
                <>
                  <NavLink to="/">Home</NavLink>
                  <NavLink to="/profile">Profile</NavLink>
                </>
              )}
              <button type="button" className="link-button" onClick={() => void signOut()}>
                Sign out
              </button>
            </>
          )}
        </nav>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
