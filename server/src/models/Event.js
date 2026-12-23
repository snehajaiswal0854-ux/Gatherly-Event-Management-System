import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  id: { type: String, unique: true, sparse: true, index: true }, title: { type: String, required: true }, category: { type: String, required: true },
  date: { type: String, required: true }, startDate: Date, location: { type: String, required: true }, venue: { type: String, required: true },
  price: { type: Number, min: 0, required: true }, image: String, description: String, host: String, popularityScore: { type: Number, default: 0 },
  totalCapacity: { type: Number, min: 0, required: true }, bookedSeats: { type: Number, min: 0, default: 0 }, reservedSeats: { type: Number, min: 0, default: 0 }, seatCapacityIncreased50: { type: Boolean, default: false }, published: { type: Boolean, default: false }, deletedAt: Date,
}, { timestamps: true });
schema.index({ published: 1, startDate: 1 });
export default mongoose.model('Event', schema);
