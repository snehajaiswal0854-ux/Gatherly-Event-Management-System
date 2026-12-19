import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import app from './app.js';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
dotenv.config({ path: envPath });

const required = ['MONGODB_URI', 'JWT_SECRET', 'FRONTEND_ORIGIN'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`API startup blocked; missing required environment variables: ${missing.join(', ')}`);
  console.error('Copy server/.env.example to server/.env and fill in the required values.');
  process.exit(1);
}

if (process.env.JWT_SECRET.length < 32) {
  console.error('API startup blocked; JWT_SECRET must be at least 32 characters.');
  process.exit(1);
}

if (process.env.REQUIRE_EMAIL_VERIFICATION !== 'false') {
  const smtpMissing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'].filter((key) => !process.env[key]);
  if (smtpMissing.length) {
    console.error(`API startup blocked; email verification is enabled and missing: ${smtpMissing.join(', ')}`);
    console.error('Set REQUIRE_EMAIL_VERIFICATION=false in server/.env for local development without SMTP.');
    process.exit(1);
  }
}

const port = Number(process.env.PORT || 5000);
let reconnectTimer = null;
let connecting = false;

async function connectDatabase() {
  if (connecting || mongoose.connection.readyState === 1) return true;
  connecting = true;
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    if (reconnectTimer) {
      clearInterval(reconnectTimer);
      reconnectTimer = null;
    }
    console.log('Connected to MongoDB.');
    return true;
  } catch (error) {
    console.error(`MongoDB connection failed (${error.name}: ${error.message}). Check MONGODB_URI and ensure MongoDB is running.`);
    return false;
  } finally {
    connecting = false;
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setInterval(() => {
    void connectDatabase();
  }, 10_000);
  reconnectTimer.unref();
}

mongoose.connection.on('disconnected', () => {
  console.warn('MongoDB disconnected. Waiting for database reconnection...');
  scheduleReconnect();
});

const connected = await connectDatabase();
if (!connected) {
  console.warn(`Starting Gatherly API on port ${port} in degraded mode; /api/health will report database: disconnected until MongoDB is reachable.`);
  scheduleReconnect();
}

const server = app.listen(port, () => console.log(`Gatherly API listening on ${port}`));

server.on('error', (error) => {
  console.error(`API server failed to listen on port ${port} (${error.code || error.message}).`);
  process.exit(1);
});

const shutdown = async () => {
  if (reconnectTimer) clearInterval(reconnectTimer);
  server.close(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
