import mongoose from 'mongoose';

/**
 * Ensures MongoDB is connected before executing database-backed route handlers.
 */
export function requireDatabase(message = 'Database service is unavailable. Please try again shortly.') {
  return (_req, res, next) => {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ error: message });
    }
    return next();
  };
}
