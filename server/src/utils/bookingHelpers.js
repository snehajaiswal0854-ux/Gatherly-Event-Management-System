import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import { computeAvailableSeats } from './eventLookup.js';
import { legacyRegistrationId } from './bookingIds.js';
import { paymentStatusLabel, refundStatusLabel } from './paymentHelpers.js';
import { startDemoRefundForBooking } from '../services/payments/refundService.js';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const CANCELLATION_WINDOW_HOURS = 24;
export const CANCELLATION_WINDOW_MS = CANCELLATION_WINDOW_HOURS * 60 * 60 * 1000;

export function getCancellationDeadline(booking) {
  if (!booking?.createdAt) return null;
  const created = new Date(booking.createdAt);
  return Number.isNaN(created.getTime()) ? null : new Date(created.getTime() + CANCELLATION_WINDOW_MS);
}

export function canCancelWithinWindow(booking, now = new Date()) {
  const deadline = getCancellationDeadline(booking);
  return Boolean(deadline && now.getTime() <= deadline.getTime());
}

export function getCancellationFailure(result) {
  if (result?.reason === 'window_expired') {
    return {
      status: 403,
      code: 'CANCELLATION_WINDOW_EXPIRED',
      error: `Cancellation period has expired. A booking can be cancelled only within ${CANCELLATION_WINDOW_HOURS} hours after it was created.`,
      cancellationWindowHours: CANCELLATION_WINDOW_HOURS,
      cancellationDeadline: result.cancellationDeadline || null,
    };
  }
  if (result?.reason === 'already_cancelled') {
    return {
      status: 409,
      code: 'ALREADY_CANCELLED',
      error: 'This booking is already cancelled and cannot be cancelled again.',
    };
  }
  return {
    status: 404,
    code: 'NOT_FOUND',
    error: 'Registration was not found or is already cancelled.',
  };
}

export function normalizeMobileNumber(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[\s()-]+/g, '');
}

export function isValidMobileNumber(value) {
  const normalized = normalizeMobileNumber(value);
  return /^\+?[0-9]{10,15}$/.test(normalized);
}

export function serializeEventSummary(event) {
  if (!event) return null;
  const availableSeats = computeAvailableSeats(event);
  return {
    id: event.id || String(event._id),
    title: event.title,
    date: event.date,
    location: event.location,
    venue: event.venue,
    price: event.price,
    image: event.image,
    description: event.description,
    category: event.category,
    host: event.host,
    totalCapacity: event.totalCapacity,
    bookedSeats: event.bookedSeats,
    reservedSeats: Number(event.reservedSeats ?? 0),
    seatsLeft: availableSeats,
    availableSeats,
  };
}

function deriveRefundStatus(booking, paymentStatus) {
  if (typeof booking.refundStatus === 'string' && booking.refundStatus) return booking.refundStatus;
  if (booking.status !== 'cancelled') return 'not_applicable';
  if (paymentStatus === 'not_required') return 'not_applicable';
  if (paymentStatus === 'refunded' || paymentStatus === 'refund_completed') return 'refund_completed';
  if (paymentStatus === 'refund_pending' || paymentStatus === 'refund_initiated') return 'refund_initiated';
  if (paymentStatus === 'refund_processing' || paymentStatus === 'partially_refunded') return 'refund_processing';
  return 'refund_not_eligible';
}

