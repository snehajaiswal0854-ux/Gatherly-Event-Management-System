import { useEffect, useState } from 'react';

const BOOKING_REFS_KEY = 'gatherly_booking_refs';

const getSavedBookingRefs = () => {
  try {
    return JSON.parse(localStorage.getItem(BOOKING_REFS_KEY) || '[]');
  } catch {
    return [];
  }
};
import { EMAIL_PATTERN, apiUrl, formatRupees, parsePriceAmount, readApiJson } from '../lib/api';

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

function RegistrationCard({ booking, onCancel, cancellingId, onViewEvent }) {
  const event = booking.event;
  const isConfirmed = booking.status === 'confirmed';
  const unitPrice = parsePriceAmount(event?.price);

  return (
    <article className="booking-item">
      {event?.image && <img src={event.image} alt={event.title} className="booking-item__image" />}
      <div className="booking-item__details">
        <div className="booking-item__top">
          <span className={`status-pill ${isConfirmed ? 'status-pill--confirmed' : 'status-pill--cancelled'}`}>
            {isConfirmed ? 'Confirmed' : 'Cancelled'}
          </span>
          <span className="booking-item__ref">Ref: {booking.bookingRef}</span>
        </div>
        <h3>{event?.title || 'Event'}</h3>
        {event && <p>{event.date} · {event.venue}, {event.location}</p>}
        <p>
          Registrant: {booking.fullName} ({booking.email} · {booking.mobileNumber})
        </p>
        <p>
          {booking.quantity} {booking.quantity === 1 ? 'ticket' : 'tickets'} · {formatRupees(unitPrice * booking.quantity)}
          {' · '}Registered {formatDateTime(booking.createdAt)}
        </p>
      </div>
      <div className="booking-item__actions">
        {event && onViewEvent && (
          <button type="button" className="btn btn--outline" onClick={() => onViewEvent(event)}>
            View Event
          </button>
        )}
        {isConfirmed && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={cancellingId === (booking.id || booking.bookingRef)}
            onClick={() => onCancel(booking)}
          >
            {cancellingId === (booking.id || booking.bookingRef) ? 'Cancelling…' : 'Cancel Registration'}
          </button>
        )}
      </div>
    </article>
  );
}

