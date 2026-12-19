import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import { computeAvailableSeats } from './eventLookup.js';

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
    totalCapacity: event.totalCapacity,
    bookedSeats: event.bookedSeats,
    seatsLeft: availableSeats,
    availableSeats,
  };
}

export function serializeBookingRecord(booking, includeRegistrantDetails = false) {
  return {
    id: booking._id,
    bookingRef: booking.bookingRef,
    quantity: booking.quantity,
    status: booking.status,
    createdAt: booking.createdAt,
    ...(includeRegistrantDetails ? {
      fullName: booking.fullName,
      email: booking.email,
      mobileNumber: booking.mobileNumber,
    } : {}),
    ...(booking.event && typeof booking.event === 'object' && 'title' in booking.event
      ? { event: serializeEventSummary(booking.event) }
      : {}),
  };
}

/**
 * Atomically marks a confirmed booking as cancelled and restores event seats.
 */
export async function cancelBookingAndRestoreSeats(filter) {
  const booking = await Booking.findOneAndUpdate(
    { ...filter, status: 'confirmed' },
    { $set: { status: 'cancelled' } },
    { new: true }
  );
  if (!booking) return null;

  try {
    const event = await Event.findOneAndUpdate(
      { _id: booking.event, bookedSeats: { $gte: booking.quantity } },
      { $inc: { bookedSeats: -booking.quantity } },
      { new: true }
    );
    if (!event) {
      throw new Error('Could not safely restore event capacity.');
    }
    return { booking, event, availableSeats: computeAvailableSeats(event) };
  } catch (error) {
    await Booking.updateOne(
      { _id: booking._id, status: 'cancelled' },
      { $set: { status: 'confirmed' } }
    ).catch(() => {});
    throw error;
  }
}
