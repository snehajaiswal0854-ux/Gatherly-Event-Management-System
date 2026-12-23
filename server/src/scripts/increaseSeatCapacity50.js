import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { increaseSeatCapacityBy50 } from '../migrations/increaseSeatCapacity50.js';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
dotenv.config({ path: envPath });

if (!process.env.MONGODB_URI) {
  console.error('Migration failed: MONGODB_URI is not set.');
  process.exit(1);
}

try {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  const result = await increaseSeatCapacityBy50();
  console.log(`Migration ${result.migration}: ${result.updated} event(s) updated (+50 seats).`);
} catch (error) {
  console.error(`Migration failed (${error?.name || 'Error'}: ${error?.message || error}).`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {});
  }
}