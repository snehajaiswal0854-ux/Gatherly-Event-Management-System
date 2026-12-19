import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import authRouter from './routes/auth.js';
import bookingRouter from './routes/bookings.js';
import contactRouter from './routes/contact.js';
import adminRouter from './routes/admin.js';
import Event from './models/Event.js';
import { requireDatabase } from './middleware/requireDatabase.js';
import { buildEventLookup, computeAvailableSeats } from './utils/eventLookup.js';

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
app.use(express.json({ limit: '16kb' }));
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
    seatsLeft: availableSeats,
    availableSeats,
  };
};

app.get(
  '/api/events',
  requireDatabase('Live event listings are unavailable because the event database is not connected.'),
  async (_req, res, next) => {
    try {
      const events = await Event.find({ published: true }).sort({ startDate: 1 }).lean();
      res.json({ events: events.map(serializeEvent) });
    } catch (error) {
      next(error);
    }
  }
);

app.get(
  '/api/events/:id',
  requireDatabase('Live event listings are unavailable because the event database is not connected.'),
  async (req, res, next) => {
    try {
      const event = await Event.findOne({ published: true, ...buildEventLookup(req.params.id) }).lean();
      if (!event) return res.status(404).json({ error: 'Event not found.' });
      res.json({ event: serializeEvent(event) });
    } catch (error) {
      next(error);
    }
  }
);

app.use('/api/auth', authRouter);
app.use('/api/bookings', bookingRouter);
app.use('/api/contact', contactRouter);
app.use('/api/admin', adminRouter);
app.use((_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use((err, _req, res, _next) => {
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  let message = 'Something went wrong. Please try again.';
  if (err.type === 'entity.parse.failed') message = 'Request body must contain valid JSON.';
  else if (err.type === 'entity.too.large') message = 'Request body is too large.';
  else if (status < 500 && err.message) message = err.message;
  if (status >= 500) console.error('API request failed:', { name: err.name, code: err.code });
  res.status(status).json({ error: message });
});

export default app;
