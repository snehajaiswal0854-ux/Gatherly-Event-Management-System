import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Enquiry from '../models/Enquiry.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { EMAIL_REGEX, isValidMobileNumber, normalizeMobileNumber } from '../utils/bookingHelpers.js';

const router = Router();
const dbGuard = requireDatabase('We could not submit your enquiry right now. Please try again later.');
const contactLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many enquiry submissions. Please wait and try again.' },
});

router.post('/', contactLimit, dbGuard, async (req, res, next) => {
  try {
    const { name, email, phone, subject, message } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPhone = normalizeMobileNumber(phone);
    const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
    const cleanMessage = typeof message === 'string' ? message.trim() : '';

    if (
      cleanName.length < 2 || cleanName.length > 100 ||
      !EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 254 ||
      cleanSubject.length < 3 || cleanSubject.length > 160 ||
      cleanMessage.length < 10 || cleanMessage.length > 5000
    ) {
      return res.status(400).json({ error: 'Please provide a valid name, email, subject and message.' });
    }

    if (cleanPhone && !isValidMobileNumber(cleanPhone)) {
      return res.status(400).json({ error: 'Enter a valid 10–15 digit phone number, or leave it blank.' });
    }

    await Enquiry.create({
      name: cleanName,
      email: cleanEmail,
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      subject: cleanSubject,
      message: cleanMessage,
    });

    res.status(201).json({
      message: 'Your enquiry has been recorded. Our team will follow up using the email address you provided.',
    });
  } catch (e) {
    next(e);
  }
});

export default router;
