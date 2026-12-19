import { Router } from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import { requireAdmin, requireAuth } from '../middleware/requireAuth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { buildEventLookup } from '../utils/eventLookup.js';
import {
  cancelBookingAndRestoreSeats,
  serializeBookingRecord,
  serializeEventSummary,
} from '../utils/bookingHelpers.js';

const router = Router();
router.use(requireDatabase('Manager database is unavailable. Please try again shortly.'));
router.use(requireAuth);
router.use(requireAdmin);

router.get('/registrations', async (req, res, next) => {
  try {
    const eventFilterParam = typeof req.query?.eventId === 'string' ? req.query.eventId.trim() : '';
    const statusParam = typeof req.query?.status === 'string' ? req.query.status.trim() : '';

    const events = await Event.find({}).sort({ startDate: 1 }).lean();
    const bookingQuery = {};

    if (eventFilterParam && eventFilterParam !== 'all') {
      const matchedEvent = await Event.findOne(buildEventLookup(eventFilterParam)).lean();
      if (!matchedEvent) {
        return res.json({
          registrations: [],
          events: events.map(serializeEventSummary),
          summary: {
            totalRegistrations: 0,
            confirmedRegistrations: 0,
            cancelledRegistrations: 0,
            totalTicketsBooked: 0,
            totalAvailableSeats: events.reduce((sum, ev) => sum + Math.max(0, ev.totalCapacity - ev.bookedSeats), 0),
          },
        });
      }
      bookingQuery.event = matchedEvent._id;
    }

    if (statusParam === 'confirmed' || statusParam === 'cancelled') {
      bookingQuery.status = statusParam;
    }

    const registrations = await Booking.find(bookingQuery)
      .populate('event')
      .sort({ createdAt: -1 })
      .lean();

    const confirmed = registrations.filter((b) => b.status === 'confirmed');
    const serializedEvents = events.map(serializeEventSummary);

    return res.json({
      registrations: registrations.map((b) => serializeBookingRecord(b, true)),
      events: serializedEvents,
      summary: {
        totalRegistrations: registrations.length,
        confirmedRegistrations: confirmed.length,
        cancelledRegistrations: registrations.length - confirmed.length,
        totalTicketsBooked: confirmed.reduce((sum, b) => sum + (b.quantity || 0), 0),
        totalAvailableSeats: serializedEvents.reduce((sum, ev) => sum + ev.availableSeats, 0),
      },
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
    if (!cancelled) {
      return res.status(404).json({ error: 'Registration was not found or is already cancelled.' });
    }
    return res.json({
      booking: {
        id: cancelled.booking._id,
        bookingRef: cancelled.booking.bookingRef,
        status: cancelled.booking.status,
      },
      availableSeats: cancelled.availableSeats,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
