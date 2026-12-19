import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireDatabase as requireDbMiddleware } from '../middleware/requireDatabase.js';
import { EMAIL_REGEX } from '../utils/bookingHelpers.js';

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

const baseCookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
  };
};

const cookieOptions = () => ({
  ...baseCookieOptions(),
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
    { sub: user._id.toString(), email: user.email, role: user.role || 'user' },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || '1d',
      issuer: 'gatherly-api',
      audience: 'gatherly-client',
    }
  );
  res.cookie('gatherly_session', token, cookieOptions());
};

const secretsMatch = (input, expected) => {
  const a = crypto.createHash('sha256').update(String(input)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
};

router.post('/login', requireDatabase, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email) || email.length > 254 || !password) {
      return res.status(400).json({ error: 'Enter a valid email address and password.' });
    }

    const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const envAdminPassword = process.env.ADMIN_PASSWORD || '';
    const envAdminName = (process.env.ADMIN_NAME || 'Event Manager').trim() || 'Event Manager';

    // Primary path: verify against securely configured environment manager credentials.
    if (envAdminEmail && envAdminPassword && email === envAdminEmail) {
      if (!secretsMatch(password, envAdminPassword)) {
        return res.status(401).json({ error: 'Invalid manager email or password.' });
      }

      const passwordHash = await bcrypt.hash(envAdminPassword, 12);
      let user = await User.findOne({ email });
      if (!user) {
        user = await User.create({
          name: envAdminName,
          email,
          passwordHash,
          role: 'admin',
          emailVerified: true,
        });
      } else {
        user.name = user.name || envAdminName;
        user.passwordHash = passwordHash;
        user.role = 'admin';
        user.emailVerified = true;
        await user.save();
      }

      signSession(user, res);
      return res.json({ message: 'Signed in.', user: publicUser(user) });
    }

    // Fallback path: verify against an existing admin User document (e.g. seeded via createAdmin.js).
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: 'Invalid manager email or password.' });
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      return res.status(401).json({ error: 'Invalid manager email or password.' });
    }

    if (user.role !== 'admin') {
      return res.status(403).json({
        error: 'Access denied. This account is not authorized as an Event Manager.',
      });
    }

    signSession(user, res);
    return res.json({ message: 'Signed in.', user: publicUser(user) });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', requireDatabase, requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/logout', (_req, res) => {
  res.clearCookie('gatherly_session', baseCookieOptions());
  return res.json({ message: 'Signed out.' });
});

export default router;
