import { useState } from 'react';
import { GatherlyLogoMark, MenuIcon } from './Icons';

const NAV_LINKS = [
  { label: 'Home', href: '/' },
  { label: 'Explore Events', href: '/events' },
  { label: 'Categories', href: '/#categories' },
  { label: 'Contact Us', href: '/contact' },
];

export default function Navbar({ user, onLogout, onNavigate }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const goTo = (event, path) => {
    event.preventDefault();
    setMobileOpen(false);
    onNavigate(path);
  };

  const routeLink = (path, label, variant, mobile = false) => (
    <a
      href={path}
      className={`btn ${variant} ${mobile ? 'btn--full' : ''}`}
      onClick={(event) => goTo(event, path)}
    >
      {label}
    </a>
  );

  const accountActions = (mobile = false) => (
    user ? (
      <>
        {routeLink('/my-bookings', 'My Bookings', 'navbar__my-events', mobile)}
        {user.role === 'admin' && routeLink('/admin', 'Manager', mobile ? 'btn--outline' : 'navbar__signin', mobile)}
        <button
          type="button"
          className={mobile ? 'btn btn--primary btn--full' : 'btn btn--primary'}
          onClick={() => {
            setMobileOpen(false);
            onLogout();
          }}
        >
          Logout
        </button>
      </>
    ) : (
      <>
        {routeLink('/my-bookings', 'My Bookings', 'navbar__my-events', mobile)}
        {routeLink('/login', 'Sign In', mobile ? 'btn--outline' : 'navbar__signin', mobile)}
        {routeLink('/register', 'Sign Up', mobile ? 'btn--primary' : 'navbar__signup', mobile)}
      </>
    )
  );
  return (
    <header className="navbar">
      <div className="container navbar__inner">
        <a href="/" className="navbar__brand" aria-label="Gatherly home" onClick={(e) => goTo(e, '/')}>
          <span className="navbar__logo-mark"><GatherlyLogoMark /></span>
          <span className="navbar__brand-text">Gatherly</span>
        </a>

        <nav className="navbar__links" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="navbar__link"
              onClick={(event) => goTo(event, item.href)}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="navbar__actions">{accountActions(false)}</div>

        <button
          type="button"
          className="navbar__mobile-toggle"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          <MenuIcon isOpen={mobileOpen} />
        </button>
      </div>

      {mobileOpen && (
        <div className="navbar__mobile-drawer" role="dialog" aria-label="Mobile navigation">
          <nav className="navbar__mobile-links">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="navbar__mobile-link"
                onClick={(event) => goTo(event, item.href)}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="navbar__mobile-actions">{accountActions(true)}</div>
        </div>
      )}
    </header>
  );
}
