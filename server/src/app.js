import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import authRouter from './routes/auth.js';
import bookingRouter from './routes/bookings.js';
import contactRouter from './routes/contact.js';
import adminRouter from './routes/admin.js';
import paymentRouter from './routes/payments.js';
import agentmailRouter from './routes/agentmail.js';
import Event from './models/Event.js';
import { requireDatabase } from './middleware/requireDatabase.js';
import { computeAvailableSeats } from './utils/eventLookup.js';
import { getCachedEvents, setCachedEvents } from './utils/eventsCache.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet());

const getAllowedOrigins = () =>
  (process.env.FRONTEND_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    const normalized = origin ? origin.replace(/\/+$/, '') : '';
    if (!origin || getAllowedOrigins().includes(normalized)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
}));

// AgentMail webhook needs the raw request body for Svix signature verification.
app.use('/api/agentmail', agentmailRouter);

app.use(express.json({ limit: '32kb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'unavailable',
    database: connected ? 'connected' : 'disconnected',
  });
});

const serializeEvent = (event) => {
  const availableSeats = computeAvailableSeats(event);
  return {
    ...event,
    id: event.id || String(event._id),
    reservedSeats: Number(event.reservedSeats ?? 0),
    seatsLeft: availableSeats,
    availableSeats,
  };
};

async function loadPublishedEvents() {
  const cached = getCachedEvents();
  if (cached) return cached;
  const events = await Event.find({ published: true, deletedAt: { $exists: false } }).sort({ startDate: 1 }).lean();
  const serialized = events.map(serializeEvent);
  setCachedEvents(serialized);
  return serialized;
}

/**
 * Sends JSON with an ETag so browsers can revalidate unchanged event data.
 */
function sendJsonWithEtag(req, res, payload) {
  const body = JSON.stringify(payload);
  const etag = `"${crypto.createHash('sha1').update(body).digest('base64url')}"`;
  res.set('ETag', etag);
  res.set('Cache-Control', 'no-cache');
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  return res.type('application/json').send(body);
}

app.get(
  '/api/events',
  requireDatabase('Live event listings are unavailable because the event database is not connected.'),
  async (req, res, next) => {
    try {
      const events = await loadPublishedEvents();
      return sendJsonWithEtag(req, res, { events });
    } catch (error) {
      return next(error);
    }
  }
);

app.get(
  '/api/events/:id',
  requireDatabase('Live event listings are unavailable because the event database is not connected.'),
  async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      const events = await loadPublishedEvents();
      const event = events.find((item) => item.id === id || String(item._id) === id);
      if (!event) return res.status(404).json({ error: 'Event not found.' });
      return sendJsonWithEtag(req, res, { event });
    } catch (error) {
      return next(error);
    }
  }
);

app.use('/api/auth', authRouter);
app.use('/api/bookings', bookingRouter);
app.use('/api/payments', paymentRouter);
app.use('/api/contact', contactRouter);
app.use('/api/admin', adminRouter);
app.use((_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use((err, _req, res, _next) => {
  if (res.headersSent) return _next(err);
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  let message = 'Something went wrong. Please try again.';
  if (err.type === 'entity.parse.failed') message = 'Request body must contain valid JSON.';
  else if (err.type === 'entity.too.large') message = 'Request body is too large.';
  else if (status < 500 && err.message) message = err.message;
  else if (err.expose && err.message) message = err.message;
  if (status >= 500) console.error('API request failed:', { name: err.name, code: err.code, message: err.message });
  const payload = { error: message };
  if (status < 500 && typeof err.code === 'string' && err.code) payload.code = err.code;
  return res.status(status).json(payload);
});

export default app;
