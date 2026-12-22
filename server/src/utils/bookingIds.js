import crypto from 'node:crypto';

export function generateBookingRef() {
  return `GI-${crypto.randomBytes(7).toString('hex').toUpperCase()}`;
}

export function generateRegistrationId() {
  return `REG-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

/**
 * Gives pre-payment bookings a stable display registration ID without changing stored records.
 */
export function legacyRegistrationId(bookingRef) {
  const suffix = String(bookingRef || '')
    .toUpperCase()
    .replace(/^GI-/, '')
    .replace(/[^A-F0-9]/g, '');
  return `REG-${suffix || 'LEGACY'}`;
}
