import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import Payment from '../models/Payment.js';
import { requireAdmin, requireAuth } from '../middleware/requireAuth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { buildEventLookup, computeAvailableSeats } from '../utils/eventLookup.js';
import { invalidateEventsCache } from '../utils/eventsCache.js';
import { formatPaymentRecord } from '../utils/paymentHelpers.js';
import { httpError } from '../utils/httpError.js';
import {
  cancelBookingAndRestoreSeats,
  getCancellationFailure,
  serializeBookingRecord,
  serializeEventSummary,
} from '../utils/bookingHelpers.js';
import { advanceDemoRefund } from '../services/payments/refundService.js';

const router = Router();
router.use(requireDatabase('Manager database is unavailable. Please try again shortly.'));
router.use(requireAuth);
router.use(requireAdmin);

const BOOKING_PAYMENT_FILTERS = [
  'success',
  'demo_paid',
  'not_required',
  'legacy_unpaid',
  'refund_initiated',
  'refund_processing',
  'refund_completed',
  'refund_not_eligible',
  'demo_failed',
  'failed',
  'pending',
  'paid',
  'refund_pending',
  'partially_refunded',
  'refunded',
];

const DEFAULT_EVENT_IMAGE = '/images/india-college-fest.jpg';
const MAX_PRICE = 1_000_000;
const MAX_CAPACITY = 100_000;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function serializeAdminEvent(event) {
  const availableSeats = computeAvailableSeats(event);
  return {
    ...serializeEventSummary(event),
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    isPublished: Boolean(event.published) && !event.deletedAt,
    isArchived: Boolean(event.deletedAt),
    deletedAt: event.deletedAt || null,
  };
}

function parseBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function parseEventPayload(body = {}, existing = null) {
  const pick = (key, fallback = '') => (
    body[key] !== undefined ? body[key] : (existing?.[key] ?? fallback)
  );
  const title = String(pick('title')).trim();
  const category = String(pick('category')).trim();
  const date = String(pick('date')).trim();
  const location = String(pick('location')).trim();
  const venue = String(pick('venue')).trim();
  const description = String(pick('description')).trim();
  const host = String(pick('host', 'Gatherly India')).trim() || 'Gatherly India';
  const image = String(pick('image', DEFAULT_EVENT_IMAGE)).trim() || DEFAULT_EVENT_IMAGE;
  const price = Number(pick('price', 0));
  const totalCapacity = Number(pick('totalCapacity', 0));
  const popularityScore = Number(pick('popularityScore', 0));

  if (title.length < 2 || title.length > 140) throw httpError(400, 'Event title must be 2–140 characters.', 'VALIDATION_ERROR');
  if (category.length < 2 || category.length > 60) throw httpError(400, 'Event category must be 2–60 characters.', 'VALIDATION_ERROR');
  if (date.length < 2 || date.length > 120) throw httpError(400, 'Event date and time must be 2–120 characters.', 'VALIDATION_ERROR');
  if (location.length < 2 || location.length > 100) throw httpError(400, 'Event city must be 2–100 characters.', 'VALIDATION_ERROR');
  if (venue.length < 2 || venue.length > 140) throw httpError(400, 'Event venue must be 2–140 characters.', 'VALIDATION_ERROR');
  if (description.length > 5000) throw httpError(400, 'Description must be 5000 characters or fewer.', 'VALIDATION_ERROR');
  if (host.length > 100) throw httpError(400, 'Host name must be 100 characters or fewer.', 'VALIDATION_ERROR');
  if (image.length > 500) throw httpError(400, 'Image path is too long.', 'VALIDATION_ERROR');
  if (!Number.isFinite(price) || price < 0 || price > MAX_PRICE) {
    throw httpError(400, `Ticket price must be between 0 and ${MAX_PRICE}.`, 'VALIDATION_ERROR');
  }
  if (!Number.isSafeInteger(totalCapacity) || totalCapacity < 1 || totalCapacity > MAX_CAPACITY) {
    throw httpError(400, `Total capacity must be a whole number from 1 to ${MAX_CAPACITY}.`, 'VALIDATION_ERROR');
  }
  if (!Number.isFinite(popularityScore) || popularityScore < 0 || popularityScore > 100) {
    throw httpError(400, 'Popularity score must be between 0 and 100.', 'VALIDATION_ERROR');
  }

  const rawStart = body.startDate !== undefined ? body.startDate : existing?.startDate;
  let startDate = rawStart ? new Date(rawStart) : new Date(date);
  if (Number.isNaN(startDate.getTime())) {
    startDate = existing?.startDate ? new Date(existing.startDate) : new Date();
  }

  const published = parseBoolean(body.published, existing ? existing.published !== false : true);

  return {
    title,
    category,
    date,
    startDate,
    location,
    venue,
    price: Math.round(price * 100) / 100,
    image,
    description,
    host,
    popularityScore,
    totalCapacity,
    published,
  };
}

