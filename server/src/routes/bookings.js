import { Router } from 'express';
import mongoose from 'mongoose';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import { optionalAuth, requireAuth } from '../middleware/requireAuth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { buildEventLookup, computeAvailableSeats } from '../utils/eventLookup.js';
import {
  EMAIL_REGEX,
  cancelBookingAndRestoreSeats,
  isValidMobileNumber,
  normalizeMobileNumber,
  serializeBookingRecord,
} from '../utils/bookingHelpers.js';

const router = Router();
router.use(requireDatabase('Booking database is unavailable. Please try again shortly.'));

const bookingCreateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many registration requests. Please wait and try again.' },
});

const lookupLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many lookup requests. Please wait and try again.' },
});

router.post('/', bookingCreateLimit, optionalAuth, async (req, res, next) => {
  const eventId = String(req.body?.eventId || '').trim();
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const mobileNumber = normalizeMobileNumber(req.body?.mobileNumber);
  const quantity = Number(req.body?.quantity);
  const key = String(req.get('Idempotency-Key') || '');

  if (!eventId || !/^[\w-]{16,100}$/.test(key)) {
    return res.status(400).json({ error: 'Invalid event or registration request.' });
  }
  if (fullName.length < 2 || fullName.length > 100) {
    return res.status(400).json({ error: 'Enter your full name (2–100 characters).' });
  }
  if (!EMAIL_REGEX.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (!isValidMobileNumber(mobileNumber)) {
    return res.status(400).json({ error: 'Enter a valid 10–15 digit mobile number.' });
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) {
    return res.status(400).json({ error: 'Choose between 1 and 20 tickets.' });
  }

  try {
    const previous = await Booking.findOne({ email, idempotencyKey: key }).populate('event').lean();
    if (previous) {
      return res.status(200).json({
        booking: serializeBookingRecord(previous, true),
        availableSeats: previous.event ? computeAvailableSeats(previous.event) : undefined,
      });
    }

    const lookup = buildEventLookup(eventId);
    const event = await Event.findOneAndUpdate(
      {
        published: true,
        ...lookup,
        $expr: { $lte: [{ $add: ['$bookedSeats', quantity] }, '$totalCapacity'] },
      },
      { $inc: { bookedSeats: quantity } },
      { new: true }
    );

    if (!event) {
      const exists = await Event.exists({ published: true, ...lookup });
      return res.status(exists ? 409 : 404).json({
        error: exists ? 'There are not enough seats available.' : 'Event not found.',
      });
    }

    try {
      const booking = await Booking.create({
        ...(req.user ? { user: req.user._id } : {}),
        event: event._id,
        fullName,
        email,
        mobileNumber,
        quantity,
        bookingRef: `GI-${crypto.randomBytes(7).toString('hex').toUpperCase()}`,
        idempotencyKey: key,
      });

      const bookingWithEvent = { ...(booking.toObject ? booking.toObject() : booking), event };
      return res.status(201).json({
        booking: serializeBookingRecord(bookingWithEvent, true),
        availableSeats: computeAvailableSeats(event),
      });
    } catch (createError) {
      await Event.updateOne(
        { _id: event._id, bookedSeats: { $gte: quantity } },
        { $inc: { bookedSeats: -quantity } }
      ).catch(() => {});

      if (createError.code === 11000) {
        const duplicateBooking = await Booking.findOne({ email, idempotencyKey: key }).populate('event').lean();
        if (duplicateBooking) {
          return res.status(200).json({
            booking: serializeBookingRecord(duplicateBooking, true),
            availableSeats: duplicateBooking.event ? computeAvailableSeats(duplicateBooking.event) : undefined,
          });
        }
        return res.status(409).json({ error: 'This registration request was already submitted.' });
      }
      throw createError;
    }
  } catch (e) {
    return next(e);
  }
});

router.post('/lookup', lookupLimit, async (req, res, next) => {
  const bookingRef = typeof req.body?.bookingRef === 'string' ? req.body.bookingRef.trim().toUpperCase() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^GI-[A-F0-9]{6,20}$/.test(bookingRef) || !EMAIL_REGEX.test(email)) {
    return res.status(400).json({ error: 'Enter a valid booking reference ID and email address.' });
  }

  try {
    const booking = await Booking.findOne({ bookingRef, email }).populate('event').lean();
    if (!booking) {
      return res.status(404).json({ error: 'No registration found for that reference ID and email address.' });
    }
    return res.json({ booking: serializeBookingRecord(booking, true) });
  } catch (e) {
    return next(e);
  }
});

router.post('/cancel', lookupLimit, async (req, res, next) => {
  const bookingRef = typeof req.body?.bookingRef === 'string' ? req.body.bookingRef.trim().toUpperCase() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^GI-[A-F0-9]{6,20}$/.test(bookingRef) || !EMAIL_REGEX.test(email)) {
    return res.status(400).json({ error: 'Enter a valid booking reference ID and email address.' });
  }

  try {
    const cancelled = await cancelBookingAndRestoreSeats({ bookingRef, email });
    if (!cancelled) {
      return res.status(404).json({ error: 'Registration was not found or is already cancelled.' });
    }
    return res.json({
      booking: serializeBookingRecord({ ...(cancelled.booking.toObject ? cancelled.booking.toObject() : cancelled.booking), event: cancelled.event }, true),
      availableSeats: cancelled.availableSeats,
    });
  } catch (e) {
    return next(e);
  }
});

router.get('/mine', requireAuth, async (req, res, next) => {
  try {
    const bookings = await Booking.find({
      $or: [{ user: req.user._id }, { email: req.user.email }],
    }).populate('event').sort({ createdAt: -1 }).lean();

    res.json({
      bookings: bookings.map((booking) => serializeBookingRecord(booking, true)),
    });
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: 'Booking was not found or is already cancelled.' });
  }

  try {
    const cancelled = await cancelBookingAndRestoreSeats({
      _id: req.params.id,
      $or: [{ user: req.user._id }, { email: req.user.email }],
    });
    if (!cancelled) {
      return res.status(404).json({ error: 'Booking was not found or is already cancelled.' });
    }
    return res.json({
      booking: {
        id: cancelled.booking._id,
        bookingRef: cancelled.booking.bookingRef,
        status: cancelled.booking.status,
      },
      availableSeats: cancelled.availableSeats,
    });
  } catch (e) {
    return next(e);
  }
});

export default router;