export function serializeBookingRecord(booking, includeRegistrantDetails = false) {
  const event = booking.event && typeof booking.event === 'object' && 'title' in booking.event ? booking.event : null;
  const hasStoredPaymentStatus = typeof booking.paymentStatus === 'string' && booking.paymentStatus.length > 0;
  const paymentStatus = hasStoredPaymentStatus ? booking.paymentStatus : 'legacy_unpaid';
  const unitAmountPaise = typeof booking.unitAmount === 'number' && Number.isFinite(booking.unitAmount)
    ? booking.unitAmount
    : (event ? Math.round(Number(event.price) * 100) : null);
  const totalAmountPaise = typeof booking.totalAmount === 'number' && Number.isFinite(booking.totalAmount)
    ? booking.totalAmount
    : (unitAmountPaise !== null ? unitAmountPaise * Number(booking.quantity || 0) : null);
  const refundStatus = deriveRefundStatus(booking, paymentStatus);
  const refundAmountPaise = typeof booking.refundAmount === 'number' && Number.isFinite(booking.refundAmount)
    ? booking.refundAmount
    : (refundStatus === 'refund_initiated' || refundStatus === 'refund_processing' || refundStatus === 'refund_completed'
      ? (totalAmountPaise || 0)
      : 0);
  const cancellationDeadline = getCancellationDeadline(booking);
  const canCancel = booking.status === 'confirmed'
    && Boolean(cancellationDeadline)
    && Date.now() <= cancellationDeadline.getTime();

  return {
    id: booking._id,
    bookingRef: booking.bookingRef,
    registrationId: booking.registrationId || legacyRegistrationId(booking.bookingRef),
    quantity: booking.quantity,
    status: booking.status,
    paymentStatus,
    paymentStatusLabel: paymentStatusLabel(paymentStatus),
    paymentMode: booking.paymentMode || (hasStoredPaymentStatus ? (paymentStatus === 'not_required' ? 'free' : 'simulated') : 'legacy'),
    paymentMethod: booking.paymentMethod || '',
    transactionId: booking.transactionId || '',
    paidAt: booking.paidAt || null,
    simulated: true,
    isLegacyBooking: !hasStoredPaymentStatus,
    unitAmount: unitAmountPaise !== null ? unitAmountPaise / 100 : null,
    totalAmount: totalAmountPaise !== null ? totalAmountPaise / 100 : null,
    amountPaise: totalAmountPaise,
    currency: booking.currency || 'INR',
    refundStatus,
    refundStatusLabel: refundStatusLabel(refundStatus),
    refundAmount: refundAmountPaise / 100,
    refundAmountPaise,
    cancellationDate: booking.cancellationDate || null,
    refundExpectedDate: booking.refundExpectedDate || null,
    refundCompletedDate: booking.refundCompletedDate || null,
    refundPolicyDays: booking.refundPolicyDays ?? null,
    refundReason: booking.refundReason || '',
    cancellationWindowHours: CANCELLATION_WINDOW_HOURS,
    cancellationDeadline: cancellationDeadline ? cancellationDeadline.toISOString() : null,
    canCancel,
    cancellationWindowExpired: booking.status === 'confirmed' && Boolean(cancellationDeadline) && !canCancel,
    hiddenFromMyBookings: Boolean(booking.hiddenFromMyBookings),
    refund: {
      status: refundStatus,
      label: refundStatusLabel(refundStatus),
      amount: refundAmountPaise / 100,
      cancellationDate: booking.cancellationDate || null,
      expectedRefundDate: booking.refundExpectedDate || null,
      completedDate: booking.refundCompletedDate || null,
      policyDays: booking.refundPolicyDays ?? null,
      reason: booking.refundReason || '',
      simulated: true,
    },
    createdAt: booking.createdAt,
    ...(includeRegistrantDetails ? {
      fullName: booking.fullName,
      email: booking.email,
      mobileNumber: booking.mobileNumber,
    } : {}),
    ...(event ? { event: serializeEventSummary(event) } : {}),
  };
}

/**
 * Atomically marks a confirmed booking as cancelled, restores seats once,
 * and records a simulated demo refund (or refund eligibility status).
 */
export async function cancelBookingAndRestoreSeats(filter) {
  const existing = await Booking.findOne(filter).lean();
  if (!existing) return { ok: false, reason: 'not_found' };
  if (existing.status !== 'confirmed') return { ok: false, reason: 'already_cancelled' };

  const now = new Date();
  const deadline = getCancellationDeadline(existing);
  if (!deadline || now.getTime() > deadline.getTime()) {
    return {
      ok: false,
      reason: 'window_expired',
      cancellationDeadline: deadline ? deadline.toISOString() : null,
    };
  }

  const booking = await Booking.findOneAndUpdate(
    { ...filter, status: 'confirmed' },
    { $set: { status: 'cancelled' } },
    { new: true }
  );
  if (!booking) {
    const latest = await Booking.findOne(filter).lean();
    if (latest?.status === 'cancelled') return { ok: false, reason: 'already_cancelled' };
    if (latest && !canCancelWithinWindow(latest, now)) {
      return { ok: false, reason: 'window_expired', cancellationDeadline: deadline ? deadline.toISOString() : null };
    }
    return { ok: false, reason: 'not_found' };
  }

  let event;
  try {
    event = await Event.findOneAndUpdate(
      { _id: booking.event, bookedSeats: { $gte: booking.quantity } },
      { $inc: { bookedSeats: -booking.quantity } },
      { new: true }
    );
    if (!event) throw new Error('Could not safely restore event capacity.');
  } catch (error) {
    await Booking.updateOne(
      { _id: booking._id, status: 'cancelled' },
      { $set: { status: 'confirmed' } }
    ).catch(() => {});
    throw error;
  }

  let finalBooking = typeof booking.toObject === 'function' ? booking.toObject() : { ...booking };
  const refund = await startDemoRefundForBooking(finalBooking);
  finalBooking = {
    ...finalBooking,
    ...(refund?.paymentStatus ? { paymentStatus: refund.paymentStatus } : {}),
    refundStatus: refund?.status,
    refundAmount: refund?.amountPaise,
    refundReason: refund?.reason || '',
    cancellationDate: refund?.cancellationDate,
    refundExpectedDate: refund?.expectedRefundDate,
    refundPolicyDays: refund?.policyDays,
  };

  return { ok: true, booking: finalBooking, event, availableSeats: computeAvailableSeats(event), refund };
}
