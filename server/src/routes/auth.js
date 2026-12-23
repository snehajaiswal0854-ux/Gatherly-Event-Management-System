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

const cookieOptions = (maxAgeMs = 24 * 60 * 60 * 1000) => ({
  ...baseCookieOptions(),
  maxAge: maxAgeMs,
});

const publicUser = (user) => ({
  id: user._id ?? user.id,
  name: user.name,
  email: user.email,
  emailVerified: user.emailVerified,
  role: user.role || 'user',
  hasSecurityQuestion: Boolean(isValidSecurityQuestion(user.securityQuestion) && user.securityAnswerHash),
  securityQuestion: isValidSecurityQuestion(user.securityQuestion) ? user.securityQuestion : null,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const rememberMeLifetimeMs = 30 * DAY_MS;
const standardLifetimeMs = DAY_MS;

const signSession = (user, res, options = {}) => {
  const rememberMe = Boolean(options.rememberMe);
  const sessionId = options.sessionId || crypto.randomUUID();
  const lifetimeMs = rememberMe ? rememberMeLifetimeMs : standardLifetimeMs;
  const token = jwt.sign(
    { sub: (user._id ?? user.id).toString(), email: user.email, role: user.role || 'user', sid: sessionId },
    process.env.JWT_SECRET,
    {
      expiresIn: rememberMe ? '30d' : '24h',
      issuer: 'gatherly-api',
      audience: 'gatherly-client',
    }
  );
  res.cookie('gatherly_session', token, cookieOptions(lifetimeMs));
  return sessionId;
};

const secretsMatch = (input, expected) => {
  const a = crypto.createHash('sha256').update(String(input)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
};

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const normalizeSecurityAnswer = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

const SECURITY_QUESTIONS = [
  'What was the name of your first pet?',
  'What is your favourite colour?',
  'What was the name of your first school?',
  'What is your favourite food?',
];
const isValidSecurityQuestion = (value) => SECURITY_QUESTIONS.includes(value);

const MAX_SECURITY_ANSWER_ATTEMPTS = 5;
const SECURITY_ANSWER_LOCK_MINUTES = 15;
const RESET_TOKEN_EXPIRY_MINUTES = 15;

const hashResetToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const generateResetToken = () => crypto.randomBytes(32).toString('hex');

const findUserByEmail = async (email, selectSecurity = false) => {
  let query = User.findOne({ email });
  if (selectSecurity) {
    query = query.select('+passwordHash +securityAnswerHash +passwordResetTokenHash');
  }
  return query;
};

const registerHandler = async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
    const securityQuestion = typeof req.body?.securityQuestion === 'string' ? req.body.securityQuestion.trim() : '';
    const securityAnswer = typeof req.body?.securityAnswer === 'string' ? req.body.securityAnswer : '';

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ error: 'Enter your full name (2–100 characters).' });
    }
    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({ error: 'Password must be 8–72 characters long.' });
    }
    if (confirmPassword && confirmPassword !== password) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }
    if (!isValidSecurityQuestion(securityQuestion)) {
      return res.status(400).json({ error: 'Select a valid security question.' });
    }
    if (normalizeSecurityAnswer(securityAnswer).length < 2) {
      return res.status(400).json({ error: 'Enter a security answer (at least 2 characters).' });
    }

    const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (envAdminEmail && email === envAdminEmail) {
      return res.status(409).json({ error: 'This email is reserved for the Event Manager. Please use another email.' });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const securityAnswerHash = await bcrypt.hash(normalizeSecurityAnswer(securityAnswer), 12);
    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + standardLifetimeMs);
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: 'user',
      emailVerified: true,
      securityQuestion,
      securityAnswerHash,
      securityQuestionSetAt: new Date(),
      sessions: [{ sessionId, createdAt: new Date(), expiresAt, revokedAt: null, rememberMe: false }],
    });

    signSession(user, res, { rememberMe: false, sessionId });
    return res.status(201).json({ message: 'Account created.', user: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    }
    return next(error);
  }
};

