import mongoose from 'mongoose';

export const BOOKING_PAYMENT_STATUSES = [
  'pending',
  'paid',
  'success',
  'demo_paid',
  'demo_failed',
  'failed',
  'refund_pending',
  'refund_initiated',
  'refund_processing',
  'refund_completed',
  'refund_not_eligible',
  'partially_refunded',
  'refunded',
  'not_required',
  'legacy_unpaid',
];

export const REFUND_STATUSES = [
  'not_applicable',
  'refund_initiated',
  'refund_processing',
  'refund_completed',
  'refund_not_eligible',
];

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: false, index: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  mobileNumber: { type: String, required: true, trim: true, maxlength: 20 },
  quantity: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['confirmed', 'cancelled'], default: 'confirmed' },
  bookingRef: { type: String, required: true, unique: true },
  idempotencyKey: { type: String, required: true },
  registrationId: { type: String, unique: true, sparse: true, trim: true },
  unitAmount: { type: Number, min: 0 },
  totalAmount: { type: Number, min: 0 },
  currency: { type: String, default: 'INR', trim: true, uppercase: true },
  paymentStatus: { type: String, enum: BOOKING_PAYMENT_STATUSES },
  paymentMode: { type: String, trim: true, default: 'simulated' },
  paymentMethod: { type: String, trim: true, default: '' },
  transactionId: { type: String, trim: true, index: true },
  paidAt: Date,
  demoPayment: { type: Boolean, default: false },
  payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
  checkoutSession: { type: mongoose.Schema.Types.ObjectId, ref: 'CheckoutSession', unique: true, sparse: true },
  refundStatus: { type: String, enum: REFUND_STATUSES },
  refundAmount: { type: Number, min: 0 },
  cancellationDate: Date,
  refundExpectedDate: Date,
  refundCompletedDate: Date,
  refundPolicyDays: { type: Number, min: 0 },
  refundReason: { type: String, trim: true, default: '' },
  refundTransactionId: { type: String, trim: true, default: '' },
  refundInitiatedAt: Date,
  refundProcessingAt: Date,
  hiddenFromMyBookings: { type: Boolean, default: false, index: true },
  removedFromMyBookingsAt: Date,
}, { timestamps: true });

schema.index({ email: 1, idempotencyKey: 1 }, { unique: true });
schema.index({ paymentStatus: 1, createdAt: -1 });
schema.index({ refundStatus: 1, createdAt: -1 });

export default mongoose.model('Booking', schema);
