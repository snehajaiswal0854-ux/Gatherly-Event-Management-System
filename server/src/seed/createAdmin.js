import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from '../models/User.js';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
dotenv.config({ path: envPath });

const email = (process.env.ADMIN_EMAIL || process.argv[2] || '').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || process.argv[3] || '';
const name = (process.env.ADMIN_NAME || process.argv[4] || 'Event Manager').trim();

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is required in server/.env.');
  process.exit(1);
}

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
  console.error('Usage: node src/seed/createAdmin.js <email> <password(8+ chars)> [name]');
  console.error('Or set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env.');
  process.exit(1);
}

try {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.findOneAndUpdate(
    { email },
    {
      $set: {
        name,
        passwordHash,
        role: 'admin',
        emailVerified: true,
      },
    },
    { upsert: true, new: true }
  );
  console.log(`Event Manager account ready for ${user.email} (role: ${user.role}).`);
} catch (error) {
  console.error(`Failed to create Event Manager account (${error.name}: ${error.message}).`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {});
  }
}