const loginHandler = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email) || email.length > 254 || !password) {
      return res.status(400).json({ error: 'Enter a valid email address and password.' });
    }

    const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const envAdminPassword = process.env.ADMIN_PASSWORD || '';
    const envAdminName = (process.env.ADMIN_NAME || 'Event Manager').trim() || 'Event Manager';

    // Primary admin path: verify against securely configured environment manager credentials.
    if (envAdminEmail && envAdminPassword && email === envAdminEmail) {
      if (!secretsMatch(password, envAdminPassword)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const passwordHash = await bcrypt.hash(envAdminPassword, 12);
      const rememberMe = Boolean(req.body?.rememberMe);
      const sessionId = crypto.randomUUID();
      const lifetimeMs = rememberMe ? rememberMeLifetimeMs : standardLifetimeMs;
      const session = { sessionId, createdAt: new Date(), expiresAt: new Date(Date.now() + lifetimeMs), revokedAt: null, rememberMe };
      let user = await User.findOne({ email });
      if (!user) {
        user = await User.create({
          name: envAdminName,
          email,
          passwordHash,
          role: 'admin',
          emailVerified: true,
          sessions: [session],
        });
      } else {
        user.name = user.name || envAdminName;
        user.passwordHash = passwordHash;
        user.role = 'admin';
        user.emailVerified = true;
        if (!Array.isArray(user.sessions)) user.sessions = [];
        user.sessions.push(session);
        await user.save();
      }

      signSession(user, res, { rememberMe, sessionId });
      return res.json({ message: 'Signed in.', user: publicUser(user) });
    }

    // User/admin login: verify against the stored bcrypt password hash.
    const user = await findUserByEmail(email, true);
    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const rememberMe = Boolean(req.body?.rememberMe);
    const sessionId = crypto.randomUUID();
    const lifetimeMs = rememberMe ? rememberMeLifetimeMs : standardLifetimeMs;
    if (!Array.isArray(user.sessions)) user.sessions = [];
    user.sessions.push({ sessionId, createdAt: new Date(), expiresAt: new Date(Date.now() + lifetimeMs), revokedAt: null, rememberMe });
    await user.save();
    signSession(user, res, { rememberMe, sessionId });
    return res.json({ message: 'Signed in.', user: publicUser(user) });
  } catch (error) {
    return next(error);
  }
};

const forgotPasswordHandler = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const user = await findUserByEmail(email, true);
    if (!user || !isValidSecurityQuestion(user.securityQuestion) || !user.securityAnswerHash) {
      return res.status(200).json({
        securityQuestion: null,
        message: 'If an account with that email exists and has a security question, it will be shown.',
      });
    }

    return res.status(200).json({ securityQuestion: user.securityQuestion });
  } catch (error) {
    return next(error);
  }
};

