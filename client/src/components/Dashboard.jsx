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
  if (status === 'not_applicable') return 'No refund applicable – Payment was not completed.';
  if (status === 'refund_not_eligible') return 'This booking is not eligible for a simulated refund.';
  return '';
};

const REFUND_STAGES = [
  { id: 'refund_initiated', label: 'Refund Initiated' },
  { id: 'refund_processing', label: 'Refund Processing' },
  { id: 'refund_completed', label: 'Refund Completed' },
];

function RefundTracking({ booking }) {
  const refundStatus = getRefundStatus(booking);
  const total = bookingAmount(booking);
  const refundAmount = refundAmountFor(booking) || (['refund_initiated', 'refund_processing', 'refund_completed'].includes(refundStatus) ? total : 0);
  const initiatedAt = booking.refundInitiatedAt || booking.refund?.initiatedAt || booking.cancellationDate || booking.refund?.cancellationDate;
  const processingAt = booking.refundProcessingAt || booking.refund?.processingAt;
  const completedAt = booking.refundCompletedDate || booking.refund?.completedDate;
  const expectedDate = booking.refundExpectedDate || booking.refund?.expectedRefundDate;
  const paymentMethod = booking.paymentMethod || booking.refund?.method || '';
  const refundTransactionId = booking.refundTransactionId || booking.refund?.transactionId || '';
  const refundReason = refundReasonFor(booking);
  const isTrackable = ['refund_initiated', 'refund_processing', 'refund_completed'].includes(refundStatus);
  const stageDates = [initiatedAt, processingAt, completedAt];
  const currentIndex = REFUND_STAGES.findIndex((stage) => stage.id === refundStatus);
  const trackerId = `refund-tracker-${booking.id || booking.bookingRef}`;

  if (!isTrackable) {
    return (
      <div className="auth-confirmation" style={{ marginTop: '16px', marginBottom: 0 }} aria-labelledby={`${trackerId}-heading`}>
        <h3 id={`${trackerId}-heading`} className="auth-confirmation__title">
          {refundStatus === 'not_applicable' ? 'No Refund Applicable' : 'Refund Not Eligible'}
        </h3>
        <p className="auth-confirmation__copy">
          {refundStatus === 'not_applicable'
            ? 'No refund applicable – Payment was not completed.'
            : `${refundStatusLabel(refundStatus)}. ${refundReason}`}
        </p>
      </div>
    );
  }

  return (
    <section
      aria-labelledby={`${trackerId}-heading`}
      style={{
        marginTop: '16px',
        padding: '16px',
        border: '1px solid var(--border-hairline)',
        borderRadius: 'var(--radius-sm)',
        background: 'rgba(255, 255, 255, 0.4)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <h3 id={`${trackerId}-heading`} className="auth-confirmation__title" style={{ margin: 0 }}>Track Refund</h3>
        <span className={`status-pill ${refundStatus === 'refund_completed' ? 'status-pill--confirmed' : 'status-pill--cancelled'}`}>
          {refundStatusLabel(refundStatus)}
        </span>
      </div>

      <ol style={{ listStyle: 'none', margin: '18px 0 0', padding: 0 }}>
        {REFUND_STAGES.map((stage, index) => {
          const reached = index <= currentIndex;
          const isCurrent = index === currentIndex;
          const stageDate = stageDates[index];
          const showCheck = reached;
          return (
            <li
              key={stage.id}
              aria-current={isCurrent ? 'step' : undefined}
              style={{ display: 'flex', gap: '12px', position: 'relative' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: '26px',
                    height: '26px',
                    flexShrink: 0,
                    borderRadius: '999px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '13px',
                    fontWeight: 700,
                    border: reached ? '1px solid var(--primary-wine)' : '1px solid var(--border-strong)',
                    background: reached ? 'var(--primary-wine)' : 'transparent',
                    color: reached ? '#fff' : 'var(--text-muted)',
                    boxShadow: isCurrent ? '0 0 0 4px rgba(101, 29, 45, 0.16)' : 'none',
                  }}
                >
                  {showCheck ? '✓' : index + 1}
                </span>
                {index < REFUND_STAGES.length - 1 && (
                  <span
                    aria-hidden="true"
                    style={{
                      width: '2px',
                      flex: 1,
                      minHeight: '28px',
                      marginTop: '4px',
                      background: index < currentIndex ? 'var(--primary-wine)' : 'var(--border-hairline)',
                    }}
                  />
                )}
              </div>
              <div style={{ paddingBottom: index < REFUND_STAGES.length - 1 ? '16px' : 0 }}>
                <strong style={{ color: isCurrent ? 'var(--primary-wine)' : 'var(--text-charcoal)' }}>
                  {stage.label}
                </strong>
                {isCurrent && (
                  <span style={{ marginLeft: '8px', fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--secondary-terracotta)' }}>
                    Current
                  </span>
                )}
                <div style={{ marginTop: '3px', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                  {reached
                    ? (stageDate ? formatDateTime(stageDate) : (isCurrent ? (refundStatus === 'refund_completed' ? 'Completed' : 'In progress') : 'Completed'))
                    : 'Pending'}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <dl className="registration-confirmation__details" style={{ marginTop: '16px' }}>
        <div><dt>Refund Amount</dt><dd>{formatRupees(refundAmount)}</dd></div>
        <div><dt>Refund Transaction ID</dt><dd>{refundTransactionId ? <code>{refundTransactionId}</code> : 'Pending'}</dd></div>
        <div><dt>Original Payment Method</dt><dd>{paymentMethod ? paymentMethodLabel(paymentMethod) : '—'}</dd></div>
        <div><dt>Refund Initiated On</dt><dd>{initiatedAt ? formatDateTime(initiatedAt) : '—'}</dd></div>
        <div><dt>Expected Refund Completion</dt><dd>{expectedDate ? formatDate(expectedDate) : '—'}</dd></div>
        {refundStatus === 'refund_completed' && completedAt && (
          <div><dt>Refund Completed On</dt><dd>{formatDateTime(completedAt)}</dd></div>
        )}
        {booking.transactionId && <div><dt>Original Payment Transaction ID</dt><dd><code>{booking.transactionId}</code></dd></div>}
      </dl>

      {refundStatus === 'refund_completed' ? (
        <p className="registration-confirmation__note" role="status">
          Refund completed: {formatRupees(refundAmount)} has been marked as completed in the simulated refund system{completedAt ? ` on ${formatDateTime(completedAt)}` : ''}. No real money is transferred. This is a demonstration refund only.
        </p>
      ) : (
        <p className="registration-confirmation__note">
          Payments and refunds are simulated. No real money is transferred. This timeline updates automatically when the refund status changes.
        </p>
      )}
    </section>
  );
}

function BookingDetails({
  booking,
  onClose,
  onCancel,
  onRemove,
  onRestore,
  restoringId,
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

      {!isConfirmed && <RefundTracking booking={booking} />}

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
        {onRemove && !booking.hiddenFromMyBookings && canRemoveBooking(booking) && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={removing}
            onClick={() => onRemove(booking)}
          >
            {removing ? 'Removing…' : 'Remove from My Bookings'}
          </button>
        )}
        {onRestore && booking.hiddenFromMyBookings && (
          <button
            type="button"
            className="btn btn--outline"
            disabled={restoringId === (booking.id || booking.bookingRef)}
            onClick={() => onRestore(booking)}
          >
            {restoringId === (booking.id || booking.bookingRef) ? 'Restoring…' : 'Restore to My Bookings'}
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
  onRestore,
  restoringId,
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
        {isConfirmed && !cancellationAllowed && (
          <p>
            Cancellation period expired{cancellationDeadline ? ` on ${formatDateTime(cancellationDeadline)}` : ''}. Cancellation is allowed only within {CANCELLATION_WINDOW_HOURS} hours after booking.
          </p>
        )}
        <p>Booking date: {formatDateTime(booking.createdAt)}</p>
        {!isConfirmed && <RefundTracking booking={booking} />}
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
        {onRemove && !booking.hiddenFromMyBookings && canRemoveBooking(booking) && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={removing}
            onClick={() => onRemove(booking)}
          >
            {removing ? 'Removing…' : 'Remove from My Bookings'}
          </button>
        )}
        {onRestore && booking.hiddenFromMyBookings && (
          <button
            type="button"
            className="btn btn--outline"
            disabled={restoringId === (booking.id || booking.bookingRef)}
            onClick={() => onRestore(booking)}
          >
            {restoringId === (booking.id || booking.bookingRef) ? 'Restoring…' : 'Restore to My Bookings'}
          </button>
        )}
      </div>
    </article>
  );
}

const canRemoveBooking = (booking) => {
  if (!booking || booking.hiddenFromMyBookings) return false;
  if (typeof booking.canRemove === 'boolean') return booking.canRemove;
  if (typeof booking.removable === 'boolean') return booking.removable;
  if (booking.status === 'cancelled') return true;
  if (booking.status === 'confirmed') {
    if (booking.cancellationWindowExpired) return true;
    if (booking.canCancel === false) return true;
    if (booking.eventPast) return true;
  }
  return false;
};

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
  const [restoringId, setRestoringId] = useState('');
  const [bulkRemoveOpen, setBulkRemoveOpen] = useState(false);
  const [bulkRemoving, setBulkRemoving] = useState(false);
  const [archivedBookings, setArchivedBookings] = useState([]);
  const [archivedLoading, setArchivedLoading] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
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

  useEffect(() => {
    if (!user || !showArchived) return undefined;
    let active = true;
    setArchivedLoading(true);
    fetchApiJsonWithRetry(apiUrl('/api/bookings/archived'), { credentials: 'include' }, 'Bookings service')
      .then((data) => {
        if (active) setArchivedBookings(Array.isArray(data.bookings) ? data.bookings : []);
      })
      .catch((err) => {
        if (active) setActionError(err.message);
      })
      .finally(() => {
        if (active) setArchivedLoading(false);
      });
    return () => { active = false; };
  }, [user, showArchived]);

  const activeRefundStatuses = ['refund_initiated', 'refund_processing'];
  const hasActiveRefund = (booking) => booking
    && booking.status === 'cancelled'
    && activeRefundStatuses.includes(getRefundStatus(booking));
  const mineHasActiveRefund = myBookings.some(hasActiveRefund);
  const lookupHasActiveRefund = hasActiveRefund(lookupResult);
  const lookupRef = lookupResult?.bookingRef || '';
  const lookupEmailForPoll = lookupResult?.email || '';
  const lookupStatusForPoll = lookupResult ? getRefundStatus(lookupResult) : '';

  useEffect(() => {
    if (!mineHasActiveRefund && !lookupHasActiveRefund) return undefined;
    let active = true;
    let busy = false;
    const refreshMine = async () => {
      if (!user) return;
      const data = await fetchApiJsonWithRetry(
        apiUrl('/api/bookings/mine'),
        { credentials: 'include' },
        'Bookings service',
        { attempts: 1, timeoutMs: 6000 }
      );
      if (!active || !Array.isArray(data.bookings)) return;
      setMyBookings(data.bookings);
      setDetailsBooking((prev) => {
        if (!prev) return prev;
        const fresh = data.bookings.find((item) => (
          (item.id && prev.id && item.id === prev.id) || item.bookingRef === prev.bookingRef
        ));
        return fresh ? { ...prev, ...fresh, event: fresh.event || prev.event } : prev;
      });
    };
    const refreshLookup = async () => {
      if (!lookupRef || !lookupEmailForPoll) return;
      const data = await fetchApiJsonWithRetry(
        apiUrl('/api/bookings/lookup'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bookingRef: lookupRef, email: lookupEmailForPoll }),
        },
        'Booking lookup',
        { attempts: 1, timeoutMs: 6000 }
      );
      if (!active || !data.booking) return;
      setLookupResult((prev) => (
        prev && prev.bookingRef === data.booking.bookingRef
          ? { ...prev, ...data.booking, event: data.booking.event || prev.event }
          : prev
      ));
      setDetailsBooking((prev) => {
        if (!prev || prev.bookingRef !== data.booking.bookingRef) return prev;
        return { ...prev, ...data.booking, event: data.booking.event || prev.event };
      });
    };
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        if (mineHasActiveRefund) await refreshMine();
        if (lookupHasActiveRefund) await refreshLookup();
      } catch {
        // Keep the current timeline and retry on the next poll.
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => { void tick(); }, 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
    // Poll only while a refund is in an active stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, mineHasActiveRefund, lookupHasActiveRefund, lookupRef, lookupEmailForPoll, lookupStatusForPoll]);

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
    if (!canRemoveBooking(booking)) {
      setRemoveTarget(null);
      setActionError('This booking cannot be removed from My Bookings.');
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
      if (showArchived) {
        fetchApiJsonWithRetry(apiUrl('/api/bookings/archived'), { credentials: 'include' }, 'Bookings service')
          .then((d) => setArchivedBookings(Array.isArray(d.bookings) ? d.bookings : []))
          .catch(() => {});
      }
      setActionMessage(data.message || 'Booking removed from My Bookings. The booking record is preserved.');
    } catch (err) {
      setActionError(err.message);
    } finally {
      removeInFlightRef.current = false;
      setRemovingId('');
    }
  };

  const confirmBulkRemoval = async () => {
    if (bulkRemoving) return;
    setBulkRemoving(true);
    setActionError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl('/api/bookings/remove-all'), {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      });
      const data = await readApiJson(response, 'Booking service');
      setMyBookings((prev) => prev.filter((item) => !canRemoveBooking(item)));
      setBulkRemoveOpen(false);
      if (showArchived) {
        fetchApiJsonWithRetry(apiUrl('/api/bookings/archived'), { credentials: 'include' }, 'Bookings service')
          .then((d) => setArchivedBookings(Array.isArray(d.bookings) ? d.bookings : []))
          .catch(() => {});
      }
      setActionMessage(data.message || 'Eligible bookings removed from My Bookings. Booking records are preserved.');
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBulkRemoving(false);
    }
  };

  const handleRestore = async (booking) => {
    if (!booking || restoringId) return;
    const key = booking.id || booking.bookingRef;
    setRestoringId(key);
    setActionError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl(`/api/bookings/${encodeURIComponent(booking.id)}/restore`), {
        method: 'PATCH',
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      });
      const data = await readApiJson(response, 'Booking service');
      const sameBooking = (item) => item && (item.id === booking.id || item.bookingRef === booking.bookingRef);
      setArchivedBookings((prev) => prev.filter((item) => !sameBooking(item)));
      if (data.booking) {
        setMyBookings((prev) => {
          const exists = prev.some(sameBooking);
          if (exists) {
            return prev.map((item) => (sameBooking(item) ? { ...item, ...data.booking, event: data.booking.event || item.event, hiddenFromMyBookings: false } : item));
          }
          return [{ ...data.booking, hiddenFromMyBookings: false }, ...prev];
        });
      }
      setDetailsBooking((prev) => (prev && sameBooking(prev) ? { ...prev, hiddenFromMyBookings: false } : prev));
      setActionMessage(data.message || 'Booking restored to My Bookings. The booking record is preserved.');
    } catch (err) {
      setActionError(err.message);
    } finally {
      setRestoringId('');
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
              <h2 id="remove-booking-heading" className="dashboard__title">Remove this booking from your My Bookings?</h2>
              <p className="dashboard__notice">
                Your booking will remain valid and confirmed. This action only hides it from your personal bookings list. It does not cancel your registration.
              </p>
              {actionError && <p className="auth-error" role="alert">{actionError}</p>}
              <div className="registration-confirmation__actions">
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={Boolean(removingId)}
                  onClick={() => { setRemoveTarget(null); setActionError(''); }}
                >
                  Keep Booking
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={Boolean(removingId)}
                  onClick={() => void confirmRemoval()}
                >
                  {removingId ? 'Removing…' : 'Remove Booking'}
                </button>
              </div>
            </section>
          </div>
        )}

        {bulkRemoveOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-remove-heading"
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
              <h2 id="bulk-remove-heading" className="dashboard__title">Remove All Eligible Bookings?</h2>
              <p className="dashboard__notice">
                {myBookings.filter(canRemoveBooking).length} booking{myBookings.filter(canRemoveBooking).length === 1 ? '' : 's'} will be removed from your My Bookings list. Your bookings will remain valid and confirmed. This action only hides them from your personal bookings list.
              </p>
              {actionError && <p className="auth-error" role="alert">{actionError}</p>}
              <div className="registration-confirmation__actions">
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={bulkRemoving}
                  onClick={() => { setBulkRemoveOpen(false); setActionError(''); }}
                >
                  Keep Bookings
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={bulkRemoving}
                  onClick={() => void confirmBulkRemoval()}
                >
                  {bulkRemoving ? 'Removing…' : 'Remove All'}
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
            onRestore={user ? handleRestore : undefined}
            restoringId={restoringId}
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
            {myBookings.filter(canRemoveBooking).length > 0 && (
              <div className="registration-confirmation__actions" style={{ marginBottom: '12px' }}>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => setBulkRemoveOpen(true)}
                >
                  Remove All Eligible Bookings ({myBookings.filter(canRemoveBooking).length})
                </button>
              </div>
            )}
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

        {user && (
          <section className="dashboard__panel" aria-labelledby="archived-bookings-heading" style={{ marginTop: '16px' }}>
            <div className="admin-filters">
              <h2 id="archived-bookings-heading" className="dashboard__title" style={{ marginBottom: 0 }}>Archived Bookings</h2>
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived ? 'Hide Archived' : 'Show Archived'}
              </button>
            </div>
            {showArchived && (
              archivedLoading ? (
                <p className="dashboard__empty">Loading archived bookings…</p>
              ) : archivedBookings.length > 0 ? (
                <div className="booking-list" style={{ marginTop: '12px' }}>
                  {archivedBookings.map((booking) => (
                    <RegistrationCard
                      key={booking.id || booking.bookingRef}
                      booking={booking}
                      cancellingId={cancellingId}
                      removingId={removingId}
                      restoringId={restoringId}
                      onViewDetails={setDetailsBooking}
                      onViewEvent={onViewEvent}
                      onTicket={handleTicket}
                      onRestore={handleRestore}
                      ticketBusyKey={ticketBusyKey}
                    />
                  ))}
                </div>
              ) : (
                <p className="dashboard__empty">No archived bookings.</p>
              )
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
