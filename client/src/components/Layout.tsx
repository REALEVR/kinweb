import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DemoBanner } from "./DemoBanner";

export function Layout() {
  const { user, ready, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname, hash } = useLocation();

  // A client-side route change should behave like a page load: start at the
  // top, or at the #anchor when there is one.
  useEffect(() => {
    if (hash) {
      const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" }), 50);
      return () => clearTimeout(t);
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);

  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      {import.meta.env.VITE_DEMO && <DemoBanner />}
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true">✦</span> My Family Tree
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>Search</NavLink>
            {user && <NavLink to="/me">My family</NavLink>}
            {user?.isModerator && <NavLink to="/moderation">Moderation</NavLink>}
            {ready && (user ? (
              <button
                className="btn-ghost"
                onClick={() => { signOut(); navigate("/"); }}
                title={`Signed in as ${user.email}`}
              >
                Sign out
              </button>
            ) : (
              <NavLink to="/signin" className="nav-cta">Sign in</NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="wrap" id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <span><span className="brand-mark" aria-hidden="true">✦</span> My Family Tree</span>
          <nav aria-label="Footer">
            <Link to="/#privacy">How privacy works</Link>
            <Link to="/remove">Remove a profile about you</Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
