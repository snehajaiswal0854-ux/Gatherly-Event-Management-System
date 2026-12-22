import mongoose from 'mongoose';

export const PAYMENT_STATUSES = [
  'created',
  'pending',
  'authorized',
  'captured',
  'success',
  'failed',
  'demo_created',
  'demo_paid',
  'demo_failed',
  'refund_pending',
  'refund_initiated',
  'refund_processing',
  'refund_completed',
  'partially_refunded',
  'refunded',
];

const refundSchema = new mongoose.Schema({
  refundId: { type: String, trim: true, default: '' },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'INR', uppercase: true, trim: true },
  status: {
    type: String,
    enum: ['pending', 'processed', 'failed', 'initiated', 'processing', 'completed'],
    default: 'initiated',
  },
  reason: { type: String, default: '', maxlength: 300 },
  failureReason: { type: String, default: '', maxlength: 300 },
  expectedDate: Date,
  processedAt: Date,
}, { _id: false, timestamps: true });

const schema = new mongoose.Schema({
  razorpayOrderId: { type: String, required: true, unique: true, trim: true },
  razorpayPaymentId: { type: String, unique: true, sparse: true, trim: true },
  transactionId: { type: String, trim: true, index: true },
  checkoutSession: { type: mongoose.Schema.Types.ObjectId, ref: 'CheckoutSession', index: true },
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', index: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', index: true },
  email: { type: String, lowercase: true, trim: true, index: true },
  bookingRef: { type: String, trim: true },
  registrationId: { type: String, trim: true },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, default: 'INR', uppercase: true, trim: true },
  method: { type: String, trim: true, default: '' },
  mode: { type: String, trim: true, default: 'simulated' },
  status: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
  signatureVerified: { type: Boolean, default: false },
  verifiedAt: Date,
  failureCode: { type: String, default: '', maxlength: 100 },
  failureDescription: { type: String, default: '', maxlength: 300 },
  refunds: { type: [refundSchema], default: [] },
}, { timestamps: true });

export default mongoose.model('Payment', schema);
