import { NavLink, Outlet } from 'react-router';
import { useAuth } from './auth';
import { useConfig } from './config';
import { isComplete, useProfile } from './profile';

export default function Shell() {
  const { environment } = useConfig();
  const { status, signOut } = useAuth();
  const profileState = useProfile();
  const loaded = profileState.status === 'loaded';
  const showLinks = !loaded || profileState.profile.onboarded;
  const showHome = !loaded || isComplete(profileState.profile);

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
                  {showHome && (
                    <>
                      <NavLink to="/">Home</NavLink>
                      <NavLink to="/browse">Browse</NavLink>
                      <NavLink to="/listings">My listings</NavLink>
                      <NavLink to="/offers">My offers</NavLink>
                      <NavLink to="/inbox">Inbox</NavLink>
                    </>
                  )}
                  <NavLink to="/profile">Profile</NavLink>
                </>
              )}
              <button type="button" className="button button-link" onClick={() => void signOut()}>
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
