import { useEffect, useRef, useState } from 'react';
import { EMAIL_PATTERN, apiUrl, fetchApiJsonWithRetry, formatRupees, parsePriceAmount, readApiJson } from '../lib/api';
import {
  CANCELLATION_POLICY,
  CANCELLATION_WINDOW_HOURS,
  canCancelBooking,
  downloadPdfBlob,
  fetchTicketPdf,
  getCancellationDeadline,
  getRefundStatus,
  openPdfBlob,
  paymentMethodLabel,
  paymentStatusLabel,
  refundStatusLabel,
} from '../lib/payments';

const BOOKING_REFS_KEY = 'gatherly_booking_refs';

const getSavedBookingRefs = () => {
  try {
    return JSON.parse(localStorage.getItem(BOOKING_REFS_KEY) || '[]');
  } catch {
    return [];
  }
};

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-IN', { dateStyle: 'medium' });
};

const bookingAmount = (booking) => {
  if (Number.isFinite(Number(booking.totalAmount))) return Number(booking.totalAmount);
  const unit = Number.isFinite(Number(booking.unitAmount))
    ? Number(booking.unitAmount)
    : parsePriceAmount(booking.event?.price);
  return unit * Number(booking.quantity || 0);
};

const cancellationMessage = (booking, data) => {
  const base = `Booking ${booking.bookingRef} was cancelled and ${booking.quantity} ${booking.quantity === 1 ? 'seat was' : 'seats were'} restored.`;
  const refund = data.refund;
  if (!refund) return base;
  if (refund.status === 'refund_initiated') {
    return `${base} Refund Initiated: ${formatRupees(refund.amount || 0)}. Expected refund date: ${formatDate(refund.expectedRefundDate)}. Payments and refunds are simulated — no real money is transferred.`;
  }
  if (refund.status === 'not_applicable') {
    return `${base} Refund Not Applicable – Payment Not Completed. No payment was taken for this booking.`;
  }
  if (refund.status === 'refund_not_eligible') {
    return `${base} Refund Not Eligible. ${refund.reason || 'This booking is not eligible for a refund.'}`;
  }
  return base;
};

const refundAmountFor = (booking) => {
  if (Number.isFinite(Number(booking.refundAmount))) return Number(booking.refundAmount);
  if (Number.isFinite(Number(booking.refund?.amount))) return Number(booking.refund.amount);
  return 0;
};

const refundReasonFor = (booking) => {
  if (booking.refundReason) return booking.refundReason;
  if (booking.refund?.reason) return booking.refund.reason;
  const status = getRefundStatus(booking);
  if (status === 'not_applicable') return 'Payment was not completed for this booking, so a refund is not applicable.';
  if (status === 'refund_not_eligible') return 'This booking is not eligible for a simulated refund.';
  return '';
};

function RefundSection({ booking }) {
  const refundStatus = getRefundStatus(booking);
  const total = bookingAmount(booking);
  const refundAmount = Number.isFinite(Number(booking.refundAmount))
    ? Number(booking.refundAmount)
    : Number.isFinite(Number(booking.refund?.amount))
      ? Number(booking.refund.amount)
      : (['refund_initiated', 'refund_processing', 'refund_completed'].includes(refundStatus) ? total : 0);
  const cancellationDate = booking.cancellationDate || booking.refund?.cancellationDate;
  const expectedDate = booking.refundExpectedDate || booking.refund?.expectedRefundDate;
  const completedDate = booking.refundCompletedDate || booking.refund?.completedDate;
  const policyDays = booking.refundPolicyDays ?? booking.refund?.policyDays ?? 7;
  const refundReason = refundReasonFor(booking);

  return (
    <div className="auth-confirmation" style={{ marginTop: '16px', marginBottom: 0 }}>
      <h3 className="auth-confirmation__title">Refund Details</h3>
      <p className="auth-confirmation__copy">
        Refund information for this cancelled booking.
      </p>
      <dl className="registration-confirmation__details">
        <div><dt>Original Amount</dt><dd>{formatRupees(total)}</dd></div>
        <div><dt>Refund Amount</dt><dd>{formatRupees(refundAmount)}</dd></div>
        <div><dt>Cancellation Date</dt><dd>{formatDateTime(cancellationDate)}</dd></div>
        <div><dt>Expected Refund Date</dt><dd>{refundStatus === 'refund_not_eligible' || refundStatus === 'not_applicable' ? 'Not Applicable' : formatDate(expectedDate)}</dd></div>
        {refundStatus === 'refund_completed' && (
          <div><dt>Refund Completed Date</dt><dd>{formatDate(completedDate || expectedDate)}</dd></div>
        )}
        <div><dt>Refund Status</dt><dd><strong>{refundStatusLabel(refundStatus)}</strong></dd></div>
        {refundReason && <div><dt>Refund Note</dt><dd>{refundReason}</dd></div>}
      </dl>
      <p className="registration-confirmation__note">
        Refund policy: {policyDays} calendar days for eligible refunds. This is a project demonstration rule, not a real financial guarantee. Payments and refunds are simulated, so no real money is transferred.
      </p>
    </div>
  );
}

