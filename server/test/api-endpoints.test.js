import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Event from '../src/models/Event.js';
import Booking from '../src/models/Booking.js';
import Enquiry from '../src/models/Enquiry.js';
import { SEED_EVENTS, seedEvents } from '../src/seed/seedEvents.js';

const newObjectId = () => new mongoose.Types.ObjectId().toString();

function createMemoryStore() {
  const users = [];
  const events = [];
  const bookings = [];
  const enquiries = [];

  const matchesEventLookup = (ev, filter) => {
    if (filter.published !== undefined && ev.published !== filter.published) return false;
    if (filter._id && String(ev._id) !== String(filter._id)) return false;
    if (filter.$or) {
      const ok = filter.$or.some((clause) => {
        if (clause.id !== undefined) return ev.id === clause.id;
        if (clause._id !== undefined) return String(ev._id) === String(clause._id);
        return false;
      });
      if (!ok) return false;
    }
    return true;
  };

  const matchesBookingFilter = (b, filter) => {
    if (filter._id && String(b._id) !== String(filter._id)) return false;
    if (filter.bookingRef && b.bookingRef !== filter.bookingRef) return false;
    if (filter.email && b.email !== filter.email) return false;
    if (filter.idempotencyKey && b.idempotencyKey !== filter.idempotencyKey) return false;
    if (filter.status && b.status !== filter.status) return false;
    if (filter.event && String(b.event) !== String(filter.event)) return false;
    if (filter.$or) {
      const ok = filter.$or.some((clause) => {
        if (clause.user !== undefined) return String(b.user) === String(clause.user);
        if (clause.email !== undefined) return b.email === clause.email;
        return false;
      });
      if (!ok) return false;
    }
    return true;
  };

  return { users, events, bookings, enquiries, matchesEventLookup, matchesBookingFilter };
}

let server;
let baseUrl;
const originals = [];
let store;
let readyStateDescriptor;

const stub = (obj, key, fn) => {
  originals.push([obj, key, obj[key]]);
  obj[key] = fn;
};

