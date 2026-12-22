import mongoose from 'mongoose';

export const CHECKOUT_STATUSES = [
  'pending',
  'processing',
  'paid',
  'failed',
  'expired',
  'cancelled',
  'refund_required',
];

const schema = new mongoose.Schema({
  checkoutRef: { type: String, required: true, unique: true, trim: true },
  idempotencyKey: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  mobileNumber: { type: String, required: true, trim: true, maxlength: 20 },
  quantity: { type: Number, required: true, min: 1 },
  unitAmount: { type: Number, required: true, min: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, default: 'INR', uppercase: true, trim: true },
  status: { type: String, enum: CHECKOUT_STATUSES, default: 'pending' },
  expiresAt: { type: Date, required: true },
  razorpayOrderId: { type: String, trim: true },
  razorpayPaymentId: { type: String, trim: true },
  transactionId: { type: String, trim: true },
  paymentMethod: { type: String, trim: true, default: '' },
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
  failureReason: { type: String, default: '' },
  latePayment: { type: Boolean, default: false },
  processingAt: Date,
  processedAt: Date,
}, { timestamps: true });

schema.index({ email: 1, idempotencyKey: 1 }, { unique: true });
schema.index({ razorpayOrderId: 1 }, { unique: true, sparse: true });
schema.index({ email: 1, event: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
schema.index({ status: 1, expiresAt: 1 });

export default mongoose.model('CheckoutSession', schema);
