import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import app from './app.js';
import { getPaymentConfig } from './services/payments/paymentConfig.js';
import { startCheckoutExpiryWorker } from './services/payments/checkoutService.js';
import { increaseSeatCapacityBy50 } from './migrations/increaseSeatCapacity50.js';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
dotenv.config({ path: envPath, override: true });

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

if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
  console.warn('Event Manager credentials are not configured (set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env to enable /admin login).');
}

const paymentConfig = getPaymentConfig();
console.log(`Simulated payment processor active. No real money is collected or refunded. Refund policy: ${paymentConfig.refundPolicyDays} calendar days.`);

const configuredPort = Number(process.env.PORT);
const port = Number.isInteger(configuredPort) && configuredPort > 0 ? configuredPort : 5000;
let reconnectTimer = null;
let connecting = false;

async function connectDatabase() {
  if (connecting || mongoose.connection.readyState === 1) return true;
  connecting = true;
  try {
    const mongoUri = process.env.MONGODB_URI.trim().replace(/^(['"])(.*)\1$/, '$2');
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 15000 });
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

// Start listening immediately. Routes return a JSON 503 while MongoDB connects,
// so clients do not get an empty proxy 502 because nothing is listening yet.
const server = app.listen(port, () => console.log(`Gatherly API listening on ${port}`));
const checkoutExpiryTimer = startCheckoutExpiryWorker(60_000);

server.on('error', (error) => {
  console.error(`API server failed to listen on port ${port} (${error.code || error.message}).`);
  process.exit(1);
});

void (async () => {
  const connected = await connectDatabase();
  if (!connected) {
    console.warn('API is running in degraded mode; /api/health will report database: disconnected until MongoDB is reachable.');
    scheduleReconnect();
    return;
  }
  try {
    const migrationResult = await increaseSeatCapacityBy50();
    console.log(`Seat capacity migration: ${migrationResult.updated} event(s) updated (+50 seats).`);
  } catch (error) {
    console.error('Seat capacity migration failed:', error?.message || error);
  }
})();

const shutdown = async () => {
  if (reconnectTimer) clearInterval(reconnectTimer);
  if (checkoutExpiryTimer) clearInterval(checkoutExpiryTimer);
  server.close(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
