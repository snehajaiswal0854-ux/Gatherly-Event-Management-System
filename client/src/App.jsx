import { useCallback, useEffect, useMemo, useState } from 'react';
import './App.css';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import Categories from './components/Categories';
import FeaturedEvents from './components/FeaturedEvents';
import WhyChooseUs from './components/WhyChooseUs';
import Footer from './components/Footer';
import EventModal from './components/EventModal';
import AuthModal from './components/AuthModal';
import ForgotPassword from './components/ForgotPassword';
import SecurityQuestionSetup from './components/SecurityQuestionSetup';
import Dashboard from './components/Dashboard';
import AdminDashboard from './components/AdminDashboard';
import ContactPage from './components/ContactPage';
import { apiUrl, formatRupees, readApiJson } from './lib/api';
import { findClosestEventCity } from './lib/location';
import { CATEGORIES, WHY_CHOOSE_PILLARS } from './data/events';

const normalizeEvent = (event, index) => {
  const rawSeats = event.seatsLeft ?? event.availableSeats ?? (
    typeof event.totalCapacity === 'number' && typeof event.bookedSeats === 'number'
      ? event.totalCapacity - event.bookedSeats
      : 0
  );
  const seatsLeft = Number.isFinite(Number(rawSeats)) ? Math.max(0, Number(rawSeats)) : 0;

  return {
    ...event,
    id: String(event.id ?? event._id ?? `live-event-${index + 1}`),
    title: String(event.title ?? event.name ?? 'Gatherly event'),
    category: String(event.category ?? 'Events'),
    date: String(event.date ?? event.startDate ?? 'Date to be announced'),
    location: String(event.location ?? event.city ?? 'India'),
    venue: String(event.venue ?? event.location ?? event.city ?? 'Venue to be announced'),
    price: formatRupees(event.price),
    image: String(event.image ?? '/images/india-college-fest.jpg'),
    description: String(event.description ?? 'Join this upcoming event in India.'),
    host: String(event.host ?? 'Gatherly India'),
    seatsLeft,
    popularityScore: Number(event.popularityScore ?? 0),
  };
};

const authModeForPath = (path) => {
  if (path === '/login') return 'login';
  if (path === '/register' || path === '/signup') return 'register';
  return null;
};

const safeReturnTo = (search) => {
  const value = new URLSearchParams(search).get('returnTo');
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
  return value;
};

const getCachedEvents = () => {
  try {
    const cached = JSON.parse(
      localStorage.getItem('gatherly_events_cache') || '[]'
    );
    return Array.isArray(cached) ? cached : [];
  } catch {
    return [];
  }
};

const EVENTS_ETAG_KEY = 'gatherly_events_etag';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isTransientError = (error) =>
  (typeof error?.status === 'number' && error.status >= 500) ||
  error?.name === 'TypeError' ||
  error?.name === 'TimeoutError';

const getCachedEventsEtag = () => {
  try {
    return localStorage.getItem(EVENTS_ETAG_KEY) || '';
  } catch {
    return '';
  }
};

let eventsRequestPromise = null;
const fetchEventsFromApi = () => {
  if (!eventsRequestPromise) {
    eventsRequestPromise = (async () => {
      let lastError;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const headers = { Accept: 'application/json' };
          const etag = getCachedEventsEtag();
          if (etag) headers['If-None-Match'] = etag;
          const response = await fetch(apiUrl('/api/events'), {
            headers,
            cache: 'no-store',
            signal: AbortSignal.timeout(10000),
          });
          if (response.status === 304) return { notModified: true };
          const data = await readApiJson(response, 'Event service');
          const freshEvents = Array.isArray(data.events) ? data.events.map(normalizeEvent) : [];
          const nextEtag = response.headers.get('etag') || '';
          try {
            localStorage.setItem('gatherly_events_cache', JSON.stringify(freshEvents));
            if (nextEtag) localStorage.setItem(EVENTS_ETAG_KEY, nextEtag);
          } catch {
            // Keep going when browser storage is unavailable.
          }
          return { notModified: false, events: freshEvents };
        } catch (error) {
          lastError = error;
          if (!isTransientError(error) || attempt === 2) break;
          await sleep(400 * (attempt + 1));
        }
      }
      throw lastError;
    })().finally(() => {
      eventsRequestPromise = null;
    });
  }
  return eventsRequestPromise;
};

let sessionRequestPromise = null;
const fetchSessionUser = () => {
  if (!sessionRequestPromise) {
    sessionRequestPromise = fetch(apiUrl('/api/auth/me'), { credentials: 'include', signal: AbortSignal.timeout(7000) })
      .then(async (response) => {
        if (response.status === 401) return null;
        const data = await readApiJson(response, 'Session service');
        return data?.user || null;
      })
      .finally(() => {
        sessionRequestPromise = null;
      });
  }
  return sessionRequestPromise;
};


