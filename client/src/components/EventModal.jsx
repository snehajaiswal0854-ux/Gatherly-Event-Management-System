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
import {
  NET_BANKING_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
  downloadPdfBlob,
  fetchTicketPdf,
  paymentMethodLabel,
  paymentStatusLabel,
} from '../lib/payments';

function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `gi-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const friendlyRequestError = (error, fallback) => {
  if (error && typeof error.status === 'number' && error.status < 500 && error.message && !/returned HTTP/i.test(error.message)) {
    return error.message;
  }
  return fallback;
};

const luhnValid = (number) => {
  let sum = 0;
  let shouldDouble = false;
  for (let i = number.length - 1; i >= 0; i -= 1) {
    let digit = Number(number[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
};

const formatCardNumber = (value) => {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(.{4})/g, '$1 ').trim();
};

const formatExpiry = (value) => {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
};

const validFutureExpiry = (expiry) => {
  const match = /^(0[1-9]|1[0-2])\/(\d{2}|\d{4})$/.exec(expiry);
  if (!match) return false;
  let year = Number(match[2]);
  if (year < 100) year += 2000;
  const month = Number(match[1]);
  return new Date(year, month, 1) > new Date();
};

async function releasePendingCheckout(checkoutRef, email) {
  if (!checkoutRef || !email) return;
  try {
    await fetch(apiUrl('/api/payments/cancel'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ checkoutRef, email }),
      keepalive: true,
    });
  } catch {
    // Pending holds expire automatically if the cancel request cannot be sent.
  }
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
  const [step, setStep] = useState('details');
  const [checkout, setCheckout] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ticketBusy, setTicketBusy] = useState(false);
  const [error, setError] = useState('');
  const [paymentFailure, setPaymentFailure] = useState(null);
  const [confirmation, setConfirmation] = useState(null);

  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [upiId, setUpiId] = useState('');
  const [cardHolderName, setCardHolderName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [bankCode, setBankCode] = useState('');

  const idempotencyKeyRef = useRef(makeIdempotencyKey());

  useEffect(() => {
    if (!event) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (checkout && !confirmation) {
          void releasePendingCheckout(checkout.checkoutRef, checkout.prefill?.email || email.trim().toLowerCase());
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [event, onClose, checkout, confirmation, email]);

  if (!event) return null;

  const availableSeats = Math.max(0, Number(event.seatsLeft ?? 0));
  const soldOut = availableSeats <= 0;
  const maxSelectable = Math.min(20, availableSeats);
  const priceAmount = parsePriceAmount(event.price);
  const isPaidEvent = priceAmount > 0;
  const totalPrice = formatRupees(priceAmount * quantity);
  const confirmationTotal = confirmation?.totalAmount ?? priceAmount * (confirmation?.quantity ?? quantity);
  const paymentTotal = checkout?.amount ? checkout.amount / 100 : priceAmount * quantity;

  const resetIdempotency = () => {
    idempotencyKeyRef.current = makeIdempotencyKey();
  };

  const clearSensitiveFields = () => {
    setCardNumber('');
    setCardCvv('');
  };

  const readDetails = () => {
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = mobileNumber.trim();
    const qty = Number(quantity);

    if (cleanName.length < 2 || cleanName.length > 100) {
      setError('Please enter your full name (2–100 characters).');
      return null;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return null;
    }
    if (!isValidMobile(cleanMobile)) {
      setError('Please enter a valid 10–15 digit mobile number.');
      return null;
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > maxSelectable) {
      setError(`Choose between 1 and ${maxSelectable} ${maxSelectable === 1 ? 'ticket' : 'tickets'}.`);
      return null;
    }
    return { cleanName, cleanEmail, cleanMobile, qty };
  };

  const readPaymentDetails = () => {
    setError('');
    if (paymentMethod === 'upi') {
      const cleanUpi = upiId.trim();
      if (!/^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]{1,}$/.test(cleanUpi)) {
        setError('Enter a valid UPI ID, for example name@bank.');
        return null;
      }
      return { upiId: cleanUpi };
    }
    if (paymentMethod === 'card') {
      const cleanName = cardHolderName.trim();
      const digits = cardNumber.replace(/\D/g, '');
      const expiry = cardExpiry.trim();
      const cvv = cardCvv.trim();
      if (cleanName.length < 2 || cleanName.length > 80) {
        setError('Enter the cardholder name.');
        return null;
      }
      if (!/^\d{13,19}$/.test(digits) || !luhnValid(digits)) {
        setError('Enter a valid card number.');
        return null;
      }
      if (!validFutureExpiry(expiry)) {
        setError('Enter the card expiry date as MM/YY.');
        return null;
      }
      if (!/^\d{3,4}$/.test(cvv)) {
        setError('Enter a valid CVV.');
        return null;
      }
      return { cardHolderName: cleanName, cardNumber: digits, expiry, cvv };
    }
    if (paymentMethod === 'netbanking') {
      if (!NET_BANKING_OPTIONS.some((bank) => bank.code === bankCode)) {
        setError('Select a bank for Net Banking.');
        return null;
      }
      return { bankCode };
    }
    setError('Select a valid payment method.');
    return null;
  };

  const applyConfirmation = (booking, availableSeatsAfter) => {
    const next = {
      ...booking,
      availableSeats: availableSeatsAfter ?? booking.availableSeats,
    };
    setConfirmation(next);
    setStep('confirmation');
    setError('');
    setPaymentFailure(null);
    setCheckout(null);
    setBusy(false);
    clearSensitiveFields();
    onRegistrationSuccess?.(event.id, availableSeatsAfter, booking);
  };

  const handleClose = () => {
    if (checkout && !confirmation) {
      void releasePendingCheckout(checkout.checkoutRef, checkout.prefill?.email || email.trim().toLowerCase());
    }
    onClose();
  };

  const handleBackToDetails = () => {
    if (busy) return;
    setError('');
    setPaymentFailure(null);
    setStep('details');
  };

  const submitFreeBooking = async (details) => {
    if (busy) return;
    setError('');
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
          fullName: details.cleanName,
          email: details.cleanEmail,
          mobileNumber: details.cleanMobile,
          quantity: details.qty,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await readApiJson(response, 'Booking service');
      applyConfirmation(data.booking, data.availableSeats);
    } catch (submitError) {
      if (submitError?.status === 409) resetIdempotency();
      setError(friendlyRequestError(submitError, 'We could not confirm your booking right now. Please try again.'));
      setBusy(false);
    }
  };

  const handleDetailsSubmit = async (submitEvent) => {
    submitEvent.preventDefault();
    setError('');
    const details = readDetails();
    if (!details) return;

    if (isPaidEvent) {
      setStep('review');
      return;
    }

    await submitFreeBooking(details);
  };

  const createCheckoutSession = async (details) => {
    const response = await fetch(apiUrl('/api/payments/checkout'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKeyRef.current,
      },
      body: JSON.stringify({
        eventId: event.id,
        fullName: details.cleanName,
        email: details.cleanEmail,
        mobileNumber: details.cleanMobile,
        quantity: details.qty,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await readApiJson(response, 'Payment service');
    if (data.paid && data.booking) {
      applyConfirmation(data.booking, data.availableSeats);
      return null;
    }
    return data.checkout;
  };

  const handleContinueToPayment = async (submitEvent) => {
    submitEvent.preventDefault();
    if (busy) return;
    setError('');
    setPaymentFailure(null);
    const details = readDetails();
    if (!details) {
      setStep('details');
      return;
    }
    setBusy(true);
    try {
      const nextCheckout = await createCheckoutSession(details);
      if (nextCheckout) {
        setCheckout(nextCheckout);
        setStep('payment');
      }
    } catch (checkoutError) {
      if (checkoutError?.status === 409) resetIdempotency();
      setError(friendlyRequestError(checkoutError, 'Payment could not be started right now. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handlePayNow = async (submitEvent) => {
    submitEvent.preventDefault();
    if (busy) return;
    const details = readDetails();
    if (!details) {
      setStep('details');
      return;
    }
    const paymentDetails = readPaymentDetails();
    if (!paymentDetails) return;

    setError('');
    setPaymentFailure(null);
    setBusy(true);
    try {
      let activeCheckout = checkout;
      if (!activeCheckout) {
        resetIdempotency();
        activeCheckout = await createCheckoutSession(details);
        if (!activeCheckout) return;
        setCheckout(activeCheckout);
      }

      const response = await fetch(apiUrl('/api/payments/confirm'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkoutRef: activeCheckout.checkoutRef,
          email: activeCheckout.prefill?.email || details.cleanEmail,
          paymentMethod,
          paymentDetails,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await readApiJson(response, 'Payment service');

      if (!data.success) {
        setCheckout(null);
        setPaymentFailure({
          transactionId: data.transactionId || '',
          failureReason: data.failureReason || 'Payment could not be completed. Please try again.',
        });
        return;
      }

      applyConfirmation(data.booking, data.availableSeats);
    } catch (payError) {
      setCheckout(null);
      if (payError?.status === 409) resetIdempotency();
      setError(friendlyRequestError(payError, 'Payment could not be completed right now. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleBackFromPayment = async () => {
    if (busy) return;
    setError('');
    setPaymentFailure(null);
    const checkoutRef = checkout?.checkoutRef;
    const customerEmail = checkout?.prefill?.email || email.trim().toLowerCase();
    setCheckout(null);
    setStep('review');
    resetIdempotency();
    if (checkoutRef) await releasePendingCheckout(checkoutRef, customerEmail);
  };

  const handleTicketDownload = async () => {
    if (!confirmation?.bookingRef || !confirmation?.email) return;
    setTicketBusy(true);
    setError('');
    try {
      const { blob, filename } = await fetchTicketPdf({
        bookingRef: confirmation.bookingRef,
        email: confirmation.email,
      });
      downloadPdfBlob(blob, filename);
    } catch (ticketError) {
      setError(ticketError.message);
    } finally {
      setTicketBusy(false);
    }
  };

  const isPaidConfirmation = confirmation?.paymentStatus === 'success';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-event-title"
      onClick={handleClose}
    >
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="modal__close"
          aria-label="Close event details"
          onClick={handleClose}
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
              <p className="eyebrow">
                {isPaidConfirmation ? 'Payment Successful · Booking Confirmed' : 'Booking Confirmed'}
              </p>
              <h3>
                {isPaidConfirmation ? 'Payment receipt and booking confirmation' : `You’re registered for ${event.title}`}
              </h3>
              <div className="registration-confirmation__ref">
                <span>Booking ID</span>
                <strong>{confirmation.bookingRef}</strong>
              </div>
              <div className="registration-confirmation__ref">
                <span>Registration ID</span>
                <strong>{confirmation.registrationId}</strong>
              </div>
              {confirmation.transactionId && (
                <div className="registration-confirmation__ref">
                  <span>Transaction ID</span>
                  <strong>{confirmation.transactionId}</strong>
                </div>
              )}
              <dl className="registration-confirmation__details">
                <div><dt>Event Name</dt><dd>{event.title}</dd></div>
                <div><dt>Event Date</dt><dd>{event.date}</dd></div>
                <div><dt>Venue</dt><dd>{event.venue}, {event.location}</dd></div>
                <div><dt>Name</dt><dd>{confirmation.fullName}</dd></div>
                <div><dt>Email</dt><dd>{confirmation.email}</dd></div>
                <div><dt>Mobile</dt><dd>{confirmation.mobileNumber}</dd></div>
                <div><dt>Ticket Quantity</dt><dd>{confirmation.quantity}</dd></div>
                <div><dt>Price per Ticket</dt><dd>{formatRupees(confirmation.unitAmount ?? priceAmount)}</dd></div>
                <div><dt>Total Amount</dt><dd>{formatRupees(confirmationTotal)}</dd></div>
                {confirmation.paymentMethod && (
                  <div><dt>Payment Method</dt><dd>{paymentMethodLabel(confirmation.paymentMethod)}</dd></div>
                )}
                <div><dt>Payment Status</dt><dd><strong>{paymentStatusLabel(confirmation.paymentStatus)}</strong></dd></div>
                {confirmation.paidAt && (
                  <div><dt>Payment Date</dt><dd>{new Date(confirmation.paidAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>
                )}
                <div><dt>Booking Status</dt><dd><strong>Confirmed</strong></dd></div>
              </dl>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <p className="registration-confirmation__note">
                Your seats are booked. Keep your Booking ID (<strong>{confirmation.bookingRef}</strong>), Registration ID and email address for your records.
                {isPaidConfirmation
                  ? ' Payment was processed by Gatherly’s local payment simulator. No real money was charged.'
                  : ' No payment was needed for this free event.'}
              </p>
              <div className="registration-confirmation__actions">
                <button type="button" className="btn btn--primary" onClick={handleClose}>Done</button>
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={ticketBusy}
                  onClick={handleTicketDownload}
                >
                  {ticketBusy ? 'Preparing Confirmation…' : 'Download Confirmation'}
                </button>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => {
                    onClose();
                    onOpenMyEvents?.(confirmation.bookingRef, confirmation.email);
                  }}
                >
                  Open My Bookings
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
              ) : step === 'payment' ? (
                <form className="auth-form registration-form" onSubmit={handlePayNow} noValidate>
                  <h3 className="registration-form__heading">Payment</h3>
                  {error && <p className="auth-error" role="alert">{error}</p>}
                  {paymentFailure && (
                    <div className="auth-error" role="alert">
                      <strong>Payment Failed.</strong> {paymentFailure.failureReason}
                      {paymentFailure.transactionId && (
                        <>
                          <br />Transaction ID: <strong>{paymentFailure.transactionId}</strong>
                        </>
                      )}
                      <br />Your booking was not confirmed and no seats were booked. Please check your details and try again.
                    </div>
                  )}
                  <dl className="registration-confirmation__details">
                    <div><dt>Event</dt><dd>{event.title}</dd></div>
                    <div><dt>Event Date</dt><dd>{event.date}</dd></div>
                    <div><dt>Venue</dt><dd>{event.venue}, {event.location}</dd></div>
                    <div><dt>Attendee</dt><dd>{fullName.trim()}</dd></div>
                    <div><dt>Ticket Quantity</dt><dd>{quantity}</dd></div>
                    <div><dt>Amount Payable</dt><dd><strong>{formatRupees(paymentTotal)}</strong></dd></div>
                  </dl>

                  <div className="auth-form__group">
                    <span className="auth-form__label">Select Payment Method *</span>
                    <div className="payment-methods" role="radiogroup" aria-label="Select Payment Method">
                      {PAYMENT_METHOD_OPTIONS.map((option) => (
                        <label
                          key={option.id}
                          className={`payment-method ${paymentMethod === option.id ? 'is-selected' : ''}`}
                        >
                          <input
                            type="radio"
                            name="payment-method"
                            value={option.id}
                            checked={paymentMethod === option.id}
                            onChange={() => {
                              setPaymentMethod(option.id);
                              setPaymentFailure(null);
                              setError('');
                            }}
                          />
                          <span className="payment-method__body">
                            <span className="payment-method__title">{option.label}</span>
                            <span className="payment-method__hint">{option.hint}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {paymentMethod === 'upi' && (
                    <div className="auth-form__group">
                      <label htmlFor="pay-upi-id" className="auth-form__label">UPI ID *</label>
                      <input
                        id="pay-upi-id"
                        type="text"
                        autoComplete="off"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="yourname@bank"
                        className="auth-form__input"
                      />
                    </div>
                  )}

                  {paymentMethod === 'card' && (
                    <div className="registration-form__grid">
                      <div className="auth-form__group">
                        <label htmlFor="pay-card-name" className="auth-form__label">Cardholder Name *</label>
                        <input
                          id="pay-card-name"
                          type="text"
                          autoComplete="cc-name"
                          maxLength={80}
                          value={cardHolderName}
                          onChange={(e) => setCardHolderName(e.target.value)}
                          placeholder="Name on card"
                          className="auth-form__input"
                        />
                      </div>
                      <div className="auth-form__group">
                        <label htmlFor="pay-card-number" className="auth-form__label">Card Number *</label>
                        <input
                          id="pay-card-number"
                          type="text"
                          inputMode="numeric"
                          autoComplete="cc-number"
                          value={cardNumber}
                          onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                          placeholder="1234 5678 9012 3456"
                          className="auth-form__input"
                        />
                      </div>
                      <div className="auth-form__group">
                        <label htmlFor="pay-card-expiry" className="auth-form__label">Expiry (MM/YY) *</label>
                        <input
                          id="pay-card-expiry"
                          type="text"
                          inputMode="numeric"
                          autoComplete="cc-exp"
                          value={cardExpiry}
                          onChange={(e) => setCardExpiry(formatExpiry(e.target.value))}
                          placeholder="MM/YY"
                          className="auth-form__input"
                        />
                      </div>
                      <div className="auth-form__group">
                        <label htmlFor="pay-card-cvv" className="auth-form__label">CVV *</label>
                        <input
                          id="pay-card-cvv"
                          type="password"
                          inputMode="numeric"
                          autoComplete="cc-csc"
                          maxLength={4}
                          value={cardCvv}
                          onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="123"
                          className="auth-form__input"
                        />
                      </div>
                    </div>
                  )}

                  {paymentMethod === 'netbanking' && (
                    <div className="auth-form__group">
                      <label htmlFor="pay-bank" className="auth-form__label">Select Bank *</label>
                      <select
                        id="pay-bank"
                        value={bankCode}
                        onChange={(e) => setBankCode(e.target.value)}
                        className="auth-form__input"
                      >
                        <option value="">Choose your bank</option>
                        {NET_BANKING_OPTIONS.map((bank) => (
                          <option key={bank.code} value={bank.code}>{bank.label}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <p className="registration-confirmation__note">
                    Payments are processed by Gatherly’s local simulated payment processor. No real money is charged. Card and UPI details are used only for this payment check and are never stored.
                  </p>
                  <div className="registration-confirmation__actions">
                    <button type="button" className="btn btn--outline" onClick={handleBackFromPayment} disabled={busy}>
                      Back
                    </button>
                    <button type="submit" disabled={busy} className="btn btn--primary">
                      {busy
                        ? (paymentFailure ? 'Retrying Payment…' : 'Processing Payment…')
                        : (paymentFailure ? 'Retry Payment' : `Pay Now · ${formatRupees(paymentTotal)}`)}
                    </button>
                  </div>
                </form>
              ) : step === 'review' && isPaidEvent ? (
                <form className="auth-form registration-form" onSubmit={handleContinueToPayment} noValidate>
                  <h3 className="registration-form__heading">Booking Review</h3>
                  {error && <p className="auth-error" role="alert">{error}</p>}
                  <dl className="registration-confirmation__details">
                    <div><dt>Event Name</dt><dd>{event.title}</dd></div>
                    <div><dt>Event Date</dt><dd>{event.date}</dd></div>
                    <div><dt>Venue</dt><dd>{event.venue}, {event.location}</dd></div>
                    <div><dt>Ticket Quantity</dt><dd>{quantity}</dd></div>
                    <div><dt>Price per Ticket</dt><dd>{event.price}</dd></div>
                    <div><dt>Total Amount</dt><dd><strong>{totalPrice}</strong></dd></div>
                    <div><dt>Full Name</dt><dd>{fullName.trim()}</dd></div>
                    <div><dt>Email</dt><dd>{email.trim().toLowerCase()}</dd></div>
                    <div><dt>Mobile</dt><dd>{mobileNumber.trim()}</dd></div>
                  </dl>
                  <p className="registration-confirmation__note">
                    Check your booking details. Choose Back to edit, or continue to the payment step. Your booking is confirmed only after payment succeeds.
                  </p>
                  <div className="registration-confirmation__actions">
                    <button type="button" className="btn btn--outline" onClick={handleBackToDetails} disabled={busy}>
                      Back
                    </button>
                    <button type="submit" disabled={busy} className="btn btn--primary">
                      {busy ? 'Preparing Payment…' : 'Continue to Payment'}
                    </button>
                  </div>
                </form>
              ) : (
                <form className="auth-form registration-form" onSubmit={handleDetailsSubmit} noValidate>
                  <h3 className="registration-form__heading">
                    {isPaidEvent ? 'Attendee Details' : 'Register for this free event'}
                  </h3>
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
                      <label htmlFor="reg-mobile" className="auth-form__label">Phone Number *</label>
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
                    {busy
                      ? (isPaidEvent ? 'Preparing booking review…' : 'Confirming booking…')
                      : (isPaidEvent ? 'Review Booking' : `Book Now · ${totalPrice}`)}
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
