import EventCard from './EventCard';
import { MapPinIcon } from './Icons';

export default function FeaturedEvents({
  events,
  totalCount,
  selectedCategory = 'All',
  searchQuery = '',
  locationQuery = '',
  onlyAvailable = false,
  cities = [],
  nearbyStatus = '',
  nearbyBusy = false,
  onUseMyLocation,
  onLocationChange,
  onToggleAvailableOnly,
  onResetFilters,
  onViewDetails,
  title = 'Featured Events',
  eyebrow = 'Curated Programme',
  sectionId = 'explore',
  showFilters = true,
  loading = false,
  errorMessage = '',
}) {
  const hasFilters = showFilters && (
    selectedCategory !== 'All' ||
    searchQuery.trim() !== '' ||
    locationQuery.trim() !== '' ||
    onlyAvailable
  );

  return (
    <section id={sectionId} className="section featured-events">
      <div className="container">
        <div className="section-header">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2 className="section-title">{title}</h2>
          </div>

          <div className="featured-events__status">
            <span className="featured-events__count">
              Showing {events.length} of {totalCount} gatherings
            </span>
            {hasFilters && (
              <button
                type="button"
                className="btn btn--text"
                onClick={onResetFilters}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

        {showFilters && (
          <div className="discovery-toolbar">
            <div className="discovery-toolbar__nearby">
              <button
                type="button"
                className="btn btn--outline"
                onClick={onUseMyLocation}
                disabled={nearbyBusy || cities.length === 0}
              >
                <MapPinIcon />
                <span>{nearbyBusy ? 'Detecting location…' : 'Find Events Near Me'}</span>
              </button>

              {cities.length > 0 && (
                <label className="discovery-toolbar__select-wrap">
                  <span className="sr-only">Filter by city</span>
                  <select
                    aria-label="Filter events by city"
                    className="discovery-toolbar__select"
                    value={cities.includes(locationQuery) ? locationQuery : ''}
                    onChange={(e) => onLocationChange(e.target.value)}
                  >
                    <option value="">All cities</option>
                    {cities.map((city) => (
                      <option key={city} value={city}>{city}</option>
                    ))}
                  </select>
                </label>
              )}

              <label className="discovery-toolbar__checkbox">
                <input
                  type="checkbox"
                  checked={onlyAvailable}
                  onChange={(e) => onToggleAvailableOnly(e.target.checked)}
                />
                <span>Available seats only</span>
              </label>
            </div>

            {nearbyStatus && (
              <p className="discovery-toolbar__status" role="status">{nearbyStatus}</p>
            )}
          </div>
        )}

        {hasFilters && (
          <div className="active-filters" aria-live="polite">
            {selectedCategory !== 'All' && (
              <span className="filter-pill">Category: {selectedCategory}</span>
            )}
            {searchQuery.trim() !== '' && (
              <span className="filter-pill">Keyword: “{searchQuery.trim()}”</span>
            )}
            {locationQuery.trim() !== '' && (
              <span className="filter-pill">City / Venue: {locationQuery.trim()}</span>
            )}
            {onlyAvailable && (
              <span className="filter-pill">Available seats only</span>
            )}
          </div>
        )}

        {loading ? (
          <div className="empty-state" role="status">
            <p className="empty-state__eyebrow">Loading Programme</p>
            <h3 className="empty-state__title">Fetching live events from the database…</h3>
          </div>
        ) : errorMessage ? (
          <div className="empty-state" role="alert">
            <p className="empty-state__eyebrow">Events Unavailable</p>
            <h3 className="empty-state__title">Live events could not be loaded right now.</h3>
            <p className="empty-state__copy">{errorMessage}</p>
          </div>
        ) : events.length > 0 ? (
          <div className="events-grid">
            {events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onViewDetails={onViewDetails}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <p className="empty-state__eyebrow">No Matches Found</p>
            <h3 className="empty-state__title">
              {totalCount === 0
                ? 'No published events are in the database yet.'
                : 'No gatherings match your current search.'}
            </h3>
            <p className="empty-state__copy">
              {totalCount === 0
                ? 'Run the database seed script to populate upcoming events.'
                : 'Try broadening your city or keyword, or return to the full programme.'}
            </p>
            {hasFilters && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={onResetFilters}
              >
                View All Events
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
