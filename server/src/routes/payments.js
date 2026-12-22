import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { optionalAuth } from '../middleware/requireAuth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { httpError } from '../utils/httpError.js';
import {
  EMAIL_REGEX,
  isValidMobileNumber,
  normalizeMobileNumber,
  serializeBookingRecord,
} from '../utils/bookingHelpers.js';
import {
  cancelCheckout,
  confirmSimulatedPayment,
  createCheckout,
  getCheckoutStatus,
} from '../services/payments/checkoutService.js';

const CHECKOUT_REF_REGEX = /^CHK-[A-F0-9]{12,32}$/;

const router = Router();
router.use(requireDatabase('Payment database is unavailable. Please try again shortly.'));

const paymentCreateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many payment requests. Please wait and try again.' },
});

const paymentStatusLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many payment status checks. Please wait and try again.' },
});

function parseCheckoutBody(body, idempotencyKey) {
  const eventId = String(body?.eventId || '').trim();
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const mobileNumber = normalizeMobileNumber(body?.mobileNumber);
  const quantity = Number(body?.quantity);

  if (!eventId || !/^[\w-]{16,100}$/.test(idempotencyKey)) {
    throw httpError(400, 'Invalid event or payment request.', 'VALIDATION_ERROR');
  }
  if (fullName.length < 2 || fullName.length > 100) {
    throw httpError(400, 'Enter your full name (2–100 characters).', 'VALIDATION_ERROR');
  }
  if (!EMAIL_REGEX.test(email) || email.length > 254) {
    throw httpError(400, 'Enter a valid email address.', 'VALIDATION_ERROR');
  }
  if (!isValidMobileNumber(mobileNumber)) {
    throw httpError(400, 'Enter a valid 10–15 digit mobile number.', 'VALIDATION_ERROR');
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) {
    throw httpError(400, 'Choose between 1 and 20 tickets.', 'VALIDATION_ERROR');
  }
  return { eventId, fullName, email, mobileNumber, quantity, idempotencyKey };
}

router.post('/checkout', paymentCreateLimit, optionalAuth, async (req, res, next) => {
  try {
    const input = parseCheckoutBody(req.body, String(req.get('Idempotency-Key') || ''));
    const result = await createCheckout({ ...input, user: req.user || null });
    if (result.paid && result.booking) {
      return res.status(200).json({
        reused: true,
        paid: true,
        simulated: true,
        transactionId: result.transactionId,
        booking: serializeBookingRecord(result.booking, true),
        availableSeats: result.availableSeats,
      });
    }
    return res.status(result.reused ? 200 : 201).json({
      reused: Boolean(result.reused),
      simulated: true,
      checkout: result.checkout,
      availableSeats: result.availableSeats,
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/confirm', paymentCreateLimit, async (req, res, next) => {
  try {
    const checkoutRef = String(req.body?.checkoutRef || '').trim().toUpperCase();
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const paymentMethod = String(req.body?.paymentMethod || '').trim().toLowerCase();
    const paymentDetails = req.body?.paymentDetails && typeof req.body.paymentDetails === 'object'
      ? req.body.paymentDetails
      : {};

    if (!CHECKOUT_REF_REGEX.test(checkoutRef) || !EMAIL_REGEX.test(email)) {
      throw httpError(400, 'Enter a valid checkout reference and email address.', 'VALIDATION_ERROR');
    }

    const result = await confirmSimulatedPayment({ checkoutRef, email, paymentMethod, paymentDetails });
    if (!result.success) {
      return res.json({
        success: false,
        status: 'failed',
        simulated: true,
        transactionId: result.transactionId,
        paymentMethod: result.method,
        failureReason: result.failureReason,
        availableSeats: result.availableSeats,
      });
    }

    return res.json({
      success: true,
      status: 'success',
      simulated: true,
      transactionId: result.transactionId,
      paymentMethod: result.method,
      message: 'Payment successful. Your booking is confirmed.',
      booking: serializeBookingRecord(result.booking, true),
      availableSeats: result.availableSeats,
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/status/:checkoutRef', paymentStatusLimit, async (req, res, next) => {
  try {
    const checkoutRef = String(req.params?.checkoutRef || '').trim().toUpperCase();
    const email = typeof req.query?.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    if (!CHECKOUT_REF_REGEX.test(checkoutRef) || !EMAIL_REGEX.test(email)) {
      throw httpError(400, 'Enter a valid checkout reference and email address.', 'VALIDATION_ERROR');
    }
    const result = await getCheckoutStatus({ checkoutRef, email });
    return res.json({
      simulated: true,
      status: result.status,
      transactionId: result.transactionId,
      failureReason: result.failureReason,
      expiresAt: result.expiresAt,
      booking: result.booking ? serializeBookingRecord(result.booking, true) : null,
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/cancel', paymentCreateLimit, async (req, res, next) => {
  try {
    const checkoutRef = String(req.body?.checkoutRef || '').trim().toUpperCase();
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!CHECKOUT_REF_REGEX.test(checkoutRef) || !EMAIL_REGEX.test(email)) {
      throw httpError(400, 'Enter a valid checkout reference and email address.', 'VALIDATION_ERROR');
    }
    const result = await cancelCheckout({ checkoutRef, email });
    return res.json({ ...result, simulated: true });
  } catch (error) {
    return next(error);
  }
});

export default router;
