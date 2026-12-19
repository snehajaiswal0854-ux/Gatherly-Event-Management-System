import { useEffect, useRef, useState } from 'react';
import { CalendarIcon, MapPinIcon, MenuIcon } from './Icons';
import {
  EMAIL_PATTERN,
  apiUrl,
  formatRupees,
  isValidMobile,
  parsePriceAmount,
  readApiJson,
} from '../lib/api';

function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `gi-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function EventModal({
  event,
  user,
  onClose,
  onRegistrationSuccess,
  onOpenMyEvents,
}) {
  const [fullName, setFullName] = useState(() => user?.name || '');
  const [email, setEmail] = useState(() => user?.email || '');
  const [mobileNumber, setMobileNumber] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const idempotencyKeyRef = useRef(makeIdempotencyKey());

  useEffect(() => {
    if (!event) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [event, onClose]);

  if (!event) return null;

  const availableSeats = Math.max(0, Number(event.seatsLeft ?? 0));
  const soldOut = availableSeats <= 0;
  const maxSelectable = Math.min(20, availableSeats);
  const priceAmount = parsePriceAmount(event.price);
  const totalPrice = formatRupees(priceAmount * quantity);

  const resetIdempotency = () => {
    idempotencyKeyRef.current = makeIdempotencyKey();
  };

  const handleSubmit = async (submitEvent) => {
    submitEvent.preventDefault();
    setError('');

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = mobileNumber.trim();
    const qty = Number(quantity);

    if (cleanName.length < 2 || cleanName.length > 100) {
      setError('Please enter your full name (2–100 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!isValidMobile(cleanMobile)) {
      setError('Please enter a valid 10–15 digit mobile number.');
      return;
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > maxSelectable) {
      setError(`Choose between 1 and ${maxSelectable} ${maxSelectable === 1 ? 'ticket' : 'tickets'}.`);
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(apiUrl('/api/bookings'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          eventId: event.id,
          fullName: cleanName,
          email: cleanEmail,
          mobileNumber: cleanMobile,
          quantity: qty,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const data = await readApiJson(response, 'Registration service');
      setConfirmation({
        ...data.booking,
        availableSeats: data.availableSeats,
      });
      onRegistrationSuccess?.(event.id, data.availableSeats, data.booking);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-event-title"
      onClick={onClose}
    >
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="modal__close"
          aria-label="Close event details"
          onClick={onClose}
        >
          <MenuIcon isOpen />
        </button>

        <div className="modal__media">
          <img src={event.image} alt={event.title} className="modal__image" />
        </div>

        <div className="modal__body">
          <span className="modal__category">{event.category}</span>
          <h2 id="modal-event-title" className="modal__title">
            {event.title}
          </h2>
          <p className="modal__host">Hosted by {event.host}</p>

          <div className="modal__details-grid">
            <div className="modal__detail-item">
              <CalendarIcon />
              <span>{event.date}</span>
            </div>
            <div className="modal__detail-item">
              <MapPinIcon />
              <span>
                {event.venue} · {event.location}
              </span>
            </div>
          </div>

          {confirmation ? (
            <section className="registration-confirmation" aria-live="polite">
              <p className="eyebrow">Registration Confirmed</p>
              <h3>You’re registered for {event.title}</h3>
              <div className="registration-confirmation__ref">
                <span>Booking Reference ID</span>
                <strong>{confirmation.bookingRef}</strong>
              </div>
              <dl className="registration-confirmation__details">
                <div><dt>Name</dt><dd>{confirmation.fullName}</dd></div>
                <div><dt>Email</dt><dd>{confirmation.email}</dd></div>
                <div><dt>Mobile</dt><dd>{confirmation.mobileNumber}</dd></div>
                <div><dt>Tickets</dt><dd>{confirmation.quantity} · {formatRupees(priceAmount * confirmation.quantity)}</dd></div>
              </dl>
              <p className="registration-confirmation__note">
                Save your Reference ID (<strong>{confirmation.bookingRef}</strong>) and email address to view or cancel this registration anytime under My Events.
              </p>
              <div className="registration-confirmation__actions">
                <button type="button" className="btn btn--primary" onClick={onClose}>Done</button>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => {
                    onClose();
                    onOpenMyEvents?.(confirmation.bookingRef, confirmation.email);
                  }}
                >
                  Open My Events
                </button>
              </div>
            </section>
          ) : (
            <>
              <p className="modal__description">{event.description}</p>

              <div className="modal__summary-bar">
                <div>
                  <span className="event-card__price-label">Ticket Price</span>
                  <div className="modal__price-row">
                    <span className="modal__price">{event.price}</span>
                    <span className="modal__seats">
                      {soldOut ? 'Sold out' : `${availableSeats} seats remaining`}
                    </span>
                  </div>
                </div>
                {!soldOut && (
                  <div className="modal__total-box">
                    <span className="event-card__price-label">Total</span>
                    <strong>{totalPrice}</strong>
                  </div>
                )}
              </div>

              {soldOut ? (
                <div className="auth-error" role="status">
                  This event is currently sold out. Please check back later or explore other events.
                </div>
              ) : (
                <form className="auth-form registration-form" onSubmit={handleSubmit} noValidate>
                  <h3 className="registration-form__heading">Register directly — no account required</h3>
                  {error && <p className="auth-error" role="alert">{error}</p>}

                  <div className="registration-form__grid">
                    <div className="auth-form__group">
                      <label htmlFor="reg-fullname" className="auth-form__label">Full Name *</label>
                      <input
                        id="reg-fullname"
                        type="text"
                        required
                        minLength={2}
                        maxLength={100}
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => { setFullName(e.target.value); resetIdempotency(); }}
                        placeholder="Your full name"
                        className="auth-form__input"
                      />
                    </div>

                    <div className="auth-form__group">
                      <label htmlFor="reg-email" className="auth-form__label">Email Address *</label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        maxLength={254}
                        autoComplete="email"
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); resetIdempotency(); }}
                        placeholder="you@example.in"
                        className="auth-form__input"
                      />
                    </div>

                    <div className="auth-form__group">
                      <label htmlFor="reg-mobile" className="auth-form__label">Mobile Number *</label>
                      <input
                        id="reg-mobile"
                        type="tel"
                        required
                        maxLength={20}
                        autoComplete="tel"
                        value={mobileNumber}
                        onChange={(e) => { setMobileNumber(e.target.value); resetIdempotency(); }}
                        placeholder="+91 98765 43210"
                        className="auth-form__input"
                      />
                    </div>

                    <div className="auth-form__group">
                      <label htmlFor="reg-quantity" className="auth-form__label">Number of Tickets *</label>
                      <input
                        id="reg-quantity"
                        type="number"
                        required
                        min={1}
                        max={maxSelectable}
                        value={quantity}
                        onChange={(e) => {
                          const parsed = Number.parseInt(e.target.value, 10);
                          setQuantity(Number.isFinite(parsed) ? Math.max(1, Math.min(parsed, maxSelectable)) : 1);
                          resetIdempotency();
                        }}
                        className="auth-form__input"
                      />
                    </div>
                  </div>

                  <button type="submit" disabled={busy} className="btn btn--primary btn--full">
                    {busy ? 'Confirming registration…' : `Book Now · ${totalPrice}`}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
