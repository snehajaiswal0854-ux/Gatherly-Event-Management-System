import { ArrowRightIcon, MapPinIcon, SearchIcon } from './Icons';

const WHATSAPP_NUMBER = (import.meta.env?.VITE_WHATSAPP_NUMBER || '919162545442').replace(/[^\d]/g, '');

export default function Hero({
  searchQuery,
  locationQuery,
  onSearchChange,
  onLocationChange,
  onExploreSubmit,
  onNavigate,
}) {
  const handleSubmit = (event) => {
    event.preventDefault();
    onExploreSubmit();
  };

  return (
    <section id="home" className="hero">
      <div className="container hero__grid">
        <div className="hero__content">
          <p className="eyebrow">India, out and about</p>

          <h1 className="hero__headline">
            Make room for a little magic
          </h1>

          <p className="hero__description">
            Discover concerts, cultural festivals, college events,
            creative workshops and unforgettable experiences across India.
          </p>

          <form className="hero__search" onSubmit={handleSubmit} role="search">
            <div className="hero__search-field">
              <span className="hero__search-icon" aria-hidden="true">
                <SearchIcon />
              </span>

              <div className="hero__search-input-wrap">
                <label htmlFor="event-search" className="hero__search-label">
                  Event or keyword
                </label>

                <input
                  id="event-search"
                  type="text"
                  value={searchQuery}
                  onChange={(event) => onSearchChange(event.target.value)}
                  placeholder="College fest, music, tech..."
                  className="hero__search-input"
                />
              </div>
            </div>

            <div className="hero__search-divider" aria-hidden="true" />

            <div className="hero__search-field">
              <span className="hero__search-icon" aria-hidden="true">
                <MapPinIcon />
              </span>

              <div className="hero__search-input-wrap">
                <label htmlFor="location-search" className="hero__search-label">
                  Location
                </label>

                <input
  id="location-search"
  type="text"
  value={locationQuery}
  onChange={(event) => onLocationChange(event.target.value)}
  placeholder="Kolkata, Mumbai, Pune..."
  list="gatherly-cities"
  autoComplete="off"
  className="hero__search-input"
/>

<datalist id="gatherly-cities">
  <option value="Kolkata" />
  <option value="Mumbai" />
  <option value="Bengaluru" />
  <option value="Pune" />
  <option value="Delhi" />
</datalist>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn--primary hero__search-btn"
            >
              <span>Explore Events</span>
              <ArrowRightIcon />
            </button>
          </form>

          <div className="hero__meta-row">
            <span>Public event discovery</span>
            <span className="hero__dot" aria-hidden="true">·</span>
            <span>Direct seat registration</span>
            <span className="hero__dot" aria-hidden="true">·</span>
            <span>Instant booking reference</span>
          </div>

          <div className="hero__contact-actions">
            <button
              type="button"
              className="gatherly-enquiry-button"
              onClick={() => onNavigate?.('/contact')}
            >
              Send an Enquiry <span aria-hidden="true">→</span>
            </button>

            {WHATSAPP_NUMBER && (
              <a
                className="hero__whatsapp-inline"
                href={`https://wa.me/${WHATSAPP_NUMBER}?text=Hello%20Gatherly!%20I%20have%20an%20enquiry%20about%20your%20events.`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Contact Gatherly on WhatsApp"
                title="Chat with Gatherly on WhatsApp"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="27"
                  height="27"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20.2 11.6a8.7 8.7 0 0 1-12.9 7.6L3 20l.9-4A8.7 8.7 0 1 1 20.2 11.6Z" />
                  <path d="M8.5 8.2c.4-.5 1-.5 1.4 0l1 1.4c.3.4.2.8-.1 1.1l-.5.5c.7 1.3 1.5 2.1 2.8 2.8l.5-.5c.3-.3.8-.4 1.1-.1l1.4 1c.5.4.5 1 0 1.4-.7.8-1.7 1-2.7.6-2.9-1.2-5.3-3.6-6.5-6.5-.4-1 .1-2 1.6-2.7Z" />
                </svg>
              </a>
            )}
          </div>
        </div>

        <div
          className="hero__visual"
          aria-label="Gatherly event photographs"
        >
          <div className="hero__collage">
            <img
              src="/images/hero-concert.jpg"
              alt="Live concert in India"
            />

            <img
              src="/images/hero-concert2.jpg"
              alt="College cultural festival"
            />

            <img
              src="/images/hero-concert3.jpg"
              alt="Dance performance"
            />

            <img
              src="/images/hero-concert4.jpg"
              alt="Indian event celebration"
            />
          </div>
        </div>
      </div>
    </section>
  );
}