const verifySecurityAnswerHandler = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const answer = typeof req.body?.securityAnswer === 'string'
      ? req.body.securityAnswer
      : (typeof req.body?.answer === 'string' ? req.body.answer : '');

    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!answer.trim()) {
      return res.status(400).json({ error: 'Enter your security answer.' });
    }

    const user = await findUserByEmail(email, true);
    if (!user || !isValidSecurityQuestion(user.securityQuestion) || !user.securityAnswerHash) {
      return res.status(400).json({ error: 'Invalid email or security answer.' });
    }

    const now = new Date();
    if (user.securityAnswerLockedUntil && new Date(user.securityAnswerLockedUntil).getTime() > now.getTime()) {
      return res.status(429).json({
        error: 'Too many incorrect attempts. Please try again later.',
        retryAfter: Math.ceil((new Date(user.securityAnswerLockedUntil).getTime() - now.getTime()) / 1000),
      });
    }

    const valid = await bcrypt.compare(normalizeSecurityAnswer(answer), user.securityAnswerHash);
    if (!valid) {
      user.securityAnswerFailedAttempts = (user.securityAnswerFailedAttempts || 0) + 1;
      if (user.securityAnswerFailedAttempts >= MAX_SECURITY_ANSWER_ATTEMPTS) {
        user.securityAnswerLockedUntil = new Date(now.getTime() + SECURITY_ANSWER_LOCK_MINUTES * 60 * 1000);
        user.securityAnswerFailedAttempts = 0;
      }
      await user.save();
      return res.status(400).json({ error: 'Incorrect security answer.' });
    }

    user.securityAnswerFailedAttempts = 0;
    user.securityAnswerLockedUntil = null;
    const resetToken = generateResetToken();
    user.passwordResetTokenHash = hashResetToken(resetToken);
    user.passwordResetExpiresAt = new Date(now.getTime() + RESET_TOKEN_EXPIRY_MINUTES * 60 * 1000);
    user.passwordResetUsedAt = null;
    await user.save();

    return res.status(200).json({
      resetToken,
      expiresIn: RESET_TOKEN_EXPIRY_MINUTES * 60,
      message: 'Security answer verified.',
    });
  } catch (error) {
    return next(error);
  }
};

const resetPasswordHandler = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!resetToken) {
      return res.status(400).json({ error: 'A valid reset token is required.' });
    }
    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({ error: 'Password must be 8–72 characters long.' });
    }
    if (confirmPassword && confirmPassword !== password) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    let user = null;
    if (email && EMAIL_REGEX.test(email)) {
      user = await findUserByEmail(email, true);
    } else {
      const tokenHash = hashResetToken(resetToken);
      user = await User.findOne({ passwordResetTokenHash: tokenHash }).select('+passwordHash +securityAnswerHash +passwordResetTokenHash');
    }

    if (!user || !user.passwordResetTokenHash) {
      return res.status(400).json({ error: 'Invalid or expired password reset request.' });
    }
    if (user.passwordResetTokenHash !== hashResetToken(resetToken)) {
      return res.status(400).json({ error: 'Invalid or expired password reset request.' });
    }
    if (user.passwordResetUsedAt) {
      return res.status(400).json({ error: 'This password reset link has already been used.' });
    }
    const now = new Date();
    if (!user.passwordResetExpiresAt || new Date(user.passwordResetExpiresAt).getTime() <= now.getTime()) {
      return res.status(400).json({ error: 'This password reset request has expired. Please start again.' });
    }

    user.passwordHash = await bcrypt.hash(password, 12);
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    user.passwordResetUsedAt = new Date();
    user.securityAnswerFailedAttempts = 0;
    user.securityAnswerLockedUntil = null;
    if (Array.isArray(user.sessions)) {
      user.sessions.forEach((session) => { session.revokedAt = new Date(); });
    }
    await user.save();

    return res.status(200).json({ message: 'Password updated successfully. Please sign in.' });
  } catch (error) {
    return next(error);
  }
};

const setSecurityQuestionHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Sign in to continue.' });
    }
    const securityQuestion = typeof req.body?.securityQuestion === 'string' ? req.body.securityQuestion.trim() : '';
    const securityAnswer = typeof req.body?.securityAnswer === 'string' ? req.body.securityAnswer : '';
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

    if (!isValidSecurityQuestion(securityQuestion)) {
      return res.status(400).json({ error: 'Select a valid security question.' });
    }
    if (normalizeSecurityAnswer(securityAnswer).length < 2) {
      return res.status(400).json({ error: 'Enter a security answer (at least 2 characters).' });
    }

    const user = await findUserByEmail(req.user.email, true);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (currentPassword && user.passwordHash) {
      const valid = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }
    }

    user.securityQuestion = securityQuestion;
    user.securityAnswerHash = await bcrypt.hash(normalizeSecurityAnswer(securityAnswer), 12);
    user.securityQuestionSetAt = new Date();
    await user.save();

    return res.status(200).json({ message: 'Security question saved.', user: publicUser(user) });
  } catch (error) {
    return next(error);
  }
};