function BookingDetails({
  booking,
  onClose,
  onCancel,
  onRemove,
  onTicket,
  ticketBusyKey,
  removingId,
}) {
  const event = booking.event;
  const isConfirmed = booking.status === 'confirmed';
  const cardKey = booking.id || booking.bookingRef;
  const ticketBusy = ticketBusyKey === cardKey;
  const removing = removingId === cardKey;
  const unitPrice = Number.isFinite(Number(booking.unitAmount)) ? Number(booking.unitAmount) : parsePriceAmount(event?.price);
  const refundStatus = getRefundStatus(booking);
  const cancellationAllowed = canCancelBooking(booking);
  const cancellationDeadline = getCancellationDeadline(booking);

  return (
    <section className="dashboard__panel" aria-labelledby="booking-details-heading">
      <div className="admin-filters">
        <h2 id="booking-details-heading" className="dashboard__title" style={{ marginBottom: 0 }}>Booking Details</h2>
        <span className={`status-pill ${isConfirmed ? 'status-pill--confirmed' : 'status-pill--cancelled'}`}>
          {isConfirmed ? 'Confirmed' : 'Cancelled'}
        </span>
      </div>
      <dl className="registration-confirmation__details" style={{ marginTop: '16px' }}>
        <div><dt>Booking Reference</dt><dd>{booking.bookingRef}</dd></div>
        <div><dt>Registration ID</dt><dd>{booking.registrationId}</dd></div>
        <div><dt>Event Name</dt><dd>{event?.title || 'Event'}</dd></div>
        <div><dt>Event Date</dt><dd>{event?.date || '—'}</dd></div>
        <div><dt>Venue</dt><dd>{event ? `${event.venue}, ${event.location}` : '—'}</dd></div>
        <div><dt>Registrant</dt><dd>{booking.fullName}</dd></div>
        <div><dt>Email</dt><dd>{booking.email}</dd></div>
        <div><dt>Phone Number</dt><dd>{booking.mobileNumber}</dd></div>
        <div><dt>Ticket Quantity</dt><dd>{booking.quantity}</dd></div>
        <div><dt>Price per Ticket</dt><dd>{formatRupees(unitPrice)}</dd></div>
        <div><dt>Total Amount</dt><dd>{formatRupees(bookingAmount(booking))}</dd></div>
        <div><dt>Payment Status</dt><dd>{paymentStatusLabel(booking.paymentStatus || 'legacy_unpaid')}</dd></div>
        {booking.transactionId && <div><dt>Transaction ID</dt><dd>{booking.transactionId}</dd></div>}
        {booking.paymentMethod && <div><dt>Payment Method</dt><dd>{paymentMethodLabel(booking.paymentMethod)}</dd></div>}
        <div><dt>Booking Status</dt><dd>{isConfirmed ? 'Confirmed' : 'Cancelled'}</dd></div>
        {!isConfirmed && <div><dt>Refund Status</dt><dd>{refundStatusLabel(refundStatus)}</dd></div>}
        <div><dt>Booking Date</dt><dd>{formatDateTime(booking.createdAt)}</dd></div>
      </dl>

      {!isConfirmed && <RefundSection booking={booking} />}

      {!isConfirmed && (
        <p className="dashboard__notice" style={{ marginTop: '14px' }}>
          This booking is cancelled and cannot be cancelled again. Your original booking and registration IDs are preserved for your records.
        </p>
      )}
      {isConfirmed && !cancellationAllowed && (
        <p className="dashboard__notice" style={{ marginTop: '14px' }} role="status">
          Cancellation period expired{cancellationDeadline ? ` on ${formatDateTime(cancellationDeadline)}` : ''}. A booking can be cancelled only within {CANCELLATION_WINDOW_HOURS} hours after it was created.
        </p>
      )}

      <div className="registration-confirmation__actions" style={{ marginTop: '18px' }}>
        {isConfirmed && onTicket && (
          <>
            <button
              type="button"
              className="btn btn--outline"
              disabled={ticketBusy}
              onClick={() => onTicket(booking, 'view')}
            >
              View Confirmation
            </button>
            <button
              type="button"
              className="btn btn--outline"
              disabled={ticketBusy}
              onClick={() => onTicket(booking, 'download')}
            >
              {ticketBusy ? 'Preparing Confirmation…' : 'Download Confirmation'}
            </button>
          </>
        )}
        {isConfirmed && onCancel && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={!cancellationAllowed}
            title={cancellationAllowed ? '' : `Cancellation is allowed only within ${CANCELLATION_WINDOW_HOURS} hours after booking.`}
            onClick={() => onCancel(booking)}
          >
            Cancel Booking
          </button>
        )}
        {!isConfirmed && onRemove && !booking.hiddenFromMyBookings && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={removing}
            onClick={() => onRemove(booking)}
          >
            {removing ? 'Removing…' : 'Remove from My Bookings'}
          </button>
        )}
        <button type="button" className="btn btn--primary" onClick={onClose}>
          Close Details
        </button>
      </div>
    </section>
  );
}

