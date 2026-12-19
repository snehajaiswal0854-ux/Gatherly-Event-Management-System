import { GatherlyLogoMark } from './Icons';

const SUPPORT_EMAIL = (import.meta.env?.VITE_SUPPORT_EMAIL || '').trim();
const SUPPORT_PHONE = (import.meta.env?.VITE_SUPPORT_PHONE || '').trim();
const BUSINESS_ADDRESS = (import.meta.env?.VITE_BUSINESS_ADDRESS || '').trim();

export default function Footer({ onNavigate }) {
  const handleLink = (event, path) => {
    if (!onNavigate) return;
    event.preventDefault();
    onNavigate(path);
  };

  return (
    <footer className="footer">
      <div className="container footer__grid">
        <div className="footer__about">
          <a href="/" className="footer__brand" onClick={(e) => handleLink(e, '/')}>
            <span className="navbar__logo-mark">
              <GatherlyLogoMark />
            </span>
            <span className="navbar__brand-text">Gatherly</span>
          </a>
          <p className="footer__tagline">
            An editorial event discovery platform connecting curious guests with
            concerts, summits, exhibitions, and studio workshops across India.
          </p>
        </div>

        <div className="footer__column">
          <h3 className="footer__heading">Explore</h3>
          <ul className="footer__list">
            <li>
              <a href="/events" className="footer__link" onClick={(e) => handleLink(e, '/events')}>
                Upcoming Programme
              </a>
            </li>
            <li>
              <a href="/#categories" className="footer__link" onClick={(e) => handleLink(e, '/#categories')}>
                Browse by Category
              </a>
            </li>
            <li>
              <a href="/my-events" className="footer__link" onClick={(e) => handleLink(e, '/my-events')}>
                Find My Registration
              </a>
            </li>
          </ul>
        </div>

        <div className="footer__column">
          <h3 className="footer__heading">Contact</h3>
          <ul className="footer__list">
            <li>
              <a href="/contact" className="footer__link" onClick={(e) => handleLink(e, '/contact')}>
                Send an Enquiry
              </a>
            </li>
            {SUPPORT_EMAIL && (
              <li>
                <a href={`mailto:${SUPPORT_EMAIL}`} className="footer__link">
                  {SUPPORT_EMAIL}
                </a>
              </li>
            )}
            {SUPPORT_PHONE && <li className="footer__text">{SUPPORT_PHONE}</li>}
            {BUSINESS_ADDRESS && <li className="footer__text">{BUSINESS_ADDRESS}</li>}
            <li className="footer__text">Made for memories across India</li>
          </ul>
        </div>

        <div className="footer__column">
          <h3 className="footer__heading">Management</h3>
          <ul className="footer__list">
            <li>
              <a href="/admin" className="footer__link" onClick={(e) => handleLink(e, '/admin')}>
                Event Manager Portal
              </a>
            </li>
            <li>
              <a href="/#about" className="footer__link" onClick={(e) => handleLink(e, '/#about')}>
                Our Standards
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="container footer__bottom">
        <p className="footer__copyright">
          © 2026 Gatherly. Made for India.
        </p>
        <div className="footer__legal">
          <a href="/#about" className="footer__link" onClick={(e) => handleLink(e, '/#about')}>
            Curation Standards
          </a>
          <span aria-hidden="true">·</span>
          <a href="/contact" className="footer__link" onClick={(e) => handleLink(e, '/contact')}>
            Support
          </a>
        </div>
      </div>
    </footer>
  );
}