router.post('/register', requireDatabase, registerHandler);
router.post('/login', requireDatabase, loginHandler);
router.get('/me', requireDatabase, requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));
router.post('/logout', async (req, res) => {
  try {
    const token = req.cookies?.gatherly_session;
    if (token) {
      try {
        const claims = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'gatherly-api', audience: 'gatherly-client' });
        const user = await User.findById(claims.sub);
        if (user && Array.isArray(user.sessions) && claims.sid) {
          const session = user.sessions.find((item) => item.sessionId === claims.sid);
          if (session) {
            session.revokedAt = new Date();
            await user.save();
          }
        }
      } catch {
        // Ignore invalid tokens on logout.
      }
    }
  } catch {
    // Best-effort revocation.
  }
  res.clearCookie('gatherly_session', baseCookieOptions());
  return res.json({ message: 'Signed out.' });
});

// Forgot password / security question flow.
router.post('/forgot-password', requireDatabase, forgotPasswordHandler);
router.post('/password/forgot', requireDatabase, forgotPasswordHandler);
router.post('/request-password-reset', requireDatabase, forgotPasswordHandler);

router.post('/verify-security-answer', requireDatabase, verifySecurityAnswerHandler);
router.post('/verify-answer', requireDatabase, verifySecurityAnswerHandler);
router.post('/password/verify', requireDatabase, verifySecurityAnswerHandler);

router.post('/reset-password', requireDatabase, resetPasswordHandler);
router.post('/password/reset', requireDatabase, resetPasswordHandler);
router.post('/set-new-password', requireDatabase, resetPasswordHandler);

// Authenticated security question management.
router.post('/security-question', requireDatabase, requireAuth, setSecurityQuestionHandler);
router.post('/set-security-question', requireDatabase, requireAuth, setSecurityQuestionHandler);
router.put('/security-question', requireDatabase, requireAuth, setSecurityQuestionHandler);

const refreshSessionHandler = async (req, res, next) => {
  try {
    const token = req.cookies?.gatherly_session;
    if (!token) {
      return res.status(401).json({ error: 'Sign in to continue.' });
    }
    let claims;
    try {
      claims = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'gatherly-api', audience: 'gatherly-client' });
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        claims = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'gatherly-api', audience: 'gatherly-client', ignoreExpiration: true });
      } else {
        throw error;
      }
    }

    const user = await User.findById(claims.sub);
    if (!user) {
      return res.status(401).json({ error: 'Your session is no longer valid. Please sign in again.' });
    }
    const sessions = Array.isArray(user.sessions) ? user.sessions : [];
    const session = sessions.find((item) => item.sessionId === claims.sid);
    if (!session || session.revokedAt || new Date(session.expiresAt).getTime() <= Date.now()) {
      return res.status(401).json({ error: 'Your session has expired or is invalid. Please sign in again.' });
    }

    session.revokedAt = new Date();
    const rememberMe = Boolean(session.rememberMe);
    const newSessionId = crypto.randomUUID();
    const lifetimeMs = rememberMe ? rememberMeLifetimeMs : standardLifetimeMs;
    if (!Array.isArray(user.sessions)) user.sessions = [];
    user.sessions.push({ sessionId: newSessionId, createdAt: new Date(), expiresAt: new Date(Date.now() + lifetimeMs), revokedAt: null, rememberMe });
    await user.save();

    signSession(user, res, { rememberMe, sessionId: newSessionId });
    return res.json({ message: 'Session refreshed.', user: publicUser(user) });
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Your session has expired or is invalid. Please sign in again.' });
    }
    return next(error);
  }
};

router.post('/refresh', requireDatabase, refreshSessionHandler);
router.post('/refresh-session', requireDatabase, refreshSessionHandler);
router.post('/session/refresh', requireDatabase, refreshSessionHandler);

export default router;