router.get('/events', async (_req, res, next) => {
  try {
    const events = await Event.find({}).sort({ startDate: 1 }).lean();
    return res.json({ events: events.map(serializeAdminEvent) });
  } catch (error) {
    return next(error);
  }
});

router.post('/events', async (req, res, next) => {
  try {
    const data = parseEventPayload(req.body || {});
    let id = '';
    do {
      id = `evt-${crypto.randomBytes(4).toString('hex')}`;
    } while (await Event.exists({ id }));

    const created = await Event.create({
      ...data,
      id,
      bookedSeats: 0,
      reservedSeats: 0,
    });
    invalidateEventsCache();
    return res.status(201).json({
      message: 'Event created.',
      event: serializeAdminEvent(created.toObject ? created.toObject() : created),
    });
  } catch (error) {
    if (error.code === 11000) return next(httpError(409, 'An event with this identifier already exists. Please try again.', 'DUPLICATE_EVENT'));
    return next(error);
  }
});

router.put('/events/:id', async (req, res, next) => {
  try {
    const lookup = buildEventLookup(String(req.params.id || '').trim());
    const existing = await Event.findOne(lookup).lean();
    if (!existing) return res.status(404).json({ error: 'Event was not found.' });
    if (existing.deletedAt) {
      return res.status(409).json({ error: 'Deleted events cannot be edited. Create a new event instead.' });
    }

    const data = parseEventPayload(req.body || {}, existing);
    if (data.totalCapacity < (existing.bookedSeats || 0)) {
      return res.status(409).json({
        error: `Capacity cannot be less than the ${existing.bookedSeats} seats already booked.`,
      });
    }

    const updated = await Event.findOneAndUpdate(
      { _id: existing._id },
      { $set: { ...data, reservedSeats: existing.reservedSeats || 0 } },
      { new: true, runValidators: true }
    ).lean();
    invalidateEventsCache();
    return res.json({ message: 'Event updated.', event: serializeAdminEvent(updated) });
  } catch (error) {
    return next(error);
  }
});

