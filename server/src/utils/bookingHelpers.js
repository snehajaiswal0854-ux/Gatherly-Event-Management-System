import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import { computeAvailableSeats } from './eventLookup.js';
import { legacyRegistrationId } from './bookingIds.js';
import { paymentStatusLabel, refundStatusLabel } from './paymentHelpers.js';
import { startDemoRefundForBooking } from '../services/payments/refundService.js';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    refund: {
      status: refundStatus,
      label: refundStatusLabel(refundStatus),
      amount: refundAmountPaise / 100,
      cancellationDate: booking.cancellationDate || null,
      expectedRefundDate: booking.refundExpectedDate || null,
      completedDate: booking.refundCompletedDate || null,
      policyDays: booking.refundPolicyDays ?? null,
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
  const booking = await Booking.findOneAndUpdate(
    { ...filter, status: 'confirmed' },
    { $set: { status: 'cancelled' } },
    { new: true }
  );
  if (!booking) return null;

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
    cancellationDate: refund?.cancellationDate,
    refundExpectedDate: refund?.expectedRefundDate,
    refundPolicyDays: refund?.policyDays,
  };

  return { booking: finalBooking, event, availableSeats: computeAvailableSeats(event), refund };
}
