import crypto from 'node:crypto';
import Booking from '../../models/Booking.js';
import CheckoutSession from '../../models/CheckoutSession.js';
import Event from '../../models/Event.js';
import Payment from '../../models/Payment.js';
import { buildEventLookup, computeAvailableSeats } from '../../utils/eventLookup.js';
import { invalidateEventsCache } from '../../utils/eventsCache.js';
import { generateBookingRef, generateRegistrationId } from '../../utils/bookingIds.js';
import { httpError } from '../../utils/httpError.js';
import { getPaymentConfig } from './paymentConfig.js';

export const PAYMENT_METHODS = ['upi', 'card', 'netbanking'];
export const NET_BANKING_BANKS = ['sbi', 'hdfc', 'icici', 'axis', 'kotak', 'pnb', 'bob', 'canara'];

const toPlain = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : doc);
const makeRef = (prefix, bytes = 6) => `${prefix}-${crypto.randomBytes(bytes).toString('hex').toUpperCase()}`;

function luhnValid(number) {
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
}

function validateCardExpiry(expiry) {
  const match = /^(0[1-9]|1[0-2])\/(\d{2}|\d{4})$/.exec(expiry);
  if (!match) throw httpError(400, 'Enter the card expiry date as MM/YY.', 'INVALID_CARD_EXPIRY');
  let year = Number(match[2]);
  if (year < 100) year += 2000;
  const month = Number(match[1]);
  const expiryEnd = new Date(year, month, 1);
  if (expiryEnd <= new Date()) throw httpError(400, 'Enter a valid future card expiry date.', 'INVALID_CARD_EXPIRY');
}

/**
 * Validates payment inputs for the simulated processor.
 * Sensitive fields are returned only for this request and are never stored.
 */
export function validatePaymentDetails(paymentMethod, details = {}) {
  const method = String(paymentMethod || '').trim().toLowerCase();
  if (!PAYMENT_METHODS.includes(method)) {
    throw httpError(400, 'Select UPI, Credit/Debit Card or Net Banking.', 'INVALID_PAYMENT_METHOD');
  }

  if (method === 'upi') {
    const upiId = String(details?.upiId || '').trim();
    if (!/^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]{1,}$/.test(upiId)) {
      throw httpError(400, 'Enter a valid UPI ID, for example name@bank.', 'INVALID_UPI_ID');
    }
    return { method, upiId };
  }

  if (method === 'card') {
    const cardHolderName = String(details?.cardHolderName || '').trim();
    const cardNumber = String(details?.cardNumber || '').replace(/[\s-]/g, '');
    const expiry = String(details?.expiry || '').trim();
    const cvv = String(details?.cvv || '').trim();
    if (cardHolderName.length < 2 || cardHolderName.length > 80) {
      throw httpError(400, 'Enter the cardholder name.', 'INVALID_CARD_HOLDER');
    }
    if (!/^\d{13,19}$/.test(cardNumber) || !luhnValid(cardNumber)) {
      throw httpError(400, 'Enter a valid card number.', 'INVALID_CARD_NUMBER');
    }
    validateCardExpiry(expiry);
    if (!/^\d{3,4}$/.test(cvv)) throw httpError(400, 'Enter a valid CVV.', 'INVALID_CARD_CVV');
    return { method, cardHolderName, cardNumber, expiry, cvv };
  }

  const bankCode = String(details?.bankCode || '').trim().toLowerCase();
  if (!NET_BANKING_BANKS.includes(bankCode)) {
    throw httpError(400, 'Select a valid bank for Net Banking.', 'INVALID_BANK');
  }
  return { method, bankCode };
}

function simulatedFailureReason(validated) {
  if (validated.method === 'upi' && /^fail/i.test(validated.upiId)) {
    return 'Payment was declined by the UPI provider. Please try again.';
  }
  if (validated.method === 'card' && validated.cardNumber.endsWith('0002')) {
    return 'Payment was declined by the card issuer. Please try again.';
  }
  return '';
}

async function releaseReservedSeats(eventId, quantity) {
  if (!eventId || !quantity) return;
  await Event.updateOne(
    { _id: eventId, reservedSeats: { $gte: quantity } },
    { $inc: { reservedSeats: -quantity } }
  ).catch(() => {});
}

