import mongoose from 'mongoose';

/**
 * Builds a MongoDB filter matching an event by its custom string id or ObjectId _id.
 */
export function buildEventLookup(eventId) {
  const id = String(eventId || '').trim();
  const clauses = [{ id }];
  if (mongoose.isValidObjectId(id)) {
    clauses.push({ _id: id });
  }
  return { $or: clauses };
}

/**
 * Computes non-negative remaining seats for an event document.
 * Seats held by pending payments are counted as unavailable.
 */
export function computeAvailableSeats(event) {
  const total = Number(event?.totalCapacity ?? 0);
  const booked = Number(event?.bookedSeats ?? 0);
  const reserved = Number(event?.reservedSeats ?? 0);
  return Math.max(0, total - booked - reserved);
}
