import mongoose from 'mongoose';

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
}, { timestamps: true });

schema.index({ email: 1, idempotencyKey: 1 }, { unique: true });

export default mongoose.model('Booking', schema);
