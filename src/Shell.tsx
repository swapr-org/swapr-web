import { NavLink, Outlet } from 'react-router';
import { useAuth } from './auth';
import { useConfig } from './config';

export default function Shell() {
  const { environment } = useConfig();
  const { status, signOut } = useAuth();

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
              <NavLink to="/">Home</NavLink>
              <NavLink to="/profile">Profile</NavLink>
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