before(async () => {
  process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
  process.env.JWT_SECRET = 'test-secret-key-at-least-thirty-two-characters-long';
  process.env.ADMIN_EMAIL = 'manager@gatherly.test';
  process.env.ADMIN_PASSWORD = 'ManagerPass123!';
  process.env.ADMIN_NAME = 'Manager Admin';

  store = createMemoryStore();
  readyStateDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });

  stub(Event, 'bulkWrite', async (ops) => {
    let upsertedCount = 0;
    let modifiedCount = 0;
    let matchedCount = 0;
    for (const op of ops) {
      const { filter, update } = op.updateOne;
      const existing = store.events.find((e) => e.id === filter.id);
      if (existing) {
        matchedCount += 1;
        Object.assign(existing, update.$set);
        modifiedCount += 1;
      } else {
        store.events.push({
          _id: newObjectId(),
          bookedSeats: update.$setOnInsert?.bookedSeats ?? 0,
          ...update.$set,
        });
        upsertedCount += 1;
      }
    }
    return { upsertedCount, modifiedCount, matchedCount };
  });

  stub(Event, 'find', (filter = {}) => ({
    sort: () => ({
      lean: async () =>
        store.events
          .filter((e) => (filter.published !== undefined ? e.published === filter.published : true))
          .sort((a, b) => new Date(a.startDate) - new Date(b.startDate)),
    }),
  }));

  stub(Event, 'findOne', (filter) => ({
    lean: async () => store.events.find((e) => store.matchesEventLookup(e, filter)) || null,
  }));

  stub(Event, 'findById', (id) => ({
    lean: async () => store.events.find((e) => String(e._id) === String(id)) || null,
  }));

  stub(Event, 'exists', async (filter) => {
    const found = store.events.find((e) => store.matchesEventLookup(e, filter));
    return found ? { _id: found._id } : null;
  });

  stub(Event, 'findOneAndUpdate', async (filter, update) => {
    const ev = store.events.find((e) => store.matchesEventLookup(e, filter));
    if (!ev) return null;
    if (filter.$expr?.$lte) {
      const addExpr = filter.$expr.$lte[0].$add;
      const inc = addExpr[addExpr.length - 1];
      const usesReserved = addExpr.some((part) => part && typeof part === 'object' && part.$ifNull);
      const reserved = usesReserved ? (ev.reservedSeats || 0) : 0;
      if ((ev.bookedSeats || 0) + reserved + inc > ev.totalCapacity) return null;
    }
    if (filter.bookedSeats?.$gte !== undefined && ev.bookedSeats < filter.bookedSeats.$gte) {
      return null;
    }
    if (update.$inc?.bookedSeats !== undefined) {
      ev.bookedSeats += update.$inc.bookedSeats;
    }
    return { ...ev };
  });

  stub(Event, 'updateOne', async (filter, update) => {
    const ev = store.events.find((e) => store.matchesEventLookup(e, filter));
    if (!ev) return { modifiedCount: 0 };
    if (filter.bookedSeats?.$gte !== undefined && ev.bookedSeats < filter.bookedSeats.$gte) {
      return { modifiedCount: 0 };
    }
    if (update.$inc?.bookedSeats !== undefined) {
      ev.bookedSeats += update.$inc.bookedSeats;
    }
    return { modifiedCount: 1 };
  });

  stub(User, 'findOne', (filter) => {
    const found = store.users.find((u) => u.email === filter.email) || null;
    const result = found
      ? {
          ...found,
          save: async function save() {
            Object.assign(found, this);
            return this;
          },
        }
      : null;
    return {
      select: async () => result,
      then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
    };
  });

  stub(User, 'findById', (id) => ({
    select: async () => {
      const found = store.users.find((u) => String(u._id) === String(id));
      return found
        ? { _id: found._id, name: found.name, email: found.email, emailVerified: found.emailVerified, role: found.role || 'user' }
        : null;
    },
  }));

  stub(User, 'create', async (doc) => {
    if (store.users.some((u) => u.email === doc.email)) {
      const err = new Error('Duplicate');
      err.code = 11000;
      throw err;
    }
    const created = { _id: newObjectId(), role: 'user', ...doc };
    store.users.push(created);
    return { ...created };
  });

  stub(Booking, 'findOne', (filter) => {
    const found = store.bookings.find((b) => store.matchesBookingFilter(b, filter)) || null;
    const hydrate = (item) =>
      item ? { ...item, event: store.events.find((e) => String(e._id) === String(item.event)) || null } : null;
    const query = {
      populated: false,
      populate() { query.populated = true; return query; },
      lean: async () => (found
        ? {
            ...found,
            ...(query.populated ? { event: store.events.find((e) => String(e._id) === String(found.event)) || null } : {}),
          }
        : null),
      then: (resolve, reject) => Promise.resolve(found ? { ...found } : null).then(resolve, reject),
    };
    return query;
  });

  stub(Booking, 'create', async (doc) => {
    if (store.bookings.some((b) => b.email === doc.email && b.idempotencyKey === doc.idempotencyKey)) {
      const err = new Error('Duplicate booking key');
      err.code = 11000;
      throw err;
    }
    const created = { _id: newObjectId(), status: 'confirmed', createdAt: new Date().toISOString(), ...doc };
    store.bookings.push(created);
    return { ...created };
  });

  stub(Booking, 'find', (filter = {}) => {
    const chain = {
      populate: () => chain,
      sort: () => ({
        lean: async () =>
          store.bookings
            .filter((b) => store.matchesBookingFilter(b, filter))
            .filter((b) => (filter.hiddenFromMyBookings?.$ne === true ? b.hiddenFromMyBookings !== true : true))
            .slice()
            .reverse()
            .map((b) => ({
              ...b,
              event: store.events.find((e) => String(e._id) === String(b.event)) || null,
            })),
      }),
    };
    return chain;
  });

  stub(Booking, 'findOneAndUpdate', async (filter, update) => {
    const found = store.bookings.find((b) => store.matchesBookingFilter(b, filter));
    if (!found) return null;
    if (update.$set) Object.assign(found, update.$set);
    return { ...found };
  });

  stub(Booking, 'updateOne', async (filter, update) => {
    const found = store.bookings.find((b) => store.matchesBookingFilter(b, filter));
    if (!found) return { modifiedCount: 0 };
    if (update.$set) Object.assign(found, update.$set);
    return { modifiedCount: 1 };
  });

  stub(Enquiry, 'create', async (doc) => {
    const created = { _id: newObjectId(), ...doc };
    store.enquiries.push(created);
    return created;
  });

  await seedEvents();

  // Seed one regular user with a password hash to verify role enforcement.
  store.users.push({
    _id: newObjectId(),
    name: 'Aarav Sharma',
    email: 'aarav@example.in',
    passwordHash: await bcrypt.hash('UserPass123!', 10),
    role: 'user',
    emailVerified: true,
  });

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  for (const [obj, key, orig] of originals.reverse()) {
    obj[key] = orig;
  }
  if (readyStateDescriptor) {
    Object.defineProperty(mongoose.connection, 'readyState', readyStateDescriptor);
  } else {
    delete mongoose.connection.readyState;
  }
  if (server) {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('health, seedEvents, GET /api/events and GET /api/events/:id work', async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', database: 'connected' });

  const listRes = await fetch(`${baseUrl}/api/events`);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.events.length, SEED_EVENTS.length);
  assert.equal(listData.events[0].seatsLeft, 190);

  const singleRes = await fetch(`${baseUrl}/api/events/evt-05`);
  assert.equal(singleRes.status, 200);
  const singleData = await singleRes.json();
  assert.equal(singleData.event.id, 'evt-05');
  assert.equal(singleData.event.availableSeats, 66);
});

