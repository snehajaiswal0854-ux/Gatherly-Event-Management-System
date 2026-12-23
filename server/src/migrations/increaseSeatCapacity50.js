import Event from '../models/Event.js';

export const SEAT_CAPACITY_MIGRATION_NAME = 'increase_seat_capacity_50_v1';

/**
 * Idempotently increases every event's totalCapacity by 50 seats.
 * Already-migrated events (seatCapacityIncreased50 === true) are skipped,
 * so running this more than once never adds another 50 seats.
 */
export async function increaseSeatCapacityBy50() {
  const pending = await Event.find({ seatCapacityIncreased50: { $ne: true } }).lean();
  let updated = 0;
  for (const event of pending) {
    await Event.updateOne(
      { _id: event._id, seatCapacityIncreased50: { $ne: true } },
      { $inc: { totalCapacity: 50 }, $set: { seatCapacityIncreased50: true } }
    );
    updated += 1;
  }
  return { migration: SEAT_CAPACITY_MIGRATION_NAME, updated };
}