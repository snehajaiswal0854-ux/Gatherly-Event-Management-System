import { Router } from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import { optionalAuth, requireAuth } from '../middleware/requireAuth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { buildEventLookup, computeAvailableSeats } from '../utils/eventLookup.js';
import { invalidateEventsCache } from '../utils/eventsCache.js';
import { generateBookingRef, generateRegistrationId } from '../utils/bookingIds.js';
import {
  EMAIL_REGEX,
  cancelBookingAndRestoreSeats,
  canRemoveFromMyBookings,
  getCancellationFailure,
  isValidMobileNumber,
  normalizeMobileNumber,
  serializeBookingRecord,
} from '../utils/bookingHelpers.js';
import { generateTicketPdf } from '../services/tickets/ticketPdf.js';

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
    const eventFilter = { published: true, ...lookup };
    const eventSnapshot = await Event.findOne(eventFilter).lean();
    if (!eventSnapshot) {
      return res.status(404).json({ error: 'Event not found.' });
    }
    if (Number(eventSnapshot.price) > 0) {
      return res.status(402).json({
        error: 'Complete the payment step to confirm this booking.',
        code: 'PAYMENT_REQUIRED',
      });
    }

    const event = await Event.findOneAndUpdate(
      {
        ...eventFilter,
        price: { $lte: 0 },
        $expr: {
          $lte: [
            { $add: ['$bookedSeats', { $ifNull: ['$reservedSeats', 0] }, quantity] },
            '$totalCapacity',
          ],
        },
      },
      { $inc: { bookedSeats: quantity } },
      { new: true }
    );

    if (!event) {
      const exists = await Event.exists(eventFilter);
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
        status: 'confirmed',
        bookingRef: generateBookingRef(),
        registrationId: generateRegistrationId(),
        idempotencyKey: key,
        paymentStatus: 'not_required',
        paymentMode: 'no_payment',
        unitAmount: 0,
        totalAmount: 0,
        currency: 'INR',
      });

      invalidateEventsCache();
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
      invalidateEventsCache();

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
    const booking = await Booking.findOne({ bookingRef, email }).populate('event').populate('payment').lean();
    if (!booking) {
      return res.status(404).json({ error: 'No registration found for that reference ID and email address.' });
    }
    return res.json({ booking: serializeBookingRecord(booking, true) });
  } catch (e) {
    return next(e);
  }
});

router.post('/ticket', lookupLimit, async (req, res, next) => {
  const bookingRef = typeof req.body?.bookingRef === 'string' ? req.body.bookingRef.trim().toUpperCase() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^GI-[A-F0-9]{6,20}$/.test(bookingRef) || !EMAIL_REGEX.test(email)) {
    return res.status(400).json({ error: 'Enter a valid booking reference ID and email address.' });
  }

  try {
    const booking = await Booking.findOne({ bookingRef, email }).populate('event').populate('payment').lean();
    if (!booking) {
      return res.status(404).json({ error: 'No booking found for that reference ID and email address.' });
    }
    if (booking.status !== 'confirmed') {
      return res.status(409).json({ error: 'A ticket is available only for a confirmed booking.' });
    }
    const pdf = await generateTicketPdf(serializeBookingRecord(booking, true));
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Gatherly-Ticket-${bookingRef}.pdf"`,
      'Content-Length': pdf.length,
      'Cache-Control': 'no-store',
    });
    return res.send(pdf);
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
  } catch (e) {
    return next(e);
  }
});

router.get('/mine', requireAuth, async (req, res, next) => {
  try {
    const archivedOnly = req.query.archived === 'true' || req.query.removed === 'true';
    const includeAll = req.query.all === 'true';
    const filter = {
      $or: [{ user: req.user._id }, { email: req.user.email }],
    };
    if (archivedOnly) {
      filter.hiddenFromMyBookings = true;
    } else if (!includeAll) {
      filter.hiddenFromMyBookings = { $ne: true };
    }
    const bookings = await Booking.find(filter).populate('event').populate('payment').sort({ createdAt: -1 }).lean();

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
    if (!cancelled.ok) {
      const failure = getCancellationFailure(cancelled);
      return res.status(failure.status).json({
        error: cancellationFailureMessage(failure, 'Booking'),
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
  } catch (e) {
    return next(e);
  }
});

router.patch('/:id/remove', requireAuth, async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: 'Booking was not found.' });
  }

  try {
    const booking = await Booking.findOne({
      _id: req.params.id,
      $or: [{ user: req.user._id }, { email: req.user.email }],
    }).populate('event').lean();
    if (!booking) {
      return res.status(404).json({ error: 'Booking was not found.' });
    }
    if (booking.hiddenFromMyBookings) {
      return res.status(409).json({
        error: 'This booking is already removed from My Bookings.',
        code: 'ALREADY_REMOVED',
      });
    }
    if (!canRemoveFromMyBookings(booking)) {
      return res.status(409).json({
        error: 'Only cancelled bookings, bookings whose cancellation period has expired, or past-event bookings can be removed from My Bookings.',
        code: 'BOOKING_NOT_REMOVABLE',
      });
    }

    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, $or: [{ user: req.user._id }, { email: req.user.email }] },
      { $set: { hiddenFromMyBookings: true, removedFromMyBookingsAt: new Date() } },
      { new: true }
    ).populate('event').populate('payment').lean();

    return res.json({
      message: 'Booking removed from My Bookings. The booking record, registration ID, payment details and cancellation history are preserved.',
      booking: serializeBookingRecord(updated, true),
    });
  } catch (e) {
    return next(e);
  }
});

const restoreBookingHandler = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: 'Booking was not found.' });
  }

  try {
    const booking = await Booking.findOne({
      _id: req.params.id,
      $or: [{ user: req.user._id }, { email: req.user.email }],
    }).populate('event').populate('payment').lean();
    if (!booking) {
      return res.status(404).json({ error: 'Booking was not found.' });
    }
    if (!booking.hiddenFromMyBookings) {
      return res.status(409).json({
        error: 'This booking is not archived in My Bookings.',
        code: 'NOT_ARCHIVED',
      });
    }

    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, $or: [{ user: req.user._id }, { email: req.user.email }] },
      { $set: { hiddenFromMyBookings: false, removedFromMyBookingsAt: null } },
      { new: true }
    ).populate('event').populate('payment').lean();

    return res.json({
      message: 'Booking restored to My Bookings. The booking record is preserved.',
      booking: serializeBookingRecord(updated, true),
    });
  } catch (e) {
    return next(e);
  }
};

router.patch('/:id/restore', requireAuth, restoreBookingHandler);
router.post('/:id/restore', requireAuth, restoreBookingHandler);
router.patch('/:id/unarchive', requireAuth, restoreBookingHandler);
router.post('/:id/unarchive', requireAuth, restoreBookingHandler);

function cancellationFailureMessage(failure, subject = 'Registration') {
  if (failure.code === 'CANCELLATION_WINDOW_EXPIRED') return failure.error;
  if (failure.code === 'ALREADY_CANCELLED') return 'This booking is already cancelled and cannot be cancelled again.';
  return `${subject} was not found or is already cancelled.`;
}

const archivedBookingsHandler = async (req, res, next) => {
  try {
    const bookings = await Booking.find({
      $or: [{ user: req.user._id }, { email: req.user.email }],
      hiddenFromMyBookings: true,
    }).populate('event').populate('payment').sort({ createdAt: -1 }).lean();

    res.json({
      bookings: bookings.map((booking) => serializeBookingRecord(booking, true)),
    });
  } catch (e) {
    next(e);
  }
};

router.get('/archived', requireAuth, archivedBookingsHandler);
router.get('/removed', requireAuth, archivedBookingsHandler);
router.get('/mine/archived', requireAuth, archivedBookingsHandler);
router.get('/mine/removed', requireAuth, archivedBookingsHandler);

const archiveEligibleHandler = async (req, res, next) => {
  try {
    const candidates = await Booking.find({
      $or: [{ user: req.user._id }, { email: req.user.email }],
      hiddenFromMyBookings: { $ne: true },
    }).populate('event').lean();

    const eligible = candidates.filter((booking) => canRemoveFromMyBookings(booking));
    let removedCount = 0;
    for (const booking of eligible) {
      const updated = await Booking.findOneAndUpdate(
        {
          _id: booking._id,
          $or: [{ user: req.user._id }, { email: req.user.email }],
          hiddenFromMyBookings: { $ne: true },
        },
        { $set: { hiddenFromMyBookings: true, removedFromMyBookingsAt: new Date() } },
        { new: true }
      );
      if (updated) removedCount += 1;
    }

    res.json({
      message: `Removed ${removedCount} eligible booking${removedCount === 1 ? '' : 's'} from My Bookings. Booking records are preserved.`,
      removedCount,
      archivedCount: removedCount,
      count: removedCount,
      removed: removedCount,
    });
  } catch (e) {
    next(e);
  }
};

router.post('/remove-all', requireAuth, archiveEligibleHandler);
router.patch('/remove-all', requireAuth, archiveEligibleHandler);
router.post('/remove-eligible', requireAuth, archiveEligibleHandler);
router.patch('/remove-eligible', requireAuth, archiveEligibleHandler);
router.post('/bulk-remove', requireAuth, archiveEligibleHandler);
router.post('/archive-eligible', requireAuth, archiveEligibleHandler);
router.patch('/archive-eligible', requireAuth, archiveEligibleHandler);

export default router;