function buildCheckoutPayload(session, event) {
  const title = event?.title || 'Gatherly event';
  return {
    checkoutRef: session.checkoutRef,
    orderId: session.razorpayOrderId,
    amount: session.totalAmount,
    currency: session.currency || 'INR',
    name: 'Gatherly',
    description: `${title} · ${session.quantity} ticket${session.quantity === 1 ? '' : 's'}`,
    prefill: {
      name: session.fullName,
      email: session.email,
      contact: session.mobileNumber,
    },
    expiresAt: session.expiresAt,
    paymentMethods: PAYMENT_METHODS,
    banks: NET_BANKING_BANKS,
    simulated: true,
  };
}

async function findBookingForSession(session) {
  let booking = null;
  if (session?.booking) {
    booking = await Booking.findById(session.booking).populate('event').lean().catch(() => null);
  }
  if (!booking && session?._id) {
    booking = await Booking.findOne({ checkoutSession: session._id }).populate('event').lean().catch(() => null);
  }
  return booking;
}

async function bookingResult(booking, fallbackEvent = null) {
  if (!booking) return null;
  let event = fallbackEvent;
  if (!event) {
    if (booking.event && typeof booking.event === 'object' && 'title' in booking.event) event = booking.event;
    else if (booking.event) event = await Event.findById(booking.event).lean().catch(() => null);
  }
  return {
    booking: event ? { ...booking, event } : booking,
    availableSeats: event ? computeAvailableSeats(event) : undefined,
  };
}

function paidResult(session, booking) {
  return {
    success: true,
    status: 'success',
    transactionId: booking.transactionId || session?.transactionId || '',
    method: booking.paymentMethod || session?.paymentMethod || '',
  };
}

export async function expirePendingCheckout(session) {
  const current = toPlain(session);
  if (!current?._id) return false;
  const claimed = await CheckoutSession.findOneAndUpdate(
    { _id: current._id, status: 'pending', expiresAt: { $lte: new Date() } },
    { $set: { status: 'expired', failureReason: 'Checkout expired before payment.' } },
    { new: true }
  ).lean();
  if (!claimed) return false;
  await releaseReservedSeats(claimed.event, claimed.quantity);
  await Payment.updateOne(
    { checkoutSession: claimed._id, status: 'pending' },
    { $set: { status: 'failed', failureDescription: 'Checkout expired before payment.' } }
  ).catch(() => {});
  invalidateEventsCache();
  return true;
}

export async function expirePendingCheckouts({ limit = 50 } = {}) {
  const sessions = await CheckoutSession.find({
    status: 'pending',
    expiresAt: { $lte: new Date() },
  }).limit(limit).lean();
  let expired = 0;
  for (const session of sessions) {
    if (await expirePendingCheckout(session)) expired += 1;
  }
  return expired;
}