router.delete('/events/:id', async (req, res, next) => {
  try {
    const lookup = buildEventLookup(String(req.params.id || '').trim());
    const existing = await Event.findOne(lookup).lean();
    if (!existing) return res.status(404).json({ error: 'Event was not found.' });
    if (existing.deletedAt) {
      return res.json({ message: 'Event is already archived.', event: serializeAdminEvent(existing) });
    }
    const archived = await Event.findOneAndUpdate(
      { _id: existing._id },
      { $set: { published: false, deletedAt: new Date() } },
      { new: true }
    ).lean();
    invalidateEventsCache();
    return res.json({
      message: 'Event deleted. Existing bookings and references are preserved.',
      event: serializeAdminEvent(archived),
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/registrations', async (req, res, next) => {
  try {
    const eventFilterParam = typeof req.query?.eventId === 'string' ? req.query.eventId.trim() : '';
    const statusParam = typeof req.query?.status === 'string' ? req.query.status.trim() : '';
    const paymentStatusParam = typeof req.query?.paymentStatus === 'string' ? req.query.paymentStatus.trim() : '';
    const searchParam = typeof req.query?.search === 'string' ? req.query.search.trim().slice(0, 100) : '';

    const events = await Event.find({}).sort({ startDate: 1 }).lean();
    const bookingQuery = {};

    if (eventFilterParam && eventFilterParam !== 'all') {
      const matchedEvent = await Event.findOne(buildEventLookup(eventFilterParam)).lean();
      if (!matchedEvent) {
        return res.json({
          registrations: [],
          events: events.map(serializeAdminEvent),
          summary: {
            totalRegistrations: 0,
            confirmedRegistrations: 0,
            cancelledRegistrations: 0,
            cancelledWithRefundInProgress: 0,
            totalTicketsBooked: 0,
            totalAvailableSeats: events.reduce((sum, ev) => sum + computeAvailableSeats(ev), 0),
          },
        });
      }
      bookingQuery.event = matchedEvent._id;
    }

    if (statusParam === 'confirmed' || statusParam === 'cancelled') {
      bookingQuery.status = statusParam;
    }
    if (BOOKING_PAYMENT_FILTERS.includes(paymentStatusParam)) {
      bookingQuery.paymentStatus = paymentStatusParam === 'legacy_unpaid'
        ? { $exists: false }
        : paymentStatusParam;
    }
    if (searchParam) {
      const rx = new RegExp(escapeRegex(searchParam), 'i');
      bookingQuery.$or = [
        { fullName: rx },
        { email: rx },
        { mobileNumber: rx },
        { bookingRef: rx },
        { registrationId: rx },
      ];
    }

    const registrations = await Booking.find(bookingQuery)
      .populate('event')
      .populate('payment')
      .sort({ createdAt: -1 })
      .lean();

    const confirmed = registrations.filter((b) => b.status === 'confirmed');
    const serializedEvents = events.map(serializeAdminEvent);

    return res.json({
      registrations: registrations.map((b) => serializeBookingRecord(b, true)),
      events: serializedEvents,
      summary: {
        totalRegistrations: registrations.length,
        confirmedRegistrations: confirmed.length,
        cancelledRegistrations: registrations.length - confirmed.length,
        cancelledWithRefundInProgress: registrations.filter((b) => ['refund_initiated', 'refund_processing'].includes(b.refundStatus)).length,
        totalTicketsBooked: confirmed.reduce((sum, b) => sum + (b.quantity || 0), 0),
        totalAvailableSeats: serializedEvents.reduce((sum, ev) => sum + ev.availableSeats, 0),
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/payments', async (req, res, next) => {
  try {
    const statusParam = typeof req.query?.status === 'string' ? req.query.status.trim() : '';
    const eventFilterParam = typeof req.query?.eventId === 'string' ? req.query.eventId.trim() : '';
    const paymentQuery = {};

    if (statusParam && statusParam !== 'all') {
      paymentQuery.status = statusParam;
    }
    if (eventFilterParam && eventFilterParam !== 'all') {
      const matchedEvent = await Event.findOne(buildEventLookup(eventFilterParam)).lean();
      if (!matchedEvent) return res.json({ payments: [] });
      paymentQuery.event = matchedEvent._id;
    }

    const payments = await Payment.find(paymentQuery)
      .populate('event')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    return res.json({ payments: payments.map(formatPaymentRecord) });
  } catch (error) {
    return next(error);
  }
});

router.post('/registrations/:id/refund/advance', async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: 'Booking was not found.' });
  }
  try {
    const result = await advanceDemoRefund(req.params.id);
    if (!result.ok) {
      const status = result.reason === 'not_found' ? 404 : 409;
      return res.status(status).json({ error: result.error, reason: result.reason });
    }
    return res.json({
      message: `Refund status updated: ${result.refundStatusLabel}.`,
      booking: serializeBookingRecord(result.booking, true),
      refundStatus: result.refundStatus,
      refundStatusLabel: result.refundStatusLabel,
      refundCompletedDate: result.refundCompletedDate,
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/registrations/:id/cancel', async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: 'Registration was not found or is already cancelled.' });
  }

  try {
    const cancelled = await cancelBookingAndRestoreSeats({ _id: req.params.id });
    if (!cancelled.ok) {
      const failure = getCancellationFailure(cancelled);
      return res.status(failure.status).json({
        error: failure.error,
        code: failure.code,
        ...(failure.cancellationWindowHours ? { cancellationWindowHours: failure.cancellationWindowHours } : {}),
        ...(failure.cancellationDeadline ? { cancellationDeadline: failure.cancellationDeadline } : {}),
      });
    }
    invalidateEventsCache();
    return res.json({
      booking: serializeBookingRecord({ ...cancelled.booking, event: cancelled.event }, true),
      availableSeats: cancelled.availableSeats,
      refund: cancelled.refund,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
