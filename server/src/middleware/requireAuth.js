import jwt from 'jsonwebtoken';
import User from '../models/User.js';

export async function requireAuth(req, res, next) {
  const token = req.cookies?.gatherly_session;
  if (!token) return res.status(401).json({ error: 'Sign in to continue.' });
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'gatherly-api', audience: 'gatherly-client' });
    const user = await User.findById(claims.sub).select('name email emailVerified role securityQuestion sessions');
    if (!user) return res.status(401).json({ error: 'Your session is no longer valid. Please sign in again.' });
    if (claims.sid && Array.isArray(user.sessions)) {
      const session = user.sessions.find((item) => item.sessionId === claims.sid);
      if (!session || session.revokedAt || new Date(session.expiresAt).getTime() <= Date.now()) {
        return res.status(401).json({ error: 'Your session has expired or is invalid. Please sign in again.' });
      }
    }
    req.user = user;
    req.sessionId = claims.sid || null;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Your session has expired or is invalid. Please sign in again.' });
    }
    next(error);
  }
}

export async function optionalAuth(req, _res, next) {
  const token = req.cookies?.gatherly_session;
  if (!token) return next();
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'gatherly-api', audience: 'gatherly-client' });
    const user = await User.findById(claims.sub).select('name email emailVerified role securityQuestion sessions');
    if (user) {
      if (claims.sid && Array.isArray(user.sessions)) {
        const session = user.sessions.find((item) => item.sessionId === claims.sid);
        if (!session || session.revokedAt || new Date(session.expiresAt).getTime() <= Date.now()) return next();
      }
      req.user = user;
    }
  } catch {
    // Public requests continue anonymously if cookie is missing/expired.
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Event manager access is required.' });
  }
  return next();
}
