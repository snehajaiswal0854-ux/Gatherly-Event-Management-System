import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Event from '../models/Event.js';

export const SEED_EVENTS = [
  {
    id: 'evt-01',
    title: 'Kolkata College Fest: Udaan 2027',
    category: 'Art & Culture',
    date: '18 Jan 2027 · 6:30 PM',
    startDate: new Date('2027-01-18T18:30:00+05:30'),
    location: 'Kolkata',
    venue: 'Jadavpur University Grounds',
    price: 499,
    image: '/images/india-college-fest.jpg',
    description: 'A lively campus celebration with student bands, dance crews, street food and art installations. Come together for an unforgettable winter evening.',
    host: 'Udaan Student Collective',
    popularityScore: 95,
    totalCapacity: 190,
    seatCapacityIncreased50: true,
    published: true,
  },
  {
    id: 'evt-02',
    title: 'India Tech Founders Summit',
    category: 'Technology',
    date: '24 Jan 2027 · 10:00 AM',
    startDate: new Date('2027-01-24T10:00:00+05:30'),
    location: 'Bengaluru',
    venue: 'Bangalore International Centre',
    price: 1499,
    image: '/images/india-hackathon.jpg',
    description: 'A full-day gathering for builders, founders and researchers exploring responsible AI, product craft and the next wave of Indian technology.',
    host: 'Build India Network',
    popularityScore: 98,
    totalCapacity: 132,
    seatCapacityIncreased50: true,
    published: true,
  },
  {
    id: 'evt-03',
    title: 'Mumbai Makers & Founders Meetup',
    category: 'Business',
    date: '04 Feb 2027 · 6:45 PM',
    startDate: new Date('2027-02-04T18:45:00+05:30'),
    location: 'Mumbai',
    venue: 'The Bombay Canteen, Lower Parel',
    price: 899,
    image: '/images/india-networking.jpg',
    description: 'An easy-going evening for independent founders and creative leaders to share lessons, find collaborators and build meaningful connections.',
    host: 'Common Ground Mumbai',
    popularityScore: 86,
    totalCapacity: 88,
    seatCapacityIncreased50: true,
    published: true,
  },
  {
    id: 'evt-04',
    title: 'Basant: A Kolkata Cultural Festival',
    category: 'Art & Culture',
    date: '12 Feb 2027 · 5:00 PM',
    startDate: new Date('2027-02-12T17:00:00+05:30'),
    location: 'Kolkata',
    venue: 'Milan Mela Grounds',
    price: 350,
    image: '/images/india-cultural-festival.png',
    description: 'Celebrate the season with Bengali music, folk dance, local crafts and regional flavours from across West Bengal.',
    host: 'Basant Arts Foundation',
    popularityScore: 91,
    totalCapacity: 240,
    seatCapacityIncreased50: true,
    published: true,
  },
  {
    id: 'evt-05',
    title: 'Block Print & Indigo Workshop',
    category: 'Workshops',
    date: '20 Feb 2027 · 1:00 PM',
    startDate: new Date('2027-02-20T13:00:00+05:30'),
    location: 'Pune',
    venue: 'Studio Rang, Koregaon Park',
    price: 1200,
    image: '/images/india-workshop.jpg',
    description: 'Explore traditional Indian block printing with natural indigo dyes. All materials are included, and you will take home your own hand-printed textile.',
    host: 'Rang Collective',
    popularityScore: 84,
    totalCapacity: 66,
    seatCapacityIncreased50: true,
    published: true,
  },
  {
    id: 'evt-06',
    title: 'Sufi & Strings: An Evening in Delhi',
    category: 'Music & Concerts',
    date: '02 Mar 2027 · 7:00 PM',
    startDate: new Date('2027-03-02T19:00:00+05:30'),
    location: 'Delhi',
    venue: 'Sunder Nursery Amphitheatre',
    price: 799,
    image: '/images/india-music-concert.jpg',
    description: 'An open-air musical evening bringing together Sufi vocals and Indian classical strings beneath the trees of historic Sunder Nursery.',
    host: 'Mehfil Live',
    popularityScore: 97,
    totalCapacity: 104,
    seatCapacityIncreased50: true,
    published: true,
  },
  {
    id: 'evt-07',
    title: 'Shaadi Stories: The Wedding Showcase',
    category: 'Weddings',
    date: '14 Mar 2027 · 11:00 AM',
    startDate: new Date('2027-03-14T11:00:00+05:30'),
    location: 'Pune',
    venue: 'The Westin Pune Koregaon Park',
    price: 599,
    image: '/images/india-wedding.jpg',
    description: 'Meet independent planners, caterers, florists and designers bringing thoughtful Indian wedding celebrations to life. Includes tastings and live demonstrations.',
    host: 'Shaadi Stories India',
    popularityScore: 82,
    totalCapacity: 125,
    seatCapacityIncreased50: true,
    published: true,
  },
];

/**
 * Upserts the initial Gatherly India event catalogue without resetting bookedSeats on existing records.
 */
export async function seedEvents(events = SEED_EVENTS) {
  const operations = events.map((event) => ({
    updateOne: {
      filter: { id: event.id },
      update: {
        $set: event,
        $setOnInsert: { bookedSeats: 0 },
      },
      upsert: true,
    },
  }));
  return Event.bulkWrite(operations);
}

async function runCli() {
  const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
  dotenv.config({ path: envPath });

  if (!process.env.MONGODB_URI) {
    console.error('Seed failed: MONGODB_URI is not set. Copy server/.env.example to server/.env first.');
    process.exit(1);
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const result = await seedEvents();
    console.log(
      `Seeded ${SEED_EVENTS.length} Gatherly events (inserted: ${result.upsertedCount}, updated: ${result.modifiedCount}, matched: ${result.matchedCount}).`
    );
  } catch (error) {
    console.error(`Seed failed (${error.name}: ${error.message}). Check MONGODB_URI and ensure MongoDB is running.`);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
  }
}

const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  void runCli();
}
