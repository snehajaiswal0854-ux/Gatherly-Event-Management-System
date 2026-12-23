import crypto from 'node:crypto';
import Booking from '../../models/Booking.js';
import Payment from '../../models/Payment.js';
import { getPaymentConfig } from './paymentConfig.js';
import { refundStatusLabel, toRupees } from '../../utils/paymentHelpers.js';

export function addCalendarDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + Number(days || 0));
  return result;
}

const REFUNDABLE_PAYMENT_STATUSES = ['success', 'captured', 'demo_paid', 'paid', 'refund_initiated', 'refund_processing', 'refund_completed'];

export async function startDemoRefundForBooking(booking) {
  const plain = typeof booking.toObject === 'function' ? booking.toObject() : booking;
  const now = new Date();
  const policyDays = getPaymentConfig().refundPolicyDays;
  const paymentStatus = plain.paymentStatus;
  const isPaid = REFUNDABLE_PAYMENT_STATUSES.includes(paymentStatus) || plain.demoPayment === true;

  if (isPaid) {
    const amount = Number.isFinite(Number(plain.totalAmount))
      ? Number(plain.totalAmount)
      : Math.round(Number(plain.event?.price || 0) * Number(plain.quantity || 0) * 100);
    const expectedDate = addCalendarDays(now, policyDays);
    const reason = 'Booking cancelled within the 24-hour cancellation window. Simulated refund initiated.';

    let payment = null;
    if (plain.payment) payment = await Payment.findById(plain.payment).lean().catch(() => null);
    if (!payment) payment = await Payment.findOne({ booking: plain._id }).lean().catch(() => null);
    const paymentRefunds = payment && Array.isArray(payment.refunds) ? payment.refunds : [];
    const existingRefund = paymentRefunds.find((refund) => ['initiated', 'processing', 'completed'].includes(refund.status));
    const refundTransactionId = plain.refundTransactionId || existingRefund?.refundId || `REF-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

    await Booking.updateOne(
      { _id: plain._id },
      {
        $set: {
          paymentStatus: 'refund_initiated',
          refundStatus: 'refund_initiated',
          refundAmount: amount,
          refundReason: reason,
          refundTransactionId,
          refundInitiatedAt: now,
          cancellationDate: now,
          refundExpectedDate: expectedDate,
          refundPolicyDays: policyDays,
        },
        $unset: { refundCompletedDate: '', refundProcessingAt: '' },
      }
    ).catch(() => {});

    if (payment) {
      if (!existingRefund) {
        const refundEntry = {
          refundId: refundTransactionId,
          amount,
          currency: plain.currency || 'INR',
          status: 'initiated',
          reason: 'Booking cancelled',
          expectedDate,
          createdAt: now,
        };
        await Payment.updateOne(
          { _id: payment._id },
          { $push: { refunds: refundEntry }, $set: { status: 'refund_initiated' } }
        ).catch(() => {});
      } else {
        await Payment.updateOne({ _id: payment._id }, { $set: { status: 'refund_initiated' } }).catch(() => {});
      }
    }

    return {
      simulated: true,
      status: 'refund_initiated',
      statusLabel: refundStatusLabel('refund_initiated'),
      paymentStatus: 'refund_initiated',
      amount: toRupees(amount),
      amountPaise: amount,
      reason,
      transactionId: refundTransactionId,
      initiatedAt: now,
      cancellationDate: now,
      expectedRefundDate: expectedDate,
      policyDays,
    };
  }

  if (paymentStatus === 'not_required' || Number(plain.totalAmount) === 0) {
    const reason = 'Payment was not completed for this booking, so a refund is not applicable.';
    await Booking.updateOne(
      { _id: plain._id },
      {
        $set: {
          refundStatus: 'not_applicable',
          refundAmount: 0,
          refundReason: reason,
          cancellationDate: now,
          refundPolicyDays: policyDays,
        },
      }
    ).catch(() => {});
    return {
      simulated: true,
      status: 'not_applicable',
      statusLabel: refundStatusLabel('not_applicable'),
      amount: 0,
      amountPaise: 0,
      reason,
      cancellationDate: now,
      policyDays,
    };
  }

  const reason = ['failed', 'demo_failed'].includes(paymentStatus)
    ? 'The payment did not complete, so no refundable payment exists for this booking.'
    : (paymentStatus === undefined
      ? 'This booking was created before the simulated payment system, so no refundable payment is recorded.'
      : 'This booking payment status is not eligible for a simulated refund.');
  await Booking.updateOne(
    { _id: plain._id },
    {
      $set: {
        refundStatus: 'refund_not_eligible',
        refundAmount: 0,
        refundReason: reason,
        cancellationDate: now,
        refundPolicyDays: policyDays,
      },
    }
  ).catch(() => {});
  return {
    simulated: true,
    status: 'refund_not_eligible',
    statusLabel: refundStatusLabel('refund_not_eligible'),
    amount: 0,
    amountPaise: 0,
    reason,
    cancellationDate: now,
    policyDays,
  };
}

export async function advanceDemoRefund(bookingId) {
  const booking = await Booking.findById(bookingId).populate('event').lean();
  if (!booking) return { ok: false, reason: 'not_found', error: 'Booking was not found.' };
  if (booking.status !== 'cancelled') {
    return { ok: false, reason: 'not_cancelled', error: 'Only cancelled bookings can have refund status updated.' };
  }
  const current = booking.refundStatus;
  if (current === 'refund_completed') {
    return { ok: false, reason: 'already_completed', error: 'This refund is already marked completed.' };
  }
  if (!['refund_initiated', 'refund_processing'].includes(current)) {
    return { ok: false, reason: 'not_eligible', error: 'This booking has no refund in progress.' };
  }

  const next = current === 'refund_initiated' ? 'refund_processing' : 'refund_completed';
  const now = new Date();
  const update = { refundStatus: next, paymentStatus: next };
  if (next === 'refund_processing') update.refundProcessingAt = now;
  if (next === 'refund_completed') update.refundCompletedDate = now;
  if (!booking.refundInitiatedAt) update.refundInitiatedAt = booking.cancellationDate || now;

  const claimed = await Booking.findOneAndUpdate(
    { _id: booking._id, status: 'cancelled', refundStatus: current },
    { $set: update },
    { new: true }
  ).populate('event').lean();

  if (!claimed) {
    const latest = await Booking.findById(booking._id).populate('event').lean();
    if (latest?.refundStatus === 'refund_completed') {
      return { ok: false, reason: 'already_completed', error: 'This refund is already marked completed.' };
    }
    return { ok: false, reason: 'conflict', error: 'Refund status changed. Please refresh and try again.' };
  }

  let payment = null;
  if (booking.payment) payment = await Payment.findById(booking.payment).lean().catch(() => null);
  if (!payment) payment = await Payment.findOne({ booking: booking._id }).lean().catch(() => null);
  if (payment) {
    const refunds = (payment.refunds || []).map((refund) => ({ ...refund }));
    const entry = refunds.find((refund) => ['initiated', 'processing'].includes(refund.status));
    if (entry) {
      entry.status = next === 'refund_processing' ? 'processing' : 'completed';
      if (next === 'refund_completed') entry.processedAt = now;
    }
    await Payment.updateOne({ _id: payment._id }, { $set: { status: next, refunds } }).catch(() => {});
  }

  return {
    ok: true,
    booking: claimed,
    refundStatus: next,
    refundStatusLabel: refundStatusLabel(next),
    refundCompletedDate: next === 'refund_completed' ? now : null,
  };
}