export default function Dashboard({
  user,
  initialLookup = null,
  onExplore,
  onViewEvent,
  onSeatsRestored,
  onNavigate,
}) {
  const [bookingRef, setBookingRef] = useState(() => initialLookup?.bookingRef || '');
  const [savedBookingRefs, setSavedBookingRefs] = useState(getSavedBookingRefs);
  const [lookupEmail, setLookupEmail] = useState(() => initialLookup?.email || user?.email || '');
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');

  const [myBookings, setMyBookings] = useState([]);
  const [mineLoading, setMineLoading] = useState(Boolean(user));
  const [mineError, setMineError] = useState('');
  const [cancellingId, setCancellingId] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    fetch(apiUrl('/api/bookings/mine'), { credentials: 'include', signal: AbortSignal.timeout(8000) })
      .then((res) => readApiJson(res, 'Bookings service'))
      .then((data) => {
        if (active) {
          setMyBookings(Array.isArray(data.bookings) ? data.bookings : []);
          setMineError('');
        }
      })
      .catch((err) => {
        if (active) setMineError(err.message);
      })
      .finally(() => {
        if (active) setMineLoading(false);
      });
    return () => { active = false; };
  }, [user]);

  const handleLookup = async (e) => {
    e.preventDefault();
    setLookupError('');
    setActionMessage('');
    const cleanRef = bookingRef.trim().toUpperCase();
    const cleanEmail = lookupEmail.trim().toLowerCase();

    if (!/^GI-[A-F0-9]{6,20}$/.test(cleanRef)) {
      setLookupError('Enter a valid booking reference ID (e.g. GI-1A2B3C4D).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setLookupError('Enter the email address used during registration.');
      return;
    }

    setLookupBusy(true);
    try {
      const response = await fetch(apiUrl('/api/bookings/lookup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingRef: cleanRef, email: cleanEmail }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await readApiJson(response, 'Registration lookup');
      setLookupResult(data.booking);

const updatedRefs = [
  cleanRef,
  ...getSavedBookingRefs().filter((ref) => ref !== cleanRef),
].slice(0, 10);

localStorage.setItem(BOOKING_REFS_KEY, JSON.stringify(updatedRefs));
setSavedBookingRefs(updatedRefs);
    } catch (err) {
      setLookupResult(null);
      setLookupError(err.message);
    } finally {
      setLookupBusy(false);
    }
  };

  const handleGuestCancel = async (booking) => {
    const key = booking.id || booking.bookingRef;
    setCancellingId(key);
    setLookupError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl('/api/bookings/cancel'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingRef: booking.bookingRef, email: booking.email }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await readApiJson(response, 'Cancellation service');
      setLookupResult(data.booking);
      setMyBookings((prev) => prev.map((item) => (item.bookingRef === booking.bookingRef ? { ...item, status: 'cancelled' } : item)));
      if (booking.event?.id) {
        onSeatsRestored?.(booking.event.id, data.availableSeats);
      }
      setActionMessage(`Registration ${booking.bookingRef} was cancelled and ${booking.quantity} ${booking.quantity === 1 ? 'seat was' : 'seats were'} restored.`);
    } catch (err) {
      setLookupError(err.message);
    } finally {
      setCancellingId('');
    }
  };

  const handleAccountCancel = async (booking) => {
    const key = booking.id || booking.bookingRef;
    setCancellingId(key);
    setMineError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl(`/api/bookings/${encodeURIComponent(booking.id)}`), {
        method: 'DELETE',
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      });
      const data = await readApiJson(response, 'Cancellation service');
      setMyBookings((prev) => prev.map((item) => (item.id === booking.id ? { ...item, status: 'cancelled' } : item)));
      if (lookupResult?.bookingRef === booking.bookingRef) {
        setLookupResult((prev) => (prev ? { ...prev, status: 'cancelled' } : prev));
      }
      if (booking.event?.id) {
        onSeatsRestored?.(booking.event.id, data.availableSeats);
      }
      setActionMessage(`Registration ${booking.bookingRef} was cancelled and seats were restored.`);
    } catch (err) {
      setMineError(err.message);
    } finally {
      setCancellingId('');
    }
  };

  return (
    <main className="dashboard section">
      <div className="container">
        <p className="eyebrow">Your Gatherly</p>
        <h1 className="section-title">{user ? `Namaste, ${user.name.split(' ')[0]}.` : 'My Events & Registration Lookup'}</h1>
        <p className="hero__description">
          Enter your booking Reference ID and email address to view or cancel a registration — no account needed.
        </p>

        {actionMessage && (
          <div className="auth-confirmation" role="status">
            <p className="auth-confirmation__copy">{actionMessage}</p>
          </div>
        )}

        <section className="dashboard__panel" aria-labelledby="lookup-heading">
          <h2 id="lookup-heading" className="dashboard__title">Find your registration</h2>
          <p className="dashboard__notice">
            For your privacy, both the Reference ID and the registration email address are required.
          </p>
          {lookupError && <p className="auth-error" role="alert">{lookupError}</p>}

          <form className="lookup-form" onSubmit={handleLookup} noValidate>
            <div className="auth-form__group">
              <label htmlFor="lookup-ref" className="auth-form__label">Reference ID</label>
              <input
                id="lookup-ref"
                type="text"
                required
                value={bookingRef}
                onChange={(e) => setBookingRef(e.target.value)}
                placeholder="GI-XXXXXXXXXXXXXX"
                 list="saved-booking-refs"
      autoComplete="off"
                className="auth-form__input"
              />
              <datalist id="saved-booking-refs">
  {savedBookingRefs.map((ref) => (
    <option key={ref} value={ref} />
  ))}
</datalist>
            </div>
            <div className="auth-form__group">
              <label htmlFor="lookup-email" className="auth-form__label">Email Address</label>
              <input
                id="lookup-email"
                type="email"
                required
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder="you@example.in"
                className="auth-form__input"
              />
            </div>
            <button type="submit" disabled={lookupBusy} className="btn btn--primary">
              {lookupBusy ? 'Searching…' : 'Find Registration'}
            </button>
          </form>

          {lookupResult && (
            <div className="booking-list" style={{ marginTop: '24px' }}>
              <RegistrationCard
                booking={lookupResult}
                cancellingId={cancellingId}
                onCancel={handleGuestCancel}
                onViewEvent={onViewEvent}
              />
            </div>
          )}
        </section>

        {user && (
          <section className="dashboard__panel" aria-labelledby="account-bookings-heading">
            <h2 id="account-bookings-heading" className="dashboard__title">Registrations for {user.email}</h2>
            {mineError && <p className="auth-error" role="alert">{mineError}</p>}
            {mineLoading ? (
              <p className="dashboard__empty">Loading your registrations…</p>
            ) : myBookings.length > 0 ? (
              <div className="booking-list">
                {myBookings.map((booking) => (
                  <RegistrationCard
                    key={booking.id}
                    booking={booking}
                    cancellingId={cancellingId}
                    onCancel={handleAccountCancel}
                    onViewEvent={onViewEvent}
                  />
                ))}
              </div>
            ) : (
              <p className="dashboard__empty">No registrations found for your account email yet.</p>
            )}
          </section>
        )}

        <div className="dashboard__actions">
          <button className="btn btn--primary" type="button" onClick={onExplore}>
            Explore events
          </button>
          {user?.role === 'admin' && (
            <button className="btn btn--outline" type="button" onClick={() => onNavigate?.('/admin')}>
              Open Event Manager Dashboard
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