export function startCheckoutExpiryWorker(intervalMs = 60_000) {
  const timer = setInterval(() => {
    expirePendingCheckouts().catch((error) => {
      console.error('Checkout expiry job failed:', { name: error.name, code: error.code });
    });
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

async function existingCheckoutResult(existing) {
  const session = toPlain(existing);
  if (session.status === 'paid' || session.booking) {
    const booking = await findBookingForSession(session);
    if (!booking) throw httpError(409, 'Your payment is complete, but the booking is not ready yet. Please check My Bookings shortly.', 'BOOKING_NOT_READY');
    return { reused: true, paid: true, ...paidResult(session, booking), ...(await bookingResult(booking)) };
  }
  if (session.status === 'pending') {
    if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) {
      await expirePendingCheckout(session);
      throw httpError(409, 'This checkout expired. Start a new payment.', 'CHECKOUT_EXPIRED');
    }
    const event = await Event.findById(session.event).lean().catch(() => null);
    return {
      reused: true,
      paid: false,
      checkout: buildCheckoutPayload(session, event),
      availableSeats: event ? computeAvailableSeats(event) : undefined,
    };
  }
  if (session.status === 'processing') {
    const booking = await findBookingForSession(session);
    if (booking) return { reused: true, paid: true, ...paidResult(session, booking), ...(await bookingResult(booking)) };
    throw httpError(409, 'Your payment is already being processed. Please wait.', 'PAYMENT_PROCESSING');
  }
  throw httpError(409, 'This checkout is closed. Start a new payment.', 'CHECKOUT_CLOSED');
}

export async function createCheckout({ eventId, fullName, email, mobileNumber, quantity, idempotencyKey, user }) {
  const previous = await CheckoutSession.findOne({ email, idempotencyKey }).lean();
  if (previous) return existingCheckoutResult(previous);

  const lookup = buildEventLookup(eventId);
  const event = await Event.findOne({ published: true, ...lookup }).lean();
  if (!event) throw httpError(404, 'Event not found.', 'EVENT_NOT_FOUND');

  const unitAmount = Math.round(Number(event.price) * 100);
  if (!Number.isFinite(unitAmount) || unitAmount <= 0) {
    throw httpError(400, 'This is a free event. Use direct registration.', 'PAYMENT_NOT_REQUIRED');
  }
  const totalAmount = unitAmount * quantity;

  const activePending = await CheckoutSession.findOne({ email, event: event._id, status: 'pending' }).lean();
  if (activePending) {
    if (activePending.expiresAt && new Date(activePending.expiresAt).getTime() <= Date.now()) {
      await expirePendingCheckout(activePending);
    } else {
      throw httpError(409, 'You already have a payment in progress for this event. Finish it or wait for it to expire.', 'CHECKOUT_IN_PROGRESS');
    }
  }

  const { holdMs } = getPaymentConfig();
  const expiresAt = new Date(Date.now() + holdMs);
  const reservedEvent = await Event.findOneAndUpdate(
    {
      _id: event._id,
      published: true,
      $expr: {
        $lte: [
          { $add: ['$bookedSeats', { $ifNull: ['$reservedSeats', 0] }, quantity] },
          '$totalCapacity',
        ],
      },
    },
    { $inc: { reservedSeats: quantity } },
    { new: true }
  );
  if (!reservedEvent) throw httpError(409, 'There are not enough seats available.', 'INSUFFICIENT_SEATS');
  invalidateEventsCache();

  const orderId = makeRef('ORD', 6);
  let session;
  try {
    session = await CheckoutSession.create({
      checkoutRef: makeRef('CHK', 8),
      idempotencyKey,
      ...(user?._id ? { user: user._id } : {}),
      event: event._id,
      fullName,
      email,
      mobileNumber,
      quantity,
      unitAmount,
      totalAmount,
      currency: 'INR',
      status: 'pending',
      expiresAt,
      razorpayOrderId: orderId,
    });
  } catch (error) {
    await releaseReservedSeats(event._id, quantity);
    invalidateEventsCache();
    if (error.code === 11000) {
      const duplicate = await CheckoutSession.findOne({ email, idempotencyKey }).lean();
      if (duplicate) return existingCheckoutResult(duplicate);
      throw httpError(409, 'A payment is already in progress for this event. Please wait for it to finish or expire.', 'CHECKOUT_IN_PROGRESS');
    }
    throw error;
  }

  try {
    await Payment.create({
      razorpayOrderId: orderId,
      checkoutSession: session._id,
      event: event._id,
      email,
      amount: totalAmount,
      currency: 'INR',
      method: '',
      mode: 'simulated',
      status: 'pending',
    });
  } catch (error) {
    await CheckoutSession.updateOne(
      { _id: session._id, status: 'pending' },
      { $set: { status: 'failed', failureReason: 'Could not start payment.' } }
    ).catch(() => {});
    await releaseReservedSeats(event._id, quantity);
    invalidateEventsCache();
    throw error;
  }

  return {
    reused: false,
    paid: false,
    checkout: buildCheckoutPayload(toPlain(session), event),
    availableSeats: computeAvailableSeats(reservedEvent),
  };
}

async function failProcessingCheckout(claimed, transactionId, reason, method, { releaseSeats = true } = {}) {
  await CheckoutSession.updateOne(
    { _id: claimed._id, status: 'processing' },
    { $set: { status: 'failed', transactionId, razorpayPaymentId: transactionId, paymentMethod: method, failureReason: reason } }
  ).catch(() => {});
  if (releaseSeats) await releaseReservedSeats(claimed.event, claimed.quantity);
  await Payment.updateOne(
    { razorpayOrderId: claimed.razorpayOrderId },
    {
      $set: {
        status: 'failed',
        transactionId,
        razorpayPaymentId: transactionId,
        method,
        mode: 'simulated',
        failureDescription: reason,
        verifiedAt: new Date(),
      },
    }
  ).catch(() => {});
  invalidateEventsCache();
}

export async function confirmSimulatedPayment({ checkoutRef, email, paymentMethod, paymentDetails }) {
  const validated = validatePaymentDetails(paymentMethod, paymentDetails);
  const method = validated.method;

  const session = await CheckoutSession.findOne({ checkoutRef, email }).lean();
  if (!session) throw httpError(404, 'Checkout session was not found.', 'CHECKOUT_NOT_FOUND');

  if (session.status === 'paid' || session.booking) {
    const booking = await findBookingForSession(session);
    if (booking) return { ...paidResult(session, booking), ...(await bookingResult(booking)) };
    throw httpError(409, 'Your payment is complete, but the booking is not ready yet. Please check My Bookings shortly.', 'BOOKING_NOT_READY');
  }
  if (session.status === 'pending' && session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) {
    await expirePendingCheckout(session);
    throw httpError(409, 'This checkout expired. Start a new payment.', 'CHECKOUT_EXPIRED');
  }
  if (session.status === 'processing') {
    const booking = await findBookingForSession(session);
    if (booking) return { ...paidResult(session, booking), ...(await bookingResult(booking)) };
    throw httpError(409, 'Payment is already being processed. Please wait.', 'PAYMENT_PROCESSING');
  }
  if (session.status !== 'pending') {
    throw httpError(409, 'This checkout is no longer active. Start a new payment.', 'CHECKOUT_CLOSED');
  }

  const transactionId = makeRef('TXN', 8);
  const claimed = await CheckoutSession.findOneAndUpdate(
    { _id: session._id, status: 'pending' },
    { $set: { status: 'processing', processingAt: new Date(), transactionId, razorpayPaymentId: transactionId, paymentMethod: method } },
    { new: true }
  ).lean();
  if (!claimed) {
    const latest = await CheckoutSession.findById(session._id).lean();
    if (latest && (latest.status === 'paid' || latest.booking)) {
      const booking = await findBookingForSession(latest);
      if (booking) return { ...paidResult(latest, booking), ...(await bookingResult(booking)) };
    }
    throw httpError(409, 'Payment is already being processed. Please wait.', 'PAYMENT_PROCESSING');
  }

  const failureReason = simulatedFailureReason(validated);
  if (failureReason) {
    await failProcessingCheckout(claimed, transactionId, failureReason, method);
    const event = await Event.findById(claimed.event).lean().catch(() => null);
    return {
      success: false,
      status: 'failed',
      transactionId,
      method,
      failureReason,
      availableSeats: event ? computeAvailableSeats(event) : undefined,
    };
  }

  const quantity = claimed.quantity;
  const updatedEvent = await Event.findOneAndUpdate(
    {
      _id: claimed.event,
      reservedSeats: { $gte: quantity },
      $expr: { $lte: [{ $add: ['$bookedSeats', quantity] }, '$totalCapacity'] },
    },
    { $inc: { reservedSeats: -quantity, bookedSeats: quantity } },
    { new: true }
  );

  if (!updatedEvent) {
    const reason = 'Seats are no longer available.';
    await failProcessingCheckout(claimed, transactionId, reason, method);
    throw httpError(409, 'Seats are no longer available. No booking was created and no payment was taken.', 'INSUFFICIENT_SEATS');
  }

  const paidAt = new Date();
  let booking;
  try {
    booking = await Booking.create({
      ...(claimed.user ? { user: claimed.user } : {}),
      event: claimed.event,
      fullName: claimed.fullName,
      email: claimed.email,
      mobileNumber: claimed.mobileNumber,
      quantity,
      status: 'confirmed',
      bookingRef: generateBookingRef(),
      registrationId: generateRegistrationId(),
      idempotencyKey: claimed.idempotencyKey,
      checkoutSession: claimed._id,
      paymentStatus: 'success',
      paymentMode: 'simulated',
      paymentMethod: method,
      transactionId,
      paidAt,
      demoPayment: false,
      refundStatus: 'not_applicable',
      unitAmount: claimed.unitAmount,
      totalAmount: claimed.totalAmount,
      currency: claimed.currency || 'INR',
    });
  } catch (error) {
    const existing = await Booking.findOne({ checkoutSession: claimed._id }).populate('event').lean().catch(() => null);
    await Event.updateOne(
      { _id: claimed.event, bookedSeats: { $gte: quantity } },
      { $inc: { bookedSeats: -quantity } }
    ).catch(() => {});
    invalidateEventsCache();
    if (existing) {
      await finalizeSimulatedPayment(claimed, existing, transactionId, method, paidAt);
      return { ...paidResult(claimed, existing), ...(await bookingResult(existing, updatedEvent)) };
    }
    await failProcessingCheckout(claimed, transactionId, 'Booking could not be created.', method, { releaseSeats: false });
    throw error;
  }

  await finalizeSimulatedPayment(claimed, booking, transactionId, method, paidAt);
  invalidateEventsCache();
  const result = await bookingResult({ ...toPlain(booking), event: updatedEvent }, updatedEvent);
  return {
    success: true,
    status: 'success',
    transactionId,
    method,
    ...result,
  };
}

async function finalizeSimulatedPayment(claimed, booking, transactionId, paymentMethod, paidAt) {
  const now = paidAt || new Date();
  const paymentRecord = await Payment.findOneAndUpdate(
    { razorpayOrderId: claimed.razorpayOrderId },
    {
      $set: {
        razorpayPaymentId: transactionId,
        transactionId,
        checkoutSession: claimed._id,
        booking: booking._id,
        event: claimed.event,
        email: claimed.email,
        bookingRef: booking.bookingRef,
        registrationId: booking.registrationId,
        amount: claimed.totalAmount,
        currency: claimed.currency || 'INR',
        method: paymentMethod,
        mode: 'simulated',
        status: 'success',
        verifiedAt: now,
        failureCode: '',
        failureDescription: '',
      },
    },
    { upsert: true, new: true }
  );
  if (paymentRecord?._id) {
    await Booking.updateOne({ _id: booking._id }, { $set: { payment: paymentRecord._id } }).catch(() => {});
  }
  await CheckoutSession.updateOne(
    { _id: claimed._id },
    {
      $set: {
        status: 'paid',
        transactionId,
        razorpayPaymentId: transactionId,
        paymentMethod,
        booking: booking._id,
        processedAt: now,
        failureReason: '',
      },
    }
  );
}

export async function cancelCheckout({ checkoutRef, email }) {
  const session = await CheckoutSession.findOne({ checkoutRef, email }).lean();
  if (!session) throw httpError(404, 'Checkout session was not found.', 'CHECKOUT_NOT_FOUND');
  if (session.status === 'paid' || session.booking) {
    throw httpError(409, 'Payment is already complete. Use My Bookings to cancel the booking.', 'PAYMENT_ALREADY_COMPLETE');
  }
  if (session.status === 'processing') {
    throw httpError(409, 'Payment is in progress. Please wait.', 'PAYMENT_PROCESSING');
  }
  if (['expired', 'failed', 'cancelled'].includes(session.status)) {
    const event = await Event.findById(session.event).lean().catch(() => null);
    return { status: session.status, availableSeats: event ? computeAvailableSeats(event) : undefined, simulated: true };
  }

  const claimed = await CheckoutSession.findOneAndUpdate(
    { _id: session._id, status: 'pending' },
    { $set: { status: 'cancelled', failureReason: 'Payment cancelled by customer.' } },
    { new: true }
  ).lean();
  if (!claimed) {
    const latest = await CheckoutSession.findById(session._id).lean();
    if (latest && (latest.status === 'paid' || latest.booking)) {
      throw httpError(409, 'Payment is already complete. Use My Bookings to cancel the booking.', 'PAYMENT_ALREADY_COMPLETE');
    }
    const event = await Event.findById(latest?.event || session.event).lean().catch(() => null);
    return {
      status: latest?.status || 'cancelled',
      availableSeats: event ? computeAvailableSeats(event) : undefined,
      simulated: true,
    };
  }
  await releaseReservedSeats(claimed.event, claimed.quantity);
  await Payment.updateOne(
    { checkoutSession: claimed._id, status: 'pending' },
    { $set: { status: 'failed', failureDescription: 'Payment cancelled by customer.' } }
  ).catch(() => {});
  invalidateEventsCache();
  const event = await Event.findById(claimed.event).lean().catch(() => null);
  return {
    status: 'cancelled',
    availableSeats: event ? computeAvailableSeats(event) : undefined,
    simulated: true,
  };
}

export async function getCheckoutStatus({ checkoutRef, email }) {
  const session = await CheckoutSession.findOne({ checkoutRef, email }).lean();
  if (!session) throw httpError(404, 'Checkout session was not found.', 'CHECKOUT_NOT_FOUND');
  let booking = null;
  if (session.status === 'paid' || session.booking) booking = await findBookingForSession(session);
  return {
    status: session.status,
    transactionId: session.transactionId || '',
    failureReason: session.failureReason || '',
    expiresAt: session.expiresAt,
    booking: booking || null,
    simulated: true,
  };
}