function RegistrationCard({
  booking,
  onCancel,
  onRemove,
  onViewDetails,
  cancellingId,
  removingId,
  onViewEvent,
  onTicket,
  ticketBusyKey,
}) {
  const event = booking.event;
  const isConfirmed = booking.status === 'confirmed';
  const unitPrice = Number.isFinite(Number(booking.unitAmount)) ? Number(booking.unitAmount) : parsePriceAmount(event?.price);
  const totalAmount = Number.isFinite(Number(booking.totalAmount)) ? Number(booking.totalAmount) : unitPrice * booking.quantity;
  const paymentStatus = booking.paymentStatus || 'legacy_unpaid';
  const refundStatus = getRefundStatus(booking);
  const refundAmount = refundAmountFor(booking);
  const refundReason = refundReasonFor(booking);
  const expectedRefundDate = booking.refundExpectedDate || booking.refund?.expectedRefundDate;
  const completedRefundDate = booking.refundCompletedDate || booking.refund?.completedDate;
  const cancellationAllowed = canCancelBooking(booking);
  const cancellationDeadline = getCancellationDeadline(booking);
  const cardKey = booking.id || booking.bookingRef;
  const ticketBusy = ticketBusyKey === cardKey;
  const removing = removingId === cardKey;

  return (
    <article className="booking-item">
      {event?.image && <img src={event.image} alt={event.title} className="booking-item__image" />}
      <div className="booking-item__details">
        <div className="booking-item__top">
          <span className={`status-pill ${isConfirmed ? 'status-pill--confirmed' : 'status-pill--cancelled'}`}>
            {isConfirmed ? 'Confirmed' : 'Cancelled'}
          </span>
          <span className="booking-item__ref">Ref: {booking.bookingRef}</span>
          <span className="booking-item__ref">Registration ID: {booking.registrationId}</span>
        </div>
        <h3>{event?.title || 'Event'}</h3>
        {event && <p>{event.date} · {event.venue}, {event.location}</p>}
        <p>
          Registrant: {booking.fullName} ({booking.email} · {booking.mobileNumber})
        </p>
        <p>
          {booking.quantity} {booking.quantity === 1 ? 'ticket' : 'tickets'} · {formatRupees(totalAmount)}
        </p>
        <p>
          Payment: {paymentStatusLabel(paymentStatus)} · Booking: {isConfirmed ? 'Confirmed' : 'Cancelled'}
        </p>
        {(booking.transactionId || booking.paymentMethod) && (
          <p>
            {booking.transactionId ? `Transaction ID: ${booking.transactionId}` : ''}
            {booking.transactionId && booking.paymentMethod ? ' · ' : ''}
            {booking.paymentMethod ? `Method: ${paymentMethodLabel(booking.paymentMethod)}` : ''}
          </p>
        )}
        {!isConfirmed && (
          <>
            <p>Refund Status: {refundStatusLabel(refundStatus)}{refundAmount > 0 ? ` · ${formatRupees(refundAmount)}` : ''}</p>
            {refundStatus === 'refund_initiated' || refundStatus === 'refund_processing' ? (
              <p>Expected Refund Date: {formatDate(expectedRefundDate)}</p>
            ) : null}
            {refundStatus === 'refund_completed' && (
              <p>Refund Completed On: {formatDate(completedRefundDate || expectedRefundDate)}</p>
            )}
            {refundReason && <p>Refund Note: {refundReason}</p>}
          </>
        )}
        {isConfirmed && !cancellationAllowed && (
          <p>
            Cancellation period expired{cancellationDeadline ? ` on ${formatDateTime(cancellationDeadline)}` : ''}. Cancellation is allowed only within {CANCELLATION_WINDOW_HOURS} hours after booking.
          </p>
        )}
        <p>Booking date: {formatDateTime(booking.createdAt)}</p>
      </div>
      <div className="booking-item__actions">
        {onViewDetails && (
          <button type="button" className="btn btn--primary" onClick={() => onViewDetails(booking)}>
            View Details
          </button>
        )}
        {event && onViewEvent && (
          <button type="button" className="btn btn--outline" onClick={() => onViewEvent(event)}>
            View Event
          </button>
        )}
        {isConfirmed && onTicket && (
          <button
            type="button"
            className="btn btn--outline"
            disabled={ticketBusy}
            onClick={() => onTicket(booking, 'download')}
          >
            {ticketBusy ? 'Preparing Ticket…' : 'Download Ticket'}
          </button>
        )}
        {isConfirmed && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={cancellingId === cardKey || !cancellationAllowed}
            title={cancellationAllowed ? '' : `Cancellation is allowed only within ${CANCELLATION_WINDOW_HOURS} hours after booking.`}
            onClick={() => onCancel(booking)}
          >
            {cancellingId === cardKey ? 'Cancelling…' : 'Cancel Booking'}
          </button>
        )}
        {!isConfirmed && onRemove && !booking.hiddenFromMyBookings && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={removing}
            onClick={() => onRemove(booking)}
          >
            {removing ? 'Removing…' : 'Remove from My Bookings'}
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
  const [mineLoaded, setMineLoaded] = useState(false);
  const [mineReloadToken, setMineReloadToken] = useState(0);
  const [mineError, setMineError] = useState('');
  const [cancellingId, setCancellingId] = useState('');
  const [removingId, setRemovingId] = useState('');
  const [ticketBusyKey, setTicketBusyKey] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [detailsBooking, setDetailsBooking] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);
  const cancelInFlightRef = useRef(false);
  const removeInFlightRef = useRef(false);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    setMineLoading(true);
    setMineLoaded(false);
    setMineError('');
    setMyBookings([]);
    fetchApiJsonWithRetry(apiUrl('/api/bookings/mine'), { credentials: 'include' }, 'Bookings service')
      .then((data) => {
        if (active) {
          setMyBookings(Array.isArray(data.bookings) ? data.bookings : []);
          setMineError('');
          setMineLoaded(true);
        }
      })
      .catch((err) => {
        if (active) {
          setMineError(err.message);
          setMineLoaded(false);
        }
      })
      .finally(() => {
        if (active) setMineLoading(false);
      });
    return () => { active = false; };
  }, [user, mineReloadToken]);

  const handleLookup = async (e) => {
    e.preventDefault();
    setLookupError('');
    setActionMessage('');
    setActionError('');
    const cleanRef = bookingRef.trim().toUpperCase();
    const cleanEmail = lookupEmail.trim().toLowerCase();

    if (!/^GI-[A-F0-9]{6,20}$/.test(cleanRef)) {
      setLookupError('Enter a valid booking reference ID (e.g. GI-1A2B3C4D).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setLookupError('Enter the email address used during booking.');
      return;
    }

    setLookupBusy(true);
    try {
      const data = await fetchApiJsonWithRetry(
        apiUrl('/api/bookings/lookup'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bookingRef: cleanRef, email: cleanEmail }),
        },
        'Booking lookup'
      );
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

  const applyCancelledBooking = (booking, data) => {
    const updated = data.booking && typeof data.booking === 'object'
      ? data.booking
      : { ...booking, status: 'cancelled' };
    const merge = (item) => (
      item && (item.id === booking.id || item.bookingRef === booking.bookingRef)
        ? { ...item, ...updated, event: updated.event || item.event }
        : item
    );
    setMyBookings((prev) => prev.map(merge));
    setLookupResult((prev) => merge(prev));
    setDetailsBooking((prev) => merge(prev));
    setCancelTarget(null);
    if (booking.event?.id) {
      onSeatsRestored?.(booking.event.id, data.availableSeats);
    }
    setActionMessage(cancellationMessage(booking, data));
  };

  const confirmCancellation = async () => {
    if (!cancelTarget || cancelInFlightRef.current) return;
    const booking = cancelTarget;
    if (booking.status !== 'confirmed') {
      setCancelTarget(null);
      setActionError('This booking is already cancelled and cannot be cancelled again.');
      return;
    }
    if (!canCancelBooking(booking)) {
      setActionError(`Cancellation period has expired. A booking can be cancelled only within ${CANCELLATION_WINDOW_HOURS} hours after it was created.`);
      return;
    }

    const key = booking.id || booking.bookingRef;
    cancelInFlightRef.current = true;
    setCancellingId(key);
    setActionError('');
    setActionMessage('');
    setLookupError('');
    setMineError('');
    try {
      const useAccountEndpoint = Boolean(
        user && booking.id && booking.email && booking.email.toLowerCase() === user.email.toLowerCase()
      );
      const response = await fetch(
        apiUrl(useAccountEndpoint
          ? `/api/bookings/${encodeURIComponent(booking.id)}`
          : '/api/bookings/cancel'),
        useAccountEndpoint
          ? { method: 'DELETE', credentials: 'include', signal: AbortSignal.timeout(15000) }
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ bookingRef: booking.bookingRef, email: booking.email }),
              signal: AbortSignal.timeout(15000),
            }
      );
      const data = await readApiJson(response, 'Cancellation service');
      applyCancelledBooking(booking, data);
    } catch (err) {
      setActionError(err.message);
    } finally {
      cancelInFlightRef.current = false;
      setCancellingId('');
    }
  };

  const confirmRemoval = async () => {
    if (!removeTarget || removeInFlightRef.current) return;
    const booking = removeTarget;
    if (booking.status !== 'cancelled') {
      setRemoveTarget(null);
      setActionError('Only cancelled bookings can be removed from My Bookings. Active bookings cannot be removed.');
      return;
    }
    if (!booking.id) {
      setRemoveTarget(null);
      setActionError('Sign in with the booking account to remove this booking from My Bookings.');
      return;
    }

    const key = booking.id || booking.bookingRef;
    removeInFlightRef.current = true;
    setRemovingId(key);
    setActionError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl(`/api/bookings/${encodeURIComponent(booking.id)}/remove`), {
        method: 'PATCH',
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      });
      const data = await readApiJson(response, 'Booking service');
      const sameBooking = (item) => item && (item.id === booking.id || item.bookingRef === booking.bookingRef);
      setMyBookings((prev) => prev.filter((item) => !sameBooking(item)));
      const mergeHidden = (item) => (sameBooking(item)
        ? { ...item, ...(data.booking || {}), event: data.booking?.event || item.event, hiddenFromMyBookings: true }
        : item);
      setLookupResult((prev) => mergeHidden(prev));
      setDetailsBooking((prev) => mergeHidden(prev));
      setRemoveTarget(null);
      setActionMessage(data.message || 'Booking removed from My Bookings. The booking record is preserved.');
    } catch (err) {
      setActionError(err.message);
    } finally {
      removeInFlightRef.current = false;
      setRemovingId('');
    }
  };

  const handleTicket = async (booking, mode) => {
    const key = booking.id || booking.bookingRef;
    setTicketBusyKey(key);
    setLookupError('');
    setMineError('');
    setActionError('');
    try {
      const { blob, filename } = await fetchTicketPdf({
        bookingRef: booking.bookingRef,
        email: booking.email,
      });
      if (mode === 'view') openPdfBlob(blob);
      else downloadPdfBlob(blob, filename);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setTicketBusyKey('');
    }
  };

  return (
    <main className="dashboard section">
      <div className="container">
        <p className="eyebrow">Your Gatherly</p>
        <h1 className="section-title">{user ? `Namaste, ${user.name.split(' ')[0]}.` : 'My Bookings & Booking Lookup'}</h1>
        <p className="hero__description">
          View every booking, open booking details, print your confirmation, and cancel eligible bookings with a simulated refund.
        </p>

        {!user && (
          <div className="auth-confirmation" role="status">
            <h2 className="auth-confirmation__title">Keep all your bookings in one place</h2>
            <p className="auth-confirmation__copy">
              Sign in or create a free account to see all your bookings. You can still find a guest booking below with its Booking Reference and email address.
            </p>
            <div className="registration-confirmation__actions">
              <button type="button" className="btn btn--primary" onClick={() => onNavigate?.('/login?returnTo=/my-bookings')}>
                Sign In
              </button>
              <button type="button" className="btn btn--outline" onClick={() => onNavigate?.('/register?returnTo=/my-bookings')}>
                Create Account
              </button>
            </div>
          </div>
        )}

        {actionMessage && (
          <div className="auth-confirmation" role="status" style={{ position: 'sticky', top: '90px', zIndex: 40 }}>
            <p className="auth-confirmation__copy">{actionMessage}</p>
          </div>
        )}
        {actionError && !cancelTarget && !removeTarget && <p className="auth-error" role="alert">{actionError}</p>}

        {cancelTarget && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-policy-heading"
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
              zIndex: 1000,
            }}
          >
            <section className="dashboard__panel" style={{ maxWidth: '560px', width: '100%', maxHeight: '90vh', overflowY: 'auto', margin: 0 }}>
              <h2 id="cancel-policy-heading" className="dashboard__title">Cancel Booking?</h2>
              <p className="dashboard__notice">
                Booking <strong>{cancelTarget.bookingRef}</strong> for {cancelTarget.event?.title || 'this event'} · {cancelTarget.quantity} {cancelTarget.quantity === 1 ? 'ticket' : 'tickets'}.
              </p>
              <div className="auth-confirmation">
                <h3 className="auth-confirmation__title">Cancellation Policy</h3>
                <p className="auth-confirmation__copy">{CANCELLATION_POLICY}</p>
              </div>
              {actionError && <p className="auth-error" role="alert">{actionError}</p>}
              <div className="registration-confirmation__actions">
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={Boolean(cancellingId)}
                  onClick={() => { setCancelTarget(null); setActionError(''); }}
                >
                  Keep Booking
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={Boolean(cancellingId) || !canCancelBooking(cancelTarget)}
                  onClick={() => void confirmCancellation()}
                >
                  {cancellingId ? 'Cancelling…' : 'Confirm Cancellation'}
                </button>
              </div>
            </section>
          </div>
        )}

        {removeTarget && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-booking-heading"
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
              zIndex: 1000,
            }}
          >
            <section className="dashboard__panel" style={{ maxWidth: '560px', width: '100%', maxHeight: '90vh', overflowY: 'auto', margin: 0 }}>
              <h2 id="remove-booking-heading" className="dashboard__title">Remove from My Bookings?</h2>
              <p className="dashboard__notice">
                Booking <strong>{removeTarget.bookingRef}</strong> will be hidden from your My Bookings list only. The booking record, registration ID, payment information and cancellation history stay in the database and the admin dashboard.
              </p>
              {actionError && <p className="auth-error" role="alert">{actionError}</p>}
              <div className="registration-confirmation__actions">
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={Boolean(removingId)}
                  onClick={() => { setRemoveTarget(null); setActionError(''); }}
                >
                  Keep in My Bookings
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={Boolean(removingId)}
                  onClick={() => void confirmRemoval()}
                >
                  {removingId ? 'Removing…' : 'Remove from My Bookings'}
                </button>
              </div>
            </section>
          </div>
        )}

        {detailsBooking && (
          <BookingDetails
            booking={detailsBooking}
            onClose={() => setDetailsBooking(null)}
            onCancel={setCancelTarget}
            onRemove={user ? setRemoveTarget : undefined}
            removingId={removingId}
            onTicket={handleTicket}
            ticketBusyKey={ticketBusyKey}
          />
        )}

        <section className="dashboard__panel" aria-labelledby="lookup-heading">
          <h2 id="lookup-heading" className="dashboard__title">Find your booking</h2>
          <p className="dashboard__notice">
            For your privacy, both the Booking Reference ID and the booking email address are required.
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
              {lookupBusy ? 'Searching…' : 'Find Booking'}
            </button>
          </form>

          {lookupResult && (
            <div className="booking-list" style={{ marginTop: '24px' }}>
              <RegistrationCard
                booking={lookupResult}
                cancellingId={cancellingId}
                onCancel={setCancelTarget}
                onViewDetails={setDetailsBooking}
                onViewEvent={onViewEvent}
                onTicket={handleTicket}
                ticketBusyKey={ticketBusyKey}
              />
            </div>
          )}
        </section>

        {user && (
          <section className="dashboard__panel" aria-labelledby="account-bookings-heading">
            <h2 id="account-bookings-heading" className="dashboard__title">Bookings for {user.email}</h2>
            {mineError && (
              <div role="alert">
                <p className="auth-error">{mineError}</p>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => setMineReloadToken((value) => value + 1)}
                >
                  Try Again
                </button>
              </div>
            )}
            {mineError ? null : mineLoading || !mineLoaded ? (
              <p className="dashboard__empty">Loading your bookings…</p>
            ) : myBookings.length > 0 ? (
              <div className="booking-list">
                {myBookings.map((booking) => (
                  <RegistrationCard
                    key={booking.id || booking.bookingRef}
                    booking={booking}
                    cancellingId={cancellingId}
                    removingId={removingId}
                    onCancel={setCancelTarget}
                    onRemove={setRemoveTarget}
                    onViewDetails={setDetailsBooking}
                    onViewEvent={onViewEvent}
                    onTicket={handleTicket}
                    ticketBusyKey={ticketBusyKey}
                  />
                ))}
              </div>
            ) : (
              <p className="dashboard__empty">No bookings found for your account email yet.</p>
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
