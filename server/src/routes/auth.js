import { Router } from 'express';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import User from '../models/User.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireDatabase as requireDbMiddleware } from '../middleware/requireDatabase.js';

const router = Router();
const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait and try again.' },
});

router.use(authLimit);
const requireDatabase = requireDbMiddleware('Authentication database is unavailable. Please try again shortly.');

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: 24 * 60 * 60 * 1000,
});

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  emailVerified: user.emailVerified,
  role: user.role || 'user',
});

const signSession = (user, res) => {
  const token = jwt.sign(
    { sub: user._id.toString(), email: user.email },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || '1d',
      issuer: 'gatherly-api',
      audience: 'gatherly-client',
    }
  );
  res.cookie('gatherly_session', token, cookieOptions());
};

const getAllowedAdminEmails = () =>
  (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

router.post('/google', requireDatabase, async (req, res, next) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ error: 'Google Sign-In is not configured on the server.' });
    }

    const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
    if (!credential) {
      return res.status(400).json({ error: 'Google credential is missing.' });
    }

    const client = new OAuth2Client(clientId);
    let payload;
    try {
      const ticket = await client.verifyIdToken({
        idToken: credential,
        audience: clientId,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired Google Sign-In token.' });
    }

    const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email || !payload?.email_verified) {
      return res.status(401).json({ error: 'Your Google email address must be verified.' });
    }

    const allowedAdmins = getAllowedAdminEmails();
    if (!allowedAdmins.includes(email)) {
      return res.status(403).json({
        error: 'Access denied. This Google account is not authorized as an Event Manager.',
      });
    }

    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({
        name: payload.name || email.split('@')[0],
        email,
        googleId: payload.sub,
        role: 'admin',
        emailVerified: true,
      });
    } else {
      user.role = 'admin';
      user.emailVerified = true;
      user.googleId = payload.sub || user.googleId;
      if (payload.name && !user.name) user.name = payload.name;
      await user.save();
    }

    signSession(user, res);
    return res.json({ message: 'Signed in.', user: publicUser(user) });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', requireDatabase, requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/logout', (_req, res) => {
  res.clearCookie('gatherly_session', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
  return res.json({ message: 'Signed out.' });
});

export default router;