export default function App() {
  const [pathname, setPathname] = useState(() => {
    if (window.location.pathname === '/dashboard') {
      window.history.replaceState({}, '', '/my-events');
    }
    return window.location.pathname;
  });
  const [hash, setHash] = useState(() => window.location.hash);
  const [searchQuery, setSearchQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
const [selectedEvent, setSelectedEvent] = useState(null);
 const [events, setEvents] = useState(getCachedEvents);
const [eventsLoading, setEventsLoading] = useState(
  () => getCachedEvents().length === 0
);
const [eventsError, setEventsError] = useState('');

  const [nearbyBusy, setNearbyBusy] = useState(false);
  const [nearbyStatus, setNearbyStatus] = useState('');

  const [user, setUser] = useState(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [lookupPrefill, setLookupPrefill] = useState(null);
  const [showSecuritySetup, setShowSecuritySetup] = useState(false);

  const syncLocationFromBrowser = useCallback(() => {
    setPathname(window.location.pathname);
    setHash(window.location.hash);
  }, []);

  useEffect(() => {
    window.addEventListener('popstate', syncLocationFromBrowser);
    return () => window.removeEventListener('popstate', syncLocationFromBrowser);
  }, [syncLocationFromBrowser]);

  const navigate = useCallback((path, replace = false) => {
    setLogoutError('');
    window.history[replace ? 'replaceState' : 'pushState']({}, '', path);
    setPathname(window.location.pathname);
    setHash(window.location.hash);
    if (!path.includes('#') && path !== '/events') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    if (pathname === '/events') {
      requestAnimationFrame(() => document.getElementById('explore')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      return;
    }
    if ((pathname === '/' || pathname === '') && hash) {
      const targetId = hash.slice(1);
      requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }, [pathname, hash]);

  useEffect(() => {
    let active = true;
    fetchSessionUser()
      .then((sessionUser) => {
        if (active && sessionUser) setUser(sessionUser);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSessionChecked(true);
      });
    return () => { active = false; };
  }, []);

  const fetchEvents = useCallback(async ({ silentStart = false, surfaceError = false } = {}) => {
    if (!silentStart) {
      setEventsLoading(true);
      setEventsError('');
    }
    try {
      const result = await fetchEventsFromApi();
      if (!result.notModified) setEvents(result.events);
      setEventsError('');
    } catch (error) {
      const hasCachedEvents = getCachedEvents().length > 0;
      if (surfaceError || !hasCachedEvents) {
        setEventsError(error.message);
        if (!hasCachedEvents) setEvents([]);
      }
    } finally {
      setEventsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchEvents({ silentStart: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchEvents]);

  const updateEventSeats = useCallback((eventId, availableSeats) => {
    if (typeof availableSeats !== 'number' || !Number.isFinite(availableSeats)) return;
    const clamped = Math.max(0, availableSeats);
    setEvents((prev) => prev.map((ev) => (ev.id === eventId ? { ...ev, seatsLeft: clamped, availableSeats: clamped } : ev)));
    setSelectedEvent((prev) => (prev && prev.id === eventId ? { ...prev, seatsLeft: clamped, availableSeats: clamped } : prev));
  }, []);

  const cities = useMemo(
    () => [...new Set(events.map((ev) => ev.location).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [events]
  );

  const categoryCounts = useMemo(
    () =>
      events.reduce((acc, event) => {
        acc[event.category] = (acc[event.category] || 0) + 1;
        return acc;
      }, {}),
    [events]
  );

  const filteredEvents = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    const place = locationQuery.trim().toLowerCase();
    return events.filter(
      (event) =>
        (selectedCategory === 'All' || event.category === selectedCategory) &&
        (!onlyAvailable || event.seatsLeft > 0) &&
        (!term || [event.title, event.category, event.description, event.host].some((v) => v.toLowerCase().includes(term))) &&
        (!place || event.location.toLowerCase().includes(place) || event.venue.toLowerCase().includes(place))
    );
  }, [events, searchQuery, locationQuery, selectedCategory, onlyAvailable]);

  const upcomingEvents = useMemo(() => events.slice(0, 3), [events]);
  const availableEvents = useMemo(() => events.filter((ev) => ev.seatsLeft > 0).slice(0, 3), [events]);
  const popularEvents = useMemo(() => [...events].sort((a, b) => b.popularityScore - a.popularityScore).slice(0, 3), [events]);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setNearbyStatus('Location detection is not supported in your browser. Please select your city from the dropdown.');
      return;
    }
    setNearbyBusy(true);
    setNearbyStatus('Requesting location permission…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const match = findClosestEventCity(position.coords.latitude, position.coords.longitude, cities);
        if (match) {
          setLocationQuery(match.city);
          setNearbyStatus(`Showing events in ${match.city} (nearest city in our event catalogue, ~${match.distanceKm} km away).`);
        } else {
          setNearbyStatus('Could not match your coordinates to a city in the catalogue. Please choose a city manually.');
        }
        setNearbyBusy(false);
      },
      () => {
        setNearbyStatus('Location permission was declined or unavailable. Select your city manually from the city filter.');
        setNearbyBusy(false);
      },
      { timeout: 8000, maximumAge: 300_000 }
    );
  };

  const handleExploreSubmit = () => {
    document.getElementById('explore')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setLocationQuery('');
    setSelectedCategory('All');
    setOnlyAvailable(false);
    setNearbyStatus('');
  };

 const handleAuthenticated = (nextUser) => {
    setUser(nextUser);
    const returnTo = safeReturnTo(window.location.search);
    if (nextUser?.role === 'admin') {
      navigate('/admin', true);
    } else if (returnTo) {
      navigate(returnTo, true);
    } else {
      navigate('/my-bookings', true);
    }
  };

  const handleLogout = async () => {
    setLogoutError('');
    try {
      const response = await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      });
      await readApiJson(response, 'Logout service');
      setUser(null);
      if (pathname === '/account' || pathname === '/admin') {
        navigate('/');
      }
    } catch (err) {
      setLogoutError(err.message || 'Could not sign out right now.');
    }
  };

  const authMode = authModeForPath(pathname);

  useEffect(() => {
    if (user && user.hasSecurityQuestion === false) {
      setShowSecuritySetup(true);
    } else {
      setShowSecuritySetup(false);
    }
  }, [user]);
  const isHomeRoute = pathname === '/' || pathname === '/events' || pathname === '';

  const renderPage = () => {
    if (pathname === '/contact') {
      return <ContactPage onBack={() => navigate('/')} />;
    }

    if (pathname === '/my-events' || pathname === '/my-bookings' || pathname === '/dashboard') {
      return (
        <Dashboard
          key={lookupPrefill?.bookingRef || 'my-events'}
          user={user}
          initialLookup={lookupPrefill}
          onExplore={() => navigate('/')}
          onViewEvent={setSelectedEvent}
          onSeatsRestored={updateEventSeats}
          onNavigate={navigate}
        />
      );
    }

    if (pathname === '/account') {
      if (!sessionChecked) {
        return <main className="auth-loading" role="status">Checking your session…</main>;
      }
      if (!user) {
        return (
          <AuthModal
            mode="login"
            intentMessage="Sign in to view your account details and bookings."
            onSwitchMode={() => navigate('/register')}
            onClose={() => navigate('/')}
            onAuthenticated={(nextUser) => {
              setUser(nextUser);
              navigate('/account', true);
            }}
            onForgotPassword={() => navigate('/forgot-password')}
          />
        );
      }
      return (
        <main className="dashboard section">
          <div className="container">
            <p className="eyebrow">Account Details</p>
            <h1 className="section-title">My Account</h1>
            <div className="dashboard__panel">
              <h2 className="dashboard__title">{user.name}</h2>
              <p className="dashboard__email" style={{ marginTop: 0 }}>Email: {user.email}</p>
              <p className="dashboard__email" style={{ marginTop: 0 }}>Role: {user.role === 'admin' ? 'Event Manager' : 'Member'}</p>
              <div className="dashboard__actions">
                <button type="button" className="btn btn--primary" onClick={() => navigate('/my-bookings')}>
                  View My Bookings
                </button>
                {user.role === 'admin' && (
                  <button type="button" className="btn btn--outline" onClick={() => navigate('/admin')}>
                    Open Manager Dashboard
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>
      );
    }

    if (pathname === '/admin') {
      if (!sessionChecked) {
        return <main className="auth-loading" role="status">Checking manager session…</main>;
      }
      if (!user) {
        return (
          <AuthModal
            mode="login"
            intentMessage="Sign in with your authorized Event Manager credentials to open the manager dashboard."
            onClose={() => navigate('/')}
            onAuthenticated={handleAuthenticated}
            onForgotPassword={() => navigate('/forgot-password')}
          />
        );
      }
      if (user.role !== 'admin') {
        return (
          <main className="dashboard section">
            <div className="container">
              <div className="empty-state">
                <p className="empty-state__eyebrow">403 · Unauthorized</p>
                <h1 className="empty-state__title">Manager access required</h1>
                <p className="empty-state__copy">Your account is not authorized to access the Event Manager dashboard.</p>
                <button type="button" className="btn btn--primary" onClick={() => navigate('/')}>
                  Back to Home
                </button>
              </div>
            </div>
          </main>
        );
      }
      return (
        <AdminDashboard
          user={user}
          onEventsRefresh={() => void fetchEvents({ surfaceError: true })}
          onNavigate={navigate}
        />
      );
    }

    if (pathname === '/forgot-password') {
      return (
        <ForgotPassword onBackToLogin={() => navigate('/login')} />
      );
    }

   if (authMode) {
      return (
        <AuthModal
          mode={authMode}
          onSwitchMode={(nextMode) => navigate(nextMode === 'register' ? '/register' : '/login')}
          onClose={() => navigate('/')}
          onAuthenticated={handleAuthenticated}
          onForgotPassword={() => navigate('/forgot-password')}
        />
      );
    }
    
    if (!isHomeRoute) {
      return (
        <main className="dashboard section">
          <div className="container">
            <div className="empty-state">
              <p className="empty-state__eyebrow">404 · Page Not Found</p>
              <h1 className="empty-state__title">We could not find that page.</h1>
              <p className="empty-state__copy">Return to the Gatherly programme to explore upcoming events across India.</p>
              <button type="button" className="btn btn--primary" onClick={() => navigate('/')}>
                Back to Home
              </button>
            </div>
          </div>
        </main>
      );
    }

    return (
      <main>
       <Hero
  searchQuery={searchQuery}
  locationQuery={locationQuery}
  onSearchChange={setSearchQuery}
  onLocationChange={setLocationQuery}
  onExploreSubmit={handleExploreSubmit}
  onNavigate={navigate}
/>

        <FeaturedEvents
          events={filteredEvents}
          totalCount={events.length}
          selectedCategory={selectedCategory}
          searchQuery={searchQuery}
          locationQuery={locationQuery}
          onlyAvailable={onlyAvailable}
          cities={cities}
          nearbyStatus={nearbyStatus}
          nearbyBusy={nearbyBusy}
          onUseMyLocation={handleUseMyLocation}
          onLocationChange={(city) => {
            setLocationQuery(city);
            setNearbyStatus(city ? `Filtering events in ${city}.` : '');
          }}
          onToggleAvailableOnly={setOnlyAvailable}
          onResetFilters={handleResetFilters}
          onViewDetails={setSelectedEvent}
          loading={eventsLoading}
          errorMessage={eventsError}
        />

        {events.length > 0 && (
          <>
            <FeaturedEvents
              events={upcomingEvents}
              totalCount={events.length}
              onViewDetails={setSelectedEvent}
              title="Upcoming Events"
              eyebrow="Coming Up Across India"
              sectionId="upcoming"
              showFilters={false}
            />

            <FeaturedEvents
              events={availableEvents}
              totalCount={events.filter((ev) => ev.seatsLeft > 0).length}
              onViewDetails={setSelectedEvent}
              title="Currently Available Events"
              eyebrow="Open for Direct Registration"
              sectionId="available"
              showFilters={false}
            />

            <FeaturedEvents
              events={popularEvents}
              totalCount={events.length}
              onViewDetails={setSelectedEvent}
              title="Popular Events in India"
              eyebrow="Loved by Local Communities"
              sectionId="popular"
              showFilters={false}
            />
          </>
        )}

        <Categories
          categories={CATEGORIES}
          selectedCategory={selectedCategory}
          onSelectCategory={(cat) => {
            setSelectedCategory(cat);
            document.getElementById('explore')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          categoryCounts={categoryCounts}
        />
        <WhyChooseUs pillars={WHY_CHOOSE_PILLARS} />
      </main>
    );
  };

  return (
  <div className="page-shell">
    <Navbar user={user} onLogout={handleLogout} onNavigate={navigate} />

    {logoutError && (
      <div className="container">
        <p className="auth-error" role="alert" style={{ marginTop: '16px' }}>
          {logoutError}
        </p>
      </div>
    )}

    {renderPage()}

    {showSecuritySetup && user && (
      <SecurityQuestionSetup
        user={user}
        onSaved={(nextUser) => {
          setUser(nextUser);
          setShowSecuritySetup(false);
        }}
        onSkip={() => setShowSecuritySetup(false)}
      />
    )}

    <EventModal
      key={selectedEvent?.id || 'closed'}
      event={selectedEvent}
      user={user}
      onClose={() => setSelectedEvent(null)}
      onRegistrationSuccess={updateEventSeats}
      onOpenMyEvents={(bookingRef, email) => {
        setLookupPrefill({ bookingRef, email });
        navigate('/my-bookings');
      }}
    />

    <Footer onNavigate={navigate} />
    </div>
  );
}