test('direct guest event registration, validation, idempotency, overbooking, lookup, and cancellation work without login', async () => {
  store.events.push({
    _id: newObjectId(),
    id: 'evt-free',
    title: 'Free Community Open House',
    category: 'Workshops',
    date: '10 Mar 2027 · 11:00 AM',
    startDate: new Date('2027-03-10T11:00:00+05:30'),
    location: 'Kolkata',
    venue: 'Gatherly Community Hall',
    price: 0,
    image: '/images/india-workshop.jpg',
    description: 'A free community meetup.',
    host: 'Gatherly India',
    popularityScore: 50,
    totalCapacity: 20,
    bookedSeats: 0,
    reservedSeats: 0,
    published: true,
  });

  const badRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ eventId: 'evt-free', fullName: 'A', email: 'bad', mobileNumber: '123', quantity: 2 }),
  });
  assert.equal(badRes.status, 400);

  // Paid events cannot be confirmed without completing the payment step.
  const paidDirectRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      eventId: 'evt-05',
      fullName: 'Rohan Kulkarni',
      email: 'rohan@example.in',
      mobileNumber: '9876543210',
      quantity: 1,
    }),
  });
  assert.equal(paidDirectRes.status, 402);
  assert.equal((await paidDirectRes.json()).code, 'PAYMENT_REQUIRED');

  const idemKey = crypto.randomUUID();
  const bookRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': idemKey },
    body: JSON.stringify({
      eventId: 'evt-free',
      fullName: 'Rohan Kulkarni',
      email: 'rohan@example.in',
      mobileNumber: '9876543210',
      quantity: 10,
    }),
  });
  assert.equal(bookRes.status, 201);
  const bookData = await bookRes.json();
  assert.equal(bookData.availableSeats, 10);
  assert.equal(bookData.booking.fullName, 'Rohan Kulkarni');
  assert.match(bookData.booking.bookingRef, /^GI-/);
  assert.match(bookData.booking.registrationId, /^REG-/);
  assert.equal(bookData.booking.paymentStatus, 'not_required');
  assert.equal(bookData.booking.totalAmount, 0);

  // Duplicate retry does not double-book.
  const retryRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': idemKey },
    body: JSON.stringify({
      eventId: 'evt-free',
      fullName: 'Rohan Kulkarni',
      email: 'rohan@example.in',
      mobileNumber: '9876543210',
      quantity: 10,
    }),
  });
  assert.equal(retryRes.status, 200);
  assert.equal((await retryRes.json()).availableSeats, 10);

  // Overbooking rejected.
  const overbookRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      eventId: 'evt-free',
      fullName: 'Meera Iyer',
      email: 'meera@example.in',
      mobileNumber: '+91 98765 00001',
      quantity: 11,
    }),
  });
  assert.equal(overbookRes.status, 409);

  // Lookup with wrong email fails; matching ref + email succeeds.
  const wrongLookup = await fetch(`${baseUrl}/api/bookings/lookup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bookingRef: bookData.booking.bookingRef, email: 'other@example.in' }),
  });
  assert.equal(wrongLookup.status, 404);

  const okLookup = await fetch(`${baseUrl}/api/bookings/lookup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bookingRef: bookData.booking.bookingRef, email: 'rohan@example.in' }),
  });
  assert.equal(okLookup.status, 200);
  const lookupData = await okLookup.json();
  assert.equal(lookupData.booking.quantity, 10);
  assert.match(lookupData.booking.registrationId, /^REG-/);
  assert.equal(lookupData.booking.paymentStatus, 'not_required');

  const ticketRes = await fetch(`${baseUrl}/api/bookings/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bookingRef: bookData.booking.bookingRef, email: 'rohan@example.in' }),
  });
  assert.equal(ticketRes.status, 200);
  assert.match(ticketRes.headers.get('content-type') || '', /application\/pdf/);
  const ticketBytes = Buffer.from(await ticketRes.arrayBuffer());
  assert.equal(ticketBytes.subarray(0, 4).toString(), '%PDF');

  // Guest cancel restores seats; second cancel returns 404.
  const cancelRes = await fetch(`${baseUrl}/api/bookings/cancel`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bookingRef: bookData.booking.bookingRef, email: 'rohan@example.in' }),
  });
  assert.equal(cancelRes.status, 200);
  const cancelData = await cancelRes.json();
  assert.equal(cancelData.booking.status, 'cancelled');
  assert.equal(cancelData.availableSeats, 20);

  const secondCancel = await fetch(`${baseUrl}/api/bookings/cancel`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bookingRef: bookData.booking.bookingRef, email: 'rohan@example.in' }),
  });
  assert.equal(secondCancel.status, 409);
  const secondCancelData = await secondCancel.json();
  assert.equal(secondCancelData.code, 'ALREADY_CANCELLED');
});

test('auth and protected manager/admin endpoints enforce roles and return registrations', async () => {
  // Unauthenticated admin access blocked with 401.
  const unauthAdmin = await fetch(`${baseUrl}/api/admin/registrations`);
  assert.equal(unauthAdmin.status, 401);

  // Wrong manager password rejected with 401.
  const badMgrLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'manager@gatherly.test', password: 'WrongPassword!' }),
  });
  assert.equal(badMgrLogin.status, 401);

  // Regular user sign-in succeeds with the member role.
  const nonAdminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'aarav@example.in', password: 'UserPass123!' }),
  });
  assert.equal(nonAdminLogin.status, 200);
  assert.equal((await nonAdminLogin.json()).user.role, 'user');

  // Regular user session blocked from admin route with 403.
  const regularUser = store.users.find((u) => u.email === 'aarav@example.in');
  const regularToken = jwt.sign(
    { sub: regularUser._id.toString(), email: regularUser.email },
    process.env.JWT_SECRET,
    { expiresIn: '1h', issuer: 'gatherly-api', audience: 'gatherly-client' }
  );
  const forbiddenAdmin = await fetch(`${baseUrl}/api/admin/registrations`, {
    headers: { cookie: `gatherly_session=${regularToken}` },
  });
  assert.equal(forbiddenAdmin.status, 403);

  // Authorized Event Manager email/password sign-in succeeds and sets session cookie.
  const mgrLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'manager@gatherly.test', password: 'ManagerPass123!' }),
  });
  assert.equal(mgrLogin.status, 200);
  const mgrData = await mgrLogin.json();
  assert.equal(mgrData.user.role, 'admin');
  const mgrCookie = mgrLogin.headers.get('set-cookie').split(';')[0];

  const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie: mgrCookie } });
  assert.equal(meRes.status, 200);
  assert.equal((await meRes.json()).user.email, 'manager@gatherly.test');

  const adminList = await fetch(`${baseUrl}/api/admin/registrations?eventId=evt-free`, {
    headers: { cookie: mgrCookie },
  });
  assert.equal(adminList.status, 200);
  const adminData = await adminList.json();
  assert.equal(adminData.registrations.length, 1);
  assert.equal(adminData.registrations[0].mobileNumber, '9876543210');
  assert.match(adminData.registrations[0].registrationId, /^REG-/);
  assert.equal(adminData.registrations[0].paymentStatus, 'not_required');
  assert.equal(adminData.summary.totalAvailableSeats > 0, true);

  const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { cookie: mgrCookie },
  });
  assert.equal(logoutRes.status, 200);
});

test('POST /api/contact validates optional phone and records enquiries', async () => {
  const badPhone = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Priya Nair',
      email: 'priya@example.in',
      phone: '123',
      subject: 'Group tickets',
      message: 'We would like to book tickets for our college club.',
    }),
  });
  assert.equal(badPhone.status, 400);

  const okRes = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Priya Nair',
      email: 'priya@example.in',
      phone: '+91 98765 43210',
      subject: 'Group tickets',
      message: 'We would like to book tickets for our college club.',
    }),
  });
  assert.equal(okRes.status, 201);
  assert.equal(store.enquiries.length, 1);
  assert.equal(store.enquiries[0].phone, '+919876543210');
});
