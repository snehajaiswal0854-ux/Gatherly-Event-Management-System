import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import app from '../src/app.js';
import Event from '../src/models/Event.js';
import Booking from '../src/models/Booking.js';
import CheckoutSession from '../src/models/CheckoutSession.js';
import Payment from '../src/models/Payment.js';
import User from '../src/models/User.js';
import { expirePendingCheckouts } from '../src/services/payments/checkoutService.js';

const newObjectId = () => new mongoose.Types.ObjectId().toString();
const DAY_MS = 24 * 60 * 60 * 1000;

let store;
let server;
let baseUrl;
let readyStateDescriptor;
const originals = [];

const stub = (obj, key, fn) => {
  originals.push([obj, key, obj[key]]);
  obj[key] = fn;
};

const getPath = (obj, path) => path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), obj);

function matches(doc, filter = {}) {
  if (!doc) return false;
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$expr') continue;
    if (key === '$or') {
      if (!cond.some((clause) => matches(doc, clause))) return false;
      continue;
    }
    const value = getPath(doc, key);
    if (cond instanceof RegExp) {
      if (!cond.test(String(value ?? ''))) return false;
      continue;
    }
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if (Object.prototype.hasOwnProperty.call(cond, '$exists')) {
        if ((value !== undefined) !== cond.$exists) return false;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(cond, '$ne')) {
        if (String(value) === String(cond.$ne)) return false;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(cond, '$gte')) {
        if (typeof value !== 'number' || value < cond.$gte) return false;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(cond, '$lte')) {
        if (value === undefined) return false;
        const left = value instanceof Date ? value.getTime() : Number(value);
        const right = cond.$lte instanceof Date ? cond.$lte.getTime() : Number(cond.$lte);
        if (left > right) return false;
        continue;
      }
    }
    if (cond instanceof Date) {
      if (new Date(value).getTime() !== cond.getTime()) return false;
      continue;
    }
    if (String(value) !== String(cond)) return false;
  }
  return true;
}

function evalExpr(doc, expr) {
  if (typeof expr === 'number') return expr;
  if (typeof expr === 'string') {
    if (!expr.startsWith('$')) return Number(expr);
    const value = getPath(doc, expr.slice(1));
    return Number(value ?? 0);
  }
  if (expr && typeof expr === 'object') {
    if (expr.$ifNull) return evalExpr(doc, expr.$ifNull[0]) ?? evalExpr(doc, expr.$ifNull[1]);
    if (expr.$add) return expr.$add.reduce((sum, part) => sum + evalExpr(doc, part), 0);
  }
  return 0;
}

function matchesExpr(doc, expr) {
  if (!expr) return true;
  if (expr.$lte) return evalExpr(doc, expr.$lte[0]) <= evalExpr(doc, expr.$lte[1]);
  return true;
}

function applySortLimit(list, sortSpec, limitN) {
  let result = [...list];
  if (sortSpec) {
    const [[key, direction]] = Object.entries(sortSpec);
    result.sort((a, b) => {
      const av = a[key] instanceof Date ? a[key].getTime() : a[key];
      const bv = b[key] instanceof Date ? b[key].getTime() : b[key];
      if (av > bv) return direction < 0 ? -1 : 1;
      if (av < bv) return direction < 0 ? 1 : -1;
      return 0;
    });
  }
  if (limitN) result = result.slice(0, limitN);
  return result;
}

function hydrate(doc, pop = false) {
  if (!doc) return null;
  const copy = { ...doc };
  if (Array.isArray(copy.refunds)) copy.refunds = copy.refunds.map((refund) => ({ ...refund }));
  if (pop && copy.event !== undefined && typeof copy.event === 'string') {
    copy.event = store.events.find((event) => String(event._id) === String(copy.event)) || null;
  }
  return copy;
}

function hydrateUser(doc) {
  if (!doc) return null;
  const copy = { ...doc };
  copy.save = async function save() {
    const target = store.users.find((user) => String(user._id) === String(doc._id));
    if (target) {
      Object.assign(target, this);
      delete target.save;
    }
    return this;
  };
  return copy;
}

function makeQuery(resolver) {
  const options = { pop: false, sortSpec: null, limitN: null };
  const run = () => Promise.resolve().then(() => resolver(options));
  const query = {
    populate() { options.pop = true; return query; },
    sort(spec) { options.sortSpec = spec; return query; },
    limit(n) { options.limitN = n; return query; },
    select() { return query; },
    lean() { return run(); },
    then(resolve, reject) { return run().then(resolve, reject); },
    catch(reject) { return run().catch(reject); },
    finally(fn) { return run().finally(fn); },
  };
  return query;
}

function applyUpdate(doc, update) {
  if (update.$set) {
    for (const [key, value] of Object.entries(update.$set)) {
      doc[key] = Array.isArray(value) ? value.map((item) => (item && typeof item === 'object' ? { ...item } : item)) : value;
    }
  }
  if (update.$unset) {
    for (const key of Object.keys(update.$unset)) delete doc[key];
  }
  if (update.$inc) {
    for (const [key, value] of Object.entries(update.$inc)) {
      doc[key] = Number(doc[key] || 0) + value;
    }
  }
  if (update.$push) {
    for (const [key, value] of Object.entries(update.$push)) {
      if (!Array.isArray(doc[key])) doc[key] = [];
      doc[key].push({ ...value });
    }
  }
  doc.updatedAt = new Date();
}

function duplicateKeyError(message = 'Duplicate key') {
  const error = new Error(message);
  error.code = 11000;
  return error;
}

before(async () => {
  process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
  process.env.JWT_SECRET = 'test-secret-key-at-least-thirty-two-characters-long';
  process.env.ADMIN_EMAIL = 'manager@gatherly.test';
  process.env.ADMIN_PASSWORD = 'ManagerPass123!';
  process.env.ADMIN_NAME = 'Manager Admin';
  process.env.CHECKOUT_HOLD_MINUTES = '10';
  process.env.REFUND_POLICY_DAYS = '7';

  store = { events: [], bookings: [], checkouts: [], payments: [], users: [] };
  readyStateDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });

  stub(Event, 'findOne', (filter = {}) => makeQuery(() => {
    const found = store.events.find((event) => matches(event, filter) && matchesExpr(event, filter.$expr));
    return hydrate(found);
  }));

  stub(Event, 'findById', (id) => makeQuery(() => hydrate(store.events.find((event) => String(event._id) === String(id)))));

  stub(Event, 'find', (filter = {}) => makeQuery(({ sortSpec, limitN }) => {
    const list = store.events.filter((event) => matches(event, filter)).map((event) => hydrate(event));
    return applySortLimit(list, sortSpec, limitN);
  }));

  stub(Event, 'exists', async (filter) => {
    const found = store.events.find((event) => matches(event, filter));
    return found ? { _id: found._id } : null;
  });

  stub(Event, 'create', async (doc) => {
    if (doc.id && store.events.some((event) => event.id === doc.id)) throw duplicateKeyError('Duplicate event id');
    const created = {
      _id: newObjectId(),
      bookedSeats: 0,
      reservedSeats: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...doc,
    };
    store.events.push(created);
    return hydrate(created);
  });

  stub(Event, 'findOneAndUpdate', (filter, update, options = {}) => makeQuery(() => {
    const found = store.events.find((event) => matches(event, filter) && matchesExpr(event, filter.$expr));
    if (!found) return null;
    applyUpdate(found, update);
    return options.new === false ? null : hydrate(found);
  }));

  stub(Event, 'updateOne', async (filter, update) => {
    const found = store.events.find((event) => matches(event, filter));
    if (!found) return { modifiedCount: 0 };
    applyUpdate(found, update);
    return { modifiedCount: 1 };
  });

  stub(Booking, 'findOne', (filter = {}) => makeQuery(({ pop }) => hydrate(store.bookings.find((booking) => matches(booking, filter)), pop)));

  stub(Booking, 'findById', (id) => makeQuery(({ pop }) => hydrate(store.bookings.find((booking) => String(booking._id) === String(id)), pop)));

  stub(Booking, 'find', (filter = {}) => makeQuery(({ pop, sortSpec, limitN }) => {
    const list = store.bookings.filter((booking) => matches(booking, filter)).map((booking) => hydrate(booking, pop));
    return applySortLimit(list, sortSpec, limitN);
  }));

  stub(Booking, 'create', async (doc) => {
    const duplicate = store.bookings.some((booking) => (
      booking.bookingRef === doc.bookingRef
      || (doc.registrationId && booking.registrationId === doc.registrationId)
      || (doc.checkoutSession && String(booking.checkoutSession) === String(doc.checkoutSession))
      || (booking.email === doc.email && booking.idempotencyKey === doc.idempotencyKey)
    ));
    if (duplicate) throw duplicateKeyError('Duplicate booking');
    const created = {
      _id: newObjectId(),
      status: 'confirmed',
      createdAt: new Date(),
      updatedAt: new Date(),
      ...doc,
    };
    store.bookings.push(created);
    return hydrate(created);
  });

  stub(Booking, 'findOneAndUpdate', (filter, update, options = {}) => makeQuery(({ pop }) => {
    const found = store.bookings.find((booking) => matches(booking, filter));
    if (!found) return null;
    applyUpdate(found, update);
    return options.new ? hydrate(found, pop) : null;
  }));

  stub(Booking, 'updateOne', async (filter, update) => {
    const found = store.bookings.find((booking) => matches(booking, filter));
    if (!found) return { modifiedCount: 0 };
    applyUpdate(found, update);
    return { modifiedCount: 1 };
  });

  stub(CheckoutSession, 'findOne', (filter = {}) => makeQuery(() => hydrate(store.checkouts.find((checkout) => matches(checkout, filter)))));

  stub(CheckoutSession, 'findById', (id) => makeQuery(() => hydrate(store.checkouts.find((checkout) => String(checkout._id) === String(id)))));

  stub(CheckoutSession, 'find', (filter = {}) => makeQuery(({ sortSpec, limitN }) => {
    const list = store.checkouts.filter((checkout) => matches(checkout, filter)).map((checkout) => hydrate(checkout));
    return applySortLimit(list, sortSpec, limitN);
  }));

  stub(CheckoutSession, 'create', async (doc) => {
    const duplicate = store.checkouts.some((checkout) => (
      checkout.checkoutRef === doc.checkoutRef
      || (checkout.email === doc.email && checkout.idempotencyKey === doc.idempotencyKey)
      || (doc.razorpayOrderId && checkout.razorpayOrderId === doc.razorpayOrderId)
      || (doc.status === 'pending' && checkout.status === 'pending' && checkout.email === doc.email && String(checkout.event) === String(doc.event))
    ));
    if (duplicate) throw duplicateKeyError('Duplicate checkout');
    const created = { _id: newObjectId(), createdAt: new Date(), updatedAt: new Date(), ...doc };
    store.checkouts.push(created);
    return hydrate(created);
  });

  stub(CheckoutSession, 'findOneAndUpdate', (filter, update, options = {}) => makeQuery(() => {
    const found = store.checkouts.find((checkout) => matches(checkout, filter));
    if (!found) return null;
    applyUpdate(found, update);
    return options.new ? hydrate(found) : null;
  }));

  stub(CheckoutSession, 'updateOne', async (filter, update) => {
    const found = store.checkouts.find((checkout) => matches(checkout, filter));
    if (!found) return { modifiedCount: 0 };
    applyUpdate(found, update);
    return { modifiedCount: 1 };
  });

  stub(Payment, 'create', async (doc) => {
    if (store.payments.some((payment) => payment.razorpayOrderId === doc.razorpayOrderId)) {
      throw duplicateKeyError('Duplicate payment order');
    }
    const created = {
      _id: newObjectId(),
      currency: 'INR',
      method: '',
      mode: 'simulated',
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
      ...doc,
      refunds: [],
    };
    store.payments.push(created);
    return hydrate(created);
  });

  stub(Payment, 'findOne', (filter = {}) => makeQuery(({ pop }) => hydrate(store.payments.find((payment) => matches(payment, filter)), pop)));

  stub(Payment, 'findById', (id) => makeQuery(({ pop }) => hydrate(store.payments.find((payment) => String(payment._id) === String(id)), pop)));

  stub(Payment, 'find', (filter = {}) => makeQuery(({ pop, sortSpec, limitN }) => {
    const list = store.payments.filter((payment) => matches(payment, filter)).map((payment) => hydrate(payment, pop));
    return applySortLimit(list, sortSpec, limitN);
  }));

  stub(Payment, 'updateOne', async (filter, update) => {
    const found = store.payments.find((payment) => matches(payment, filter));
    if (!found) return { modifiedCount: 0 };
    applyUpdate(found, update);
    return { modifiedCount: 1 };
  });

  stub(Payment, 'findOneAndUpdate', (filter, update, options = {}) => makeQuery(() => {
    let found = store.payments.find((payment) => matches(payment, filter));
    if (!found && options.upsert) {
      found = {
        _id: newObjectId(),
        refunds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
        ...filter,
      };
      store.payments.push(found);
    }
    if (!found) return null;
    applyUpdate(found, update);
    return options.new ? hydrate(found) : null;
  }));

  stub(User, 'findOne', (filter = {}) => makeQuery(() => hydrateUser(store.users.find((user) => matches(user, filter)))));

  stub(User, 'findById', (id) => makeQuery(() => hydrateUser(store.users.find((user) => String(user._id) === String(id)))));

  stub(User, 'create', async (doc) => {
    if (store.users.some((user) => user.email === doc.email)) throw duplicateKeyError('Duplicate user');
    const created = {
      _id: newObjectId(),
      role: 'user',
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...doc,
    };
    store.users.push(created);
    return hydrate(created);
  });

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  store.events = [
    {
      _id: newObjectId(), id: 'evt-paid', title: 'Paid Music Night', category: 'Music & Concerts',
      date: '20 Mar 2027 · 7:00 PM', startDate: new Date('2027-03-20T19:00:00+05:30'),
      location: 'Kolkata', venue: 'Music Hall', price: 499, image: '/images/india-music-concert.jpg',
      description: 'Paid test event.', host: 'Gatherly Live', popularityScore: 90,
      totalCapacity: 10, bookedSeats: 0, reservedSeats: 0, published: true,
    },
    {
      _id: newObjectId(), id: 'evt-small', title: 'Small Paid Workshop', category: 'Workshops',
      date: '22 Mar 2027 · 11:00 AM', startDate: new Date('2027-03-22T11:00:00+05:30'),
      location: 'Pune', venue: 'Studio Hall', price: 100, image: '/images/india-workshop.jpg',
      description: 'Small paid test event.', host: 'Gatherly Workshops', popularityScore: 70,
      totalCapacity: 5, bookedSeats: 0, reservedSeats: 0, published: true,
    },
    {
      _id: newObjectId(), id: 'evt-free', title: 'Free Open House', category: 'Workshops',
      date: '23 Mar 2027 · 11:00 AM', startDate: new Date('2027-03-23T11:00:00+05:30'),
      location: 'Delhi', venue: 'Community Hall', price: 0, image: '/images/india-workshop.jpg',
      description: 'Free test event.', host: 'Gatherly India', popularityScore: 60,
      totalCapacity: 20, bookedSeats: 0, reservedSeats: 0, published: true,
    },
  ];
  store.bookings = [];
  store.checkouts = [];
  store.payments = [];
  store.users = [];
});

after(async () => {
  for (const [obj, key, original] of originals.reverse()) {
    obj[key] = original;
  }
  if (readyStateDescriptor) {
    Object.defineProperty(mongoose.connection, 'readyState', readyStateDescriptor);
  } else {
    delete mongoose.connection.readyState;
  }
  if (server) await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});

const eventByKey = (eventKey) => store.events.find((event) => event.id === eventKey);

async function postJson(path, body, headers = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { response, data };
}

async function startCheckout(eventKey, {
  email = 'buyer@example.in',
  quantity = 2,
  key = crypto.randomUUID(),
  fullName = 'Test Buyer',
  mobileNumber = '9876543210',
  cookie = '',
} = {}) {
  const headers = { 'Idempotency-Key': key };
  if (cookie) headers.cookie = cookie;
  const { response, data } = await postJson('/api/payments/checkout', {
    eventId: eventKey,
    fullName,
    email,
    mobileNumber,
    quantity,
  }, headers);
  return { response, data, key, email };
}

async function paySimulated(checkoutRef, email, {
  paymentMethod = 'upi',
  paymentDetails = { upiId: 'buyer@upi' },
} = {}) {
  return postJson('/api/payments/confirm', {
    checkoutRef,
    email,
    paymentMethod,
    paymentDetails,
  });
}

async function getAdminCookie() {
  const login = await postJson('/api/auth/login', {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  assert.equal(login.response.status, 200);
  return login.response.headers.get('set-cookie').split(';')[0];
}

test('simulated payment flow reserves seats, validates method, confirms once, and generates a successful booking and ticket', async () => {
  const event = eventByKey('evt-paid');
  const key = crypto.randomUUID();
  const first = await startCheckout('evt-paid', { quantity: 2, key });
  assert.equal(first.response.status, 201);
  const checkout = first.data.checkout;
  assert.equal(first.data.simulated, true);
  assert.equal(checkout.simulated, true);
  assert.equal(checkout.amount, 99800);
  assert.match(checkout.orderId, /^ORD-/);
  assert.deepEqual(checkout.paymentMethods, ['upi', 'card', 'netbanking']);
  assert.equal('demoNotice' in checkout, false);
  assert.equal(event.reservedSeats, 2);
  assert.equal(event.bookedSeats, 0);
  assert.equal(first.data.availableSeats, 8);

  const reused = await startCheckout('evt-paid', { quantity: 2, key });
  assert.equal(reused.response.status, 200);
  assert.equal(reused.data.reused, true);
  assert.equal(reused.data.checkout.checkoutRef, checkout.checkoutRef);
  assert.equal(store.checkouts.length, 1);
  assert.equal(event.reservedSeats, 2);

  const statusRes = await fetch(`${baseUrl}/api/payments/status/${checkout.checkoutRef}?email=${encodeURIComponent(first.email)}`);
  assert.equal(statusRes.status, 200);
  const statusData = await statusRes.json();
  assert.equal(statusData.status, 'pending');
  assert.equal(statusData.simulated, true);

  const badMethod = await postJson('/api/payments/confirm', {
    checkoutRef: checkout.checkoutRef,
    email: first.email,
    paymentMethod: 'crypto',
    paymentDetails: {},
  });
  assert.equal(badMethod.response.status, 400);
  assert.equal(store.bookings.length, 0);
  assert.equal(event.reservedSeats, 2);

  const badCard = await postJson('/api/payments/confirm', {
    checkoutRef: checkout.checkoutRef,
    email: first.email,
    paymentMethod: 'card',
    paymentDetails: { cardHolderName: 'Test Buyer', cardNumber: '1234', expiry: '12/30', cvv: '12' },
  });
  assert.equal(badCard.response.status, 400);
  assert.equal(store.bookings.length, 0);
  assert.equal(event.reservedSeats, 2);

  const paid = await paySimulated(checkout.checkoutRef, first.email);
  assert.equal(paid.response.status, 200);
  assert.equal(paid.data.success, true);
  assert.equal(paid.data.simulated, true);
  assert.equal(paid.data.status, 'success');
  assert.match(paid.data.transactionId, /^TXN-/);
  assert.match(paid.data.message, /Payment successful/);
  const booking = paid.data.booking;
  assert.match(booking.bookingRef, /^GI-/);
  assert.match(booking.registrationId, /^REG-/);
  assert.equal(booking.status, 'confirmed');
  assert.equal(booking.paymentStatus, 'success');
  assert.equal(booking.paymentStatusLabel, 'Successful');
  assert.equal(booking.paymentMode, 'simulated');
  assert.equal(booking.paymentMethod, 'upi');
  assert.match(booking.transactionId, /^TXN-/);
  assert.equal(booking.transactionId, paid.data.transactionId);
  assert.equal(booking.simulated, true);
  assert.equal(booking.refundStatus, 'not_applicable');
  assert.equal(booking.totalAmount, 998);
  assert.equal(booking.quantity, 2);
  assert.equal(paid.data.availableSeats, 8);
  assert.equal(event.reservedSeats, 0);
  assert.equal(event.bookedSeats, 2);
  assert.equal(store.bookings.length, 1);
  assert.equal(store.payments.length, 1);
  assert.equal(store.payments[0].status, 'success');
  assert.equal(store.payments[0].method, 'upi');
  assert.equal(store.payments[0].mode, 'simulated');
  assert.match(store.payments[0].transactionId, /^TXN-/);
  assert.equal('upiId' in store.payments[0], false);
  assert.equal('cardNumber' in store.payments[0], false);
  assert.equal('cvv' in store.payments[0], false);
  assert.equal(store.checkouts[0].status, 'paid');
  assert.equal(String(store.bookings[0].payment), String(store.payments[0]._id));

  const paidAgain = await paySimulated(checkout.checkoutRef, first.email);
  assert.equal(paidAgain.response.status, 200);
  assert.equal(paidAgain.data.success, true);
  assert.equal(paidAgain.data.booking.bookingRef, booking.bookingRef);
  assert.equal(paidAgain.data.transactionId, booking.transactionId);
  assert.equal(store.bookings.length, 1);
  assert.equal(event.bookedSeats, 2);
  assert.equal(store.payments.length, 1);

  const ticketRes = await fetch(`${baseUrl}/api/bookings/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bookingRef: booking.bookingRef, email: first.email }),
  });
  assert.equal(ticketRes.status, 200);
  assert.match(ticketRes.headers.get('content-type') || '', /application\/pdf/);
  const pdf = Buffer.from(await ticketRes.arrayBuffer());
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');

  const lookup = await postJson('/api/bookings/lookup', { bookingRef: booking.bookingRef, email: first.email });
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.data.booking.paymentStatus, 'success');
  assert.equal(lookup.data.booking.paymentStatusLabel, 'Successful');
  assert.equal(lookup.data.booking.transactionId, booking.transactionId);
  assert.equal(lookup.data.booking.registrationId, booking.registrationId);
  assert.equal(lookup.data.booking.totalAmount, 998);
});

test('cancelling a paid booking restores seats once, starts one simulated refund, and manager advances it to completed', async () => {
  const adminCookie = await getAdminCookie();
  const event = eventByKey('evt-paid');
  const checkout = await startCheckout('evt-paid', { email: 'refund@example.in', quantity: 2 });
  assert.equal(checkout.response.status, 201);
  const paid = await paySimulated(checkout.data.checkout.checkoutRef, 'refund@example.in');
  assert.equal(paid.response.status, 200);
  const booking = paid.data.booking;

  const cancel = await postJson('/api/bookings/cancel', { bookingRef: booking.bookingRef, email: 'refund@example.in' });
  assert.equal(cancel.response.status, 200);
  const cancelled = cancel.data.booking;
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.bookingRef, booking.bookingRef);
  assert.equal(cancelled.registrationId, booking.registrationId);
  assert.equal(cancelled.paymentStatus, 'refund_initiated');
  assert.equal(cancelled.paymentStatusLabel, 'Refund Initiated');
  assert.equal(cancelled.refundStatus, 'refund_initiated');
  assert.equal(cancelled.refundStatusLabel, 'Refund Initiated');
  assert.equal(cancelled.refundAmount, 998);
  assert.equal(cancelled.refundPolicyDays, 7);
  assert.match(cancelled.refundTransactionId, /^REF-[A-F0-9]{10}$/);
  assert.ok(cancelled.refundInitiatedAt);
  assert.equal(cancelled.refundProcessingAt, null);
  assert.ok(cancelled.cancellationDate);
  assert.ok(cancelled.refundExpectedDate);
  assert.equal(cancelled.refund.transactionId, cancelled.refundTransactionId);
  assert.equal(cancelled.refund.method, 'upi');
  assert.ok(cancelled.refund.originalTransactionId);
  assert.equal(cancelled.refund.initiatedAt, cancelled.refundInitiatedAt);
  assert.equal(store.bookings[0].refundTransactionId, cancelled.refundTransactionId);
  assert.equal(store.payments[0].refunds[0].refundId, cancelled.refundTransactionId);
  const policyDays = Math.round((new Date(cancelled.refundExpectedDate).getTime() - new Date(cancelled.cancellationDate).getTime()) / DAY_MS);
  assert.equal(policyDays, 7);
  assert.equal(cancel.data.refund.status, 'refund_initiated');
  assert.equal(cancel.data.refund.amount, 998);
  assert.equal(cancel.data.refund.expectedRefundDate, cancelled.refundExpectedDate);
  assert.equal(cancel.data.availableSeats, 10);
  assert.equal(event.bookedSeats, 0);
  assert.equal(event.reservedSeats, 0);
  assert.equal(store.payments[0].status, 'refund_initiated');
  assert.equal(store.payments[0].refunds.length, 1);
  assert.equal(store.payments[0].refunds[0].status, 'initiated');
  assert.equal(store.payments[0].refunds[0].amount, 99800);

  const secondCancel = await postJson('/api/bookings/cancel', { bookingRef: booking.bookingRef, email: 'refund@example.in' });
  assert.equal(secondCancel.response.status, 409);
  assert.equal(secondCancel.data.code, 'ALREADY_CANCELLED');
  assert.equal(event.bookedSeats, 0);
  assert.equal(store.payments[0].refunds.length, 1);

  const advance1 = await postJson(`/api/admin/registrations/${booking.id}/refund/advance`, {}, { cookie: adminCookie });
  assert.equal(advance1.response.status, 200);
  assert.equal(advance1.data.booking.refundStatus, 'refund_processing');
  assert.equal(advance1.data.refundStatusLabel, 'Refund Processing');
  assert.equal(advance1.data.booking.paymentStatus, 'refund_processing');
  assert.ok(advance1.data.booking.refundProcessingAt);
  assert.equal(advance1.data.booking.refundInitiatedAt, cancelled.refundInitiatedAt);
  assert.equal(advance1.data.booking.refundCompletedDate, null);
  assert.equal(store.payments[0].status, 'refund_processing');
  assert.equal(store.payments[0].refunds[0].status, 'processing');

  const advance2 = await postJson(`/api/admin/registrations/${booking.id}/refund/advance`, {}, { cookie: adminCookie });
  assert.equal(advance2.response.status, 200);
  assert.equal(advance2.data.booking.refundStatus, 'refund_completed');
  assert.equal(advance2.data.refundStatusLabel, 'Refund Completed');
  assert.equal(advance2.data.booking.paymentStatus, 'refund_completed');
  assert.ok(advance2.data.booking.refundCompletedDate);
  assert.ok(advance2.data.booking.refundProcessingAt);
  assert.equal(advance2.data.booking.refundTransactionId, cancelled.refundTransactionId);
  assert.equal(store.payments[0].status, 'refund_completed');
  assert.equal(store.payments[0].refunds[0].status, 'completed');
  assert.equal(store.payments[0].refunds.length, 1);

  const advance3 = await postJson(`/api/admin/registrations/${booking.id}/refund/advance`, {}, { cookie: adminCookie });
  assert.equal(advance3.response.status, 409);
  assert.equal(store.payments[0].refunds.length, 1);

  const lookup = await postJson('/api/bookings/lookup', { bookingRef: booking.bookingRef, email: 'refund@example.in' });
  assert.equal(lookup.data.booking.status, 'cancelled');
  assert.equal(lookup.data.booking.paymentStatusLabel, 'Refund Completed');
  assert.equal(lookup.data.booking.refundStatus, 'refund_completed');
  assert.equal(lookup.data.booking.refundStatusLabel, 'Refund Completed');
  assert.equal(lookup.data.booking.refundTransactionId, cancelled.refundTransactionId);
  assert.ok(lookup.data.booking.refundInitiatedAt);
  assert.ok(lookup.data.booking.refundProcessingAt);
  assert.ok(lookup.data.booking.refundCompletedDate);
  assert.equal(lookup.data.booking.paymentMethod, 'upi');

  const paymentsRes = await fetch(`${baseUrl}/api/admin/payments`, { headers: { cookie: adminCookie } });
  const paymentsData = await paymentsRes.json();
  assert.equal(paymentsData.payments.length, 1);
  assert.equal(paymentsData.payments[0].refunds.length, 1);
  assert.equal('refundId' in paymentsData.payments[0].refunds[0], false);
  assert.equal(paymentsData.payments[0].simulated, true);
});

test('checkout cancellation, expiry, and overbooking prevent seat loss or double booking', async () => {
  const small = eventByKey('evt-small');
  const first = await startCheckout('evt-small', { email: 'a@example.in', quantity: 4 });
  assert.equal(first.response.status, 201);
  assert.equal(first.data.availableSeats, 1);
  assert.equal(small.reservedSeats, 4);

  const tooMany = await startCheckout('evt-small', { email: 'b@example.in', quantity: 2 });
  assert.equal(tooMany.response.status, 409);
  assert.equal(tooMany.data.code, 'INSUFFICIENT_SEATS');
  assert.equal(small.reservedSeats, 4);
  assert.equal(store.bookings.length, 0);

  const cancel = await postJson('/api/payments/cancel', {
    checkoutRef: first.data.checkout.checkoutRef,
    email: first.email,
  });
  assert.equal(cancel.response.status, 200);
  assert.equal(cancel.data.status, 'cancelled');
  assert.equal(cancel.data.availableSeats, 5);
  assert.equal(small.reservedSeats, 0);
  assert.equal(store.checkouts[0].status, 'cancelled');
  assert.equal(store.payments[0].status, 'failed');

  const cancelAgain = await postJson('/api/payments/cancel', {
    checkoutRef: first.data.checkout.checkoutRef,
    email: first.email,
  });
  assert.equal(cancelAgain.response.status, 200);
  assert.equal(cancelAgain.data.status, 'cancelled');
  assert.equal(small.reservedSeats, 0);

  const second = await startCheckout('evt-small', { email: 'c@example.in', quantity: 5 });
  assert.equal(second.response.status, 201);
  assert.equal(small.reservedSeats, 5);
  store.checkouts.find((checkout) => checkout.checkoutRef === second.data.checkout.checkoutRef).expiresAt = new Date(Date.now() - 1000);
  assert.equal(await expirePendingCheckouts(), 1);
  assert.equal(small.reservedSeats, 0);
  assert.equal(store.bookings.length, 0);
  assert.equal(store.checkouts.find((checkout) => checkout.checkoutRef === second.data.checkout.checkoutRef).status, 'expired');

  const expiredPay = await paySimulated(second.data.checkout.checkoutRef, 'c@example.in');
  assert.equal(expiredPay.response.status, 409);
  assert.equal(store.bookings.length, 0);

  const third = await startCheckout('evt-small', { email: 'd@example.in', quantity: 5 });
  assert.equal(third.response.status, 201);
  const paid = await paySimulated(third.data.checkout.checkoutRef, 'd@example.in');
  assert.equal(paid.response.status, 200);
  assert.equal(small.bookedSeats, 5);
  assert.equal(small.reservedSeats, 0);
  assert.equal(paid.data.availableSeats, 0);

  const overbook = await startCheckout('evt-small', { email: 'e@example.in', quantity: 1 });
  assert.equal(overbook.response.status, 409);
  assert.equal(overbook.data.code, 'INSUFFICIENT_SEATS');
  assert.equal(store.bookings.length, 1);
});

test('user registration/login isolates bookings by owner and stops users from cancelling another user booking', async () => {
  const registerOne = await postJson('/api/auth/register', {
    name: 'Aarav Sharma',
    email: 'aarav@example.in',
    password: 'UserPass123!',
    securityQuestion: 'What is your favourite colour?',
    securityAnswer: 'Jaipur',
  });
  assert.equal(registerOne.response.status, 201);
  assert.equal(registerOne.data.user.role, 'user');

  const duplicate = await postJson('/api/auth/register', {
    name: 'Aarav Again',
    email: 'aarav@example.in',
    password: 'UserPass123!',
    securityQuestion: 'What is your favourite colour?',
    securityAnswer: 'Jaipur',
  });
  assert.equal(duplicate.response.status, 409);

  const registerTwo = await postJson('/api/auth/register', {
    name: 'Meera Iyer',
    email: 'meera@example.in',
    password: 'UserPass123!',
    securityQuestion: 'What is your favourite colour?',
    securityAnswer: 'Pune',
  });
  assert.equal(registerTwo.response.status, 201);

  const badLogin = await postJson('/api/auth/login', { email: 'aarav@example.in', password: 'WrongPass123!' });
  assert.equal(badLogin.response.status, 401);

  const loginOne = await postJson('/api/auth/login', { email: 'aarav@example.in', password: 'UserPass123!' });
  assert.equal(loginOne.response.status, 200);
  const cookieOne = loginOne.response.headers.get('set-cookie').split(';')[0];
  const loginTwo = await postJson('/api/auth/login', { email: 'meera@example.in', password: 'UserPass123!' });
  assert.equal(loginTwo.response.status, 200);
  const cookieTwo = loginTwo.response.headers.get('set-cookie').split(';')[0];

  const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie: cookieOne } });
  assert.equal(meRes.status, 200);
  assert.equal((await meRes.json()).user.email, 'aarav@example.in');

  const checkout = await startCheckout('evt-paid', { email: 'aarav@example.in', quantity: 1, cookie: cookieOne, fullName: 'Aarav Sharma' });
  assert.equal(checkout.response.status, 201);
  const paid = await paySimulated(checkout.data.checkout.checkoutRef, 'aarav@example.in');
  assert.equal(paid.response.status, 200);
  const booking = paid.data.booking;
  assert.ok(store.bookings[0].user);

  const mineOne = await fetch(`${baseUrl}/api/bookings/mine`, { headers: { cookie: cookieOne } });
  const mineOneData = await mineOne.json();
  assert.equal(mineOneData.bookings.length, 1);
  assert.equal(mineOneData.bookings[0].bookingRef, booking.bookingRef);

  const mineTwo = await fetch(`${baseUrl}/api/bookings/mine`, { headers: { cookie: cookieTwo } });
  assert.equal((await mineTwo.json()).bookings.length, 0);

  const forbiddenAdmin = await fetch(`${baseUrl}/api/admin/events`, { headers: { cookie: cookieOne } });
  assert.equal(forbiddenAdmin.status, 403);

  const otherCancel = await fetch(`${baseUrl}/api/bookings/${booking.id}`, {
    method: 'DELETE',
    headers: { cookie: cookieTwo },
  });
  assert.equal(otherCancel.status, 404);
  assert.equal(eventByKey('evt-paid').bookedSeats, 1);
  assert.equal(store.bookings[0].status, 'confirmed');

  const ownCancel = await fetch(`${baseUrl}/api/bookings/${booking.id}`, {
    method: 'DELETE',
    headers: { cookie: cookieOne },
  });
  assert.equal(ownCancel.status, 200);
  const ownCancelData = await ownCancel.json();
  assert.equal(ownCancelData.booking.status, 'cancelled');
  assert.equal(ownCancelData.booking.paymentStatus, 'refund_initiated');
  assert.equal(ownCancelData.booking.refundStatus, 'refund_initiated');
  assert.equal(ownCancelData.booking.event.title, 'Paid Music Night');
  assert.equal(ownCancelData.booking.quantity, 1);
  assert.equal(ownCancelData.refund.status, 'refund_initiated');
  assert.ok(ownCancelData.booking.refundExpectedDate);
  assert.equal(eventByKey('evt-paid').bookedSeats, 0);
});

test('manager can create, edit, safely delete events and search/filter bookings with refund status', async () => {
  const adminCookie = await getAdminCookie();
  const create = await postJson('/api/admin/events', {
    title: 'New Demo Summit',
    category: 'Technology',
    date: '10 Apr 2027 · 10:00 AM',
    location: 'Jaipur',
    venue: 'Summit Hall',
    price: 250,
    totalCapacity: 30,
    description: 'A new event created by the manager.',
    host: 'Gatherly Tech',
    published: true,
  }, { cookie: adminCookie });
  assert.equal(create.response.status, 201);
  const created = create.data.event;
  assert.match(created.id, /^evt-/);
  assert.equal(created.availableSeats, 30);
  assert.equal(created.isPublished, true);

  const invalid = await postJson('/api/admin/events', { title: 'A' }, { cookie: adminCookie });
  assert.equal(invalid.response.status, 400);

  const publicEvents = await (await fetch(`${baseUrl}/api/events`)).json();
  assert.equal(publicEvents.events.some((event) => event.id === created.id), true);

  const checkout = await startCheckout(created.id, { email: 'summit@example.in', quantity: 2 });
  assert.equal(checkout.response.status, 201);
  const paid = await paySimulated(checkout.data.checkout.checkoutRef, 'summit@example.in');
  assert.equal(paid.response.status, 200);
  const booking = paid.data.booking;

  const shrink = await fetch(`${baseUrl}/api/admin/events/${created.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ title: 'New Demo Summit', category: 'Technology', date: '10 Apr 2027 · 10:00 AM', location: 'Jaipur', venue: 'Summit Hall', price: 250, totalCapacity: 1, description: 'Updated', host: 'Gatherly Tech' }),
  });
  assert.equal(shrink.status, 409);

  const edit = await fetch(`${baseUrl}/api/admin/events/${created.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ title: 'Updated Demo Summit', category: 'Technology', date: '10 Apr 2027 · 10:00 AM', location: 'Jaipur', venue: 'Summit Hall', price: 300, totalCapacity: 40, description: 'Updated event.', host: 'Gatherly Tech', published: true }),
  });
  assert.equal(edit.status, 200);
  const edited = await edit.json();
  assert.equal(edited.event.title, 'Updated Demo Summit');
  assert.equal(edited.event.price, 300);
  assert.equal(edited.event.availableSeats, 38);

  const search = await fetch(`${baseUrl}/api/admin/registrations?search=${encodeURIComponent(booking.bookingRef)}`, { headers: { cookie: adminCookie } });
  assert.equal(search.status, 200);
  const searchData = await search.json();
  assert.equal(searchData.registrations.length, 1);
  assert.equal(searchData.registrations[0].email, 'summit@example.in');
  assert.equal(searchData.registrations[0].paymentStatusLabel, 'Successful');
  assert.match(searchData.registrations[0].transactionId, /^TXN-/);
  assert.equal(searchData.summary.totalRegistrations, 1);

  const searchNone = await fetch(`${baseUrl}/api/admin/registrations?search=nomatch-xyz`, { headers: { cookie: adminCookie } });
  assert.equal((await searchNone.json()).registrations.length, 0);

  const cancel = await postJson(`/api/admin/registrations/${booking.id}/cancel`, {}, { cookie: adminCookie });
  assert.equal(cancel.response.status, 200);
  assert.equal(cancel.data.booking.status, 'cancelled');
  assert.equal(cancel.data.booking.refundStatus, 'refund_initiated');

  const cancelledFilter = await fetch(`${baseUrl}/api/admin/registrations?status=cancelled&eventId=${encodeURIComponent(created.id)}`, { headers: { cookie: adminCookie } });
  const cancelledData = await cancelledFilter.json();
  assert.equal(cancelledData.registrations.length, 1);
  assert.equal(cancelledData.registrations[0].status, 'cancelled');
  assert.equal(cancelledData.registrations[0].refundStatusLabel, 'Refund Initiated');

  const removeRes = await fetch(`${baseUrl}/api/admin/events/${created.id}`, {
    method: 'DELETE',
    headers: { cookie: adminCookie },
  });
  assert.equal(removeRes.status, 200);
  const remove = await removeRes.json();
  assert.equal(remove.event.isArchived, true);
  assert.equal(eventByKey('evt-paid').deletedAt, undefined);

  const publicAfterDelete = await (await fetch(`${baseUrl}/api/events`)).json();
  assert.equal(publicAfterDelete.events.some((event) => event.id === created.id), false);

  const adminEvents = await (await fetch(`${baseUrl}/api/admin/events`, { headers: { cookie: adminCookie } })).json();
  const archived = adminEvents.events.find((event) => event.id === created.id);
  assert.equal(archived.isArchived, true);
  assert.equal(archived.isPublished, false);

  const editArchived = await fetch(`${baseUrl}/api/admin/events/${created.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ title: 'Cannot Edit', category: 'Technology', date: '10 Apr 2027', location: 'Jaipur', venue: 'Summit Hall', price: 300, totalCapacity: 40 }),
  });
  assert.equal(editArchived.status, 409);

  const lookup = await postJson('/api/bookings/lookup', { bookingRef: booking.bookingRef, email: 'summit@example.in' });
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.data.booking.bookingRef, booking.bookingRef);
  assert.equal(lookup.data.booking.event.title, 'Updated Demo Summit');
});

test('legacy and free bookings keep their records and get non-refundable statuses on cancellation', async () => {
  const event = eventByKey('evt-paid');
  event.bookedSeats = 2;
  const legacy = {
    _id: newObjectId(),
    event: event._id,
    fullName: 'Legacy Customer',
    email: 'legacy@example.in',
    mobileNumber: '9876500000',
    quantity: 2,
    status: 'confirmed',
    bookingRef: 'GI-ABCDEF123456',
    idempotencyKey: 'legacy-idempotency-key-123',
    createdAt: new Date(),
  };
  store.bookings.push(legacy);

  const lookup = await postJson('/api/bookings/lookup', { bookingRef: legacy.bookingRef, email: legacy.email });
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.data.booking.bookingRef, 'GI-ABCDEF123456');
  assert.equal(lookup.data.booking.registrationId, 'REG-ABCDEF123456');
  assert.equal(lookup.data.booking.paymentStatus, 'legacy_unpaid');
  assert.equal(lookup.data.booking.isLegacyBooking, true);
  assert.equal(lookup.data.booking.totalAmount, 998);
  assert.equal(legacy.paymentStatus, undefined);
  assert.equal(legacy.status, 'confirmed');

  const cancelLegacy = await postJson('/api/bookings/cancel', { bookingRef: legacy.bookingRef, email: legacy.email });
  assert.equal(cancelLegacy.response.status, 200);
  assert.equal(cancelLegacy.data.booking.status, 'cancelled');
  assert.equal(cancelLegacy.data.booking.paymentStatus, 'legacy_unpaid');
  assert.equal(cancelLegacy.data.booking.refundStatus, 'refund_not_eligible');
  assert.equal(cancelLegacy.data.booking.refundStatusLabel, 'Refund Not Eligible');
  assert.match(cancelLegacy.data.booking.refundReason, /before the simulated payment system/i);
  assert.equal(cancelLegacy.data.refund.status, 'refund_not_eligible');
  assert.match(cancelLegacy.data.refund.reason, /no refundable payment/i);
  assert.equal(cancelLegacy.data.refund.amount, 0);
  assert.equal(cancelLegacy.data.availableSeats, 10);
  assert.equal(event.bookedSeats, 0);
  assert.equal(store.payments.length, 0);

  const secondLegacyCancel = await postJson('/api/bookings/cancel', { bookingRef: legacy.bookingRef, email: legacy.email });
  assert.equal(secondLegacyCancel.response.status, 409);
  assert.equal(event.bookedSeats, 0);

  const freeKey = crypto.randomUUID();
  const free = await postJson('/api/bookings', {
    eventId: 'evt-free',
    fullName: 'Free Guest',
    email: 'free@example.in',
    mobileNumber: '9876543211',
    quantity: 2,
  }, { 'Idempotency-Key': freeKey });
  assert.equal(free.response.status, 201);
  assert.equal(free.data.booking.paymentStatus, 'not_required');
  assert.equal(free.data.availableSeats, 18);

  const cancelFree = await postJson('/api/bookings/cancel', { bookingRef: free.data.booking.bookingRef, email: 'free@example.in' });
  assert.equal(cancelFree.response.status, 200);
  assert.equal(cancelFree.data.booking.status, 'cancelled');
  assert.equal(cancelFree.data.booking.paymentStatus, 'not_required');
  assert.equal(cancelFree.data.booking.refundStatus, 'not_applicable');
  assert.equal(cancelFree.data.booking.refundStatusLabel, 'Refund Not Applicable – Payment Not Completed');
  assert.match(cancelFree.data.booking.refundReason, /refund is not applicable/i);
  assert.equal(cancelFree.data.refund.status, 'not_applicable');
  assert.match(cancelFree.data.refund.reason, /not completed/i);
  assert.equal(cancelFree.data.availableSeats, 20);
});

test('cancellation after 24 hours is blocked on the backend and keeps booking and seats unchanged', async () => {
  const event = eventByKey('evt-paid');
  const checkout = await startCheckout('evt-paid', { email: 'expired@example.in', quantity: 2 });
  assert.equal(checkout.response.status, 201);
  const paid = await paySimulated(checkout.data.checkout.checkoutRef, 'expired@example.in');
  assert.equal(paid.response.status, 200);
  const booking = paid.data.booking;
  assert.equal(event.bookedSeats, 2);
  assert.equal(booking.canCancel, true);
  assert.ok(booking.cancellationDeadline);
  assert.equal(booking.cancellationWindowHours, 24);

  store.bookings[0].createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000);

  const lookup = await postJson('/api/bookings/lookup', { bookingRef: booking.bookingRef, email: 'expired@example.in' });
  assert.equal(lookup.data.booking.canCancel, false);
  assert.equal(lookup.data.booking.cancellationWindowExpired, true);

  const cancel = await postJson('/api/bookings/cancel', { bookingRef: booking.bookingRef, email: 'expired@example.in' });
  assert.equal(cancel.response.status, 403);
  assert.equal(cancel.data.code, 'CANCELLATION_WINDOW_EXPIRED');
  assert.match(cancel.data.error, /24 hours/i);
  assert.equal(event.bookedSeats, 2);
  assert.equal(store.bookings[0].status, 'confirmed');
  assert.equal(store.bookings[0].refundStatus, 'not_applicable');
  assert.equal(store.bookings[0].cancellationDate, undefined);
  assert.equal(store.payments[0].refunds.length, 0);
  assert.equal(store.payments[0].status, 'success');
});

test('remove from My Bookings hides only cancelled bookings for the owner and preserves records in admin and database', async () => {
  const adminCookie = await getAdminCookie();
  const event = eventByKey('evt-paid');
  const register = await postJson('/api/auth/register', {
    name: 'Remove Tester',
    email: 'remove@example.in',
    password: 'UserPass123!',
    securityQuestion: 'What is your favourite colour?',
    securityAnswer: 'Delhi',
  });
  assert.equal(register.response.status, 201);
  const login = await postJson('/api/auth/login', { email: 'remove@example.in', password: 'UserPass123!' });
  const cookie = login.response.headers.get('set-cookie').split(';')[0];

  const checkout = await startCheckout('evt-paid', {
    email: 'remove@example.in', quantity: 2, cookie, fullName: 'Remove Tester',
  });
  assert.equal(checkout.response.status, 201);
  const paid = await paySimulated(checkout.data.checkout.checkoutRef, 'remove@example.in');
  assert.equal(paid.response.status, 200);
  const booking = paid.data.booking;

  const removeActive = await fetch(`${baseUrl}/api/bookings/${booking.id}/remove`, {
    method: 'PATCH', headers: { cookie },
  });
  assert.equal(removeActive.status, 409);
  assert.equal(removeActive.headers.get('content-type').includes('application/json'), true);
  const removeActiveData = await removeActive.json();
  assert.match(removeActiveData.error, /Only cancelled bookings/i);

  const cancel = await fetch(`${baseUrl}/api/bookings/${booking.id}`, { method: 'DELETE', headers: { cookie } });
  assert.equal(cancel.status, 200);
  const cancelled = await cancel.json();
  assert.equal(cancelled.booking.status, 'cancelled');
  assert.equal(cancelled.booking.refundStatus, 'refund_initiated');
  assert.equal(cancelled.booking.refundExpectedDate !== null, true);
  assert.equal(event.bookedSeats, 0);

  // Refresh check: /mine returns the persisted cancellation and refund status.
  const mineAfterCancel = await (await fetch(`${baseUrl}/api/bookings/mine`, { headers: { cookie } })).json();
  assert.equal(mineAfterCancel.bookings.length, 1);
  assert.equal(mineAfterCancel.bookings[0].status, 'cancelled');
  assert.equal(mineAfterCancel.bookings[0].refundStatus, 'refund_initiated');
  assert.equal(mineAfterCancel.bookings[0].refundAmount, 998);
  assert.equal(mineAfterCancel.bookings[0].registrationId, booking.registrationId);
  assert.match(mineAfterCancel.bookings[0].refundTransactionId, /^REF-/);
  assert.ok(mineAfterCancel.bookings[0].refundInitiatedAt);
  assert.equal(mineAfterCancel.bookings[0].refundProcessingAt, null);
  assert.equal(mineAfterCancel.bookings[0].paymentMethod, 'upi');
  const refundTxId = mineAfterCancel.bookings[0].refundTransactionId;

  // Advance refund and check status remains correct after another refresh.
  const advance = await postJson(`/api/admin/registrations/${booking.id}/refund/advance`, {}, { cookie: adminCookie });
  assert.equal(advance.response.status, 200);
  assert.equal(advance.data.booking.refundStatus, 'refund_processing');
  const mineAfterAdvance = await (await fetch(`${baseUrl}/api/bookings/mine`, { headers: { cookie } })).json();
  assert.equal(mineAfterAdvance.bookings[0].refundStatus, 'refund_processing');
  assert.equal(mineAfterAdvance.bookings[0].paymentStatus, 'refund_processing');
  assert.ok(mineAfterAdvance.bookings[0].refundProcessingAt);
  assert.equal(mineAfterAdvance.bookings[0].refundTransactionId, refundTxId);
  assert.equal(mineAfterAdvance.bookings[0].refundCompletedDate, null);

  const unauthenticatedRemove = await fetch(`${baseUrl}/api/bookings/${booking.id}/remove`, { method: 'PATCH' });
  assert.equal(unauthenticatedRemove.status, 401);

  const remove = await fetch(`${baseUrl}/api/bookings/${booking.id}/remove`, {
    method: 'PATCH', headers: { cookie },
  });
  assert.equal(remove.status, 200);
  const removeData = await remove.json();
  assert.match(removeData.message, /preserved/i);
  assert.equal(removeData.booking.hiddenFromMyBookings, true);
  assert.equal(removeData.booking.status, 'cancelled');
  assert.equal(removeData.booking.bookingRef, booking.bookingRef);
  assert.equal(removeData.booking.registrationId, booking.registrationId);
  assert.equal(removeData.booking.refundStatus, 'refund_processing');

  // Hidden from My Bookings, but still in the database and admin dashboard.
  const mineAfterRemove = await (await fetch(`${baseUrl}/api/bookings/mine`, { headers: { cookie } })).json();
  assert.equal(mineAfterRemove.bookings.length, 0);
  const stored = store.bookings.find((item) => String(item._id) === String(booking.id));
  assert.ok(stored);
  assert.equal(stored.status, 'cancelled');
  assert.equal(stored.hiddenFromMyBookings, true);
  assert.ok(stored.removedFromMyBookingsAt);
  assert.equal(stored.registrationId, booking.registrationId);
  assert.equal(stored.refundStatus, 'refund_processing');
  assert.equal(store.payments[0].refunds.length, 1);
  const adminList = await (await fetch(`${baseUrl}/api/admin/registrations`, { headers: { cookie: adminCookie } })).json();
  const adminRecord = adminList.registrations.find((item) => item.bookingRef === booking.bookingRef);
  assert.ok(adminRecord);
  assert.equal(adminRecord.status, 'cancelled');
  assert.equal(adminRecord.registrationId, booking.registrationId);
  assert.equal(adminRecord.refundStatus, 'refund_processing');
  assert.equal(adminRecord.hiddenFromMyBookings, true);
  assert.equal(adminRecord.refundTransactionId, refundTxId);
  assert.ok(adminRecord.refundInitiatedAt);
  assert.ok(adminRecord.refundProcessingAt);
  const lookup = await postJson('/api/bookings/lookup', { bookingRef: booking.bookingRef, email: 'remove@example.in' });
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.data.booking.bookingRef, booking.bookingRef);
  assert.equal(lookup.data.booking.registrationId, booking.registrationId);

  // Advance to completed and refresh: status remains correct.
  const complete = await postJson(`/api/admin/registrations/${booking.id}/refund/advance`, {}, { cookie: adminCookie });
  assert.equal(complete.response.status, 200);
  assert.equal(complete.data.booking.refundStatus, 'refund_completed');
  const adminCompleted = await (await fetch(`${baseUrl}/api/admin/registrations?search=${encodeURIComponent(booking.bookingRef)}`, { headers: { cookie: adminCookie } })).json();
  assert.equal(adminCompleted.registrations[0].refundStatusLabel, 'Refund Completed');
  assert.equal(adminCompleted.registrations[0].refundTransactionId, refundTxId);
  assert.ok(adminCompleted.registrations[0].refundCompletedDate);
  assert.equal(event.bookedSeats, 0);
});

test('restore archived booking returns it to My Bookings without changing status, seats, payment or refund', async () => {
  const adminCookie = await getAdminCookie();
  const event = eventByKey('evt-paid');
  const register = await postJson('/api/auth/register', {
    name: 'Restore Tester',
    email: 'restore@example.in',
    password: 'UserPass123!',
    securityQuestion: 'What is your favourite colour?',
    securityAnswer: 'Delhi',
  });
  assert.equal(register.response.status, 201);
  const login = await postJson('/api/auth/login', { email: 'restore@example.in', password: 'UserPass123!' });
  const cookie = login.response.headers.get('set-cookie').split(';')[0];

  const checkout = await startCheckout('evt-paid', {
    email: 'restore@example.in', quantity: 2, cookie, fullName: 'Restore Tester',
  });
  assert.equal(checkout.response.status, 201);
  const paid = await paySimulated(checkout.data.checkout.checkoutRef, 'restore@example.in');
  assert.equal(paid.response.status, 200);
  const booking = paid.data.booking;

  const cancel = await fetch(`${baseUrl}/api/bookings/${booking.id}`, { method: 'DELETE', headers: { cookie } });
  assert.equal(cancel.status, 200);
  const cancelled = await cancel.json();
  assert.equal(cancelled.booking.status, 'cancelled');

  const remove = await fetch(`${baseUrl}/api/bookings/${booking.id}/remove`, { method: 'PATCH', headers: { cookie } });
  assert.equal(remove.status, 200);
  const removeData = await remove.json();
  assert.equal(removeData.booking.hiddenFromMyBookings, true);

  const archivedBefore = await (await fetch(`${baseUrl}/api/bookings/archived`, { headers: { cookie } })).json();
  assert.equal(archivedBefore.bookings.length, 1);
  assert.equal(archivedBefore.bookings[0].bookingRef, booking.bookingRef);
  const mineBefore = await (await fetch(`${baseUrl}/api/bookings/mine`, { headers: { cookie } })).json();
  assert.equal(mineBefore.bookings.length, 0);

  const storedBefore = store.bookings.find((item) => String(item._id) === String(booking.id));
  assert.equal(storedBefore.hiddenFromMyBookings, true);
  assert.ok(storedBefore.removedFromMyBookingsAt);
  const refundStatusBefore = storedBefore.refundStatus;
  const paymentCountBefore = store.payments.length;

  const restore = await fetch(`${baseUrl}/api/bookings/${booking.id}/restore`, { method: 'PATCH', headers: { cookie } });
  assert.equal(restore.status, 200);
  const restoreData = await restore.json();
  assert.match(restoreData.message, /restored/i);
  assert.equal(restoreData.booking.hiddenFromMyBookings, false);
  assert.equal(restoreData.booking.status, 'cancelled');
  assert.equal(restoreData.booking.bookingRef, booking.bookingRef);
  assert.equal(restoreData.booking.registrationId, booking.registrationId);

  const storedAfter = store.bookings.find((item) => String(item._id) === String(booking.id));
  assert.equal(storedAfter.hiddenFromMyBookings, false);
  assert.equal(storedAfter.removedFromMyBookingsAt, null);
  assert.equal(storedAfter.status, 'cancelled');
  assert.equal(storedAfter.refundStatus, refundStatusBefore);
  assert.equal(storedAfter.bookingRef, booking.bookingRef);
  assert.equal(storedAfter.registrationId, booking.registrationId);

  const archivedAfter = await (await fetch(`${baseUrl}/api/bookings/archived`, { headers: { cookie } })).json();
  assert.equal(archivedAfter.bookings.length, 0);
  const mineAfter = await (await fetch(`${baseUrl}/api/bookings/mine`, { headers: { cookie } })).json();
  assert.equal(mineAfter.bookings.length, 1);
  assert.equal(mineAfter.bookings[0].bookingRef, booking.bookingRef);
  assert.equal(mineAfter.bookings[0].status, 'cancelled');

  assert.equal(event.bookedSeats, 0);
  assert.equal(store.payments.length, paymentCountBefore);

  const invalid = await fetch(`${baseUrl}/api/bookings/not-an-id/restore`, { method: 'PATCH', headers: { cookie } });
  assert.equal(invalid.status, 404);

  const checkout2 = await startCheckout('evt-paid', {
    email: 'restore@example.in', quantity: 1, cookie, fullName: 'Restore Tester',
  });
  assert.equal(checkout2.response.status, 201);
  const paid2 = await paySimulated(checkout2.data.checkout.checkoutRef, 'restore@example.in');
  assert.equal(paid2.response.status, 200);
  const booking2 = paid2.data.booking;
  const restoreActive = await fetch(`${baseUrl}/api/bookings/${booking2.id}/restore`, { method: 'PATCH', headers: { cookie } });
  assert.equal(restoreActive.status, 409);
  const restoreActiveData = await restoreActive.json();
  assert.equal(restoreActiveData.code, 'NOT_ARCHIVED');

  const otherRegister = await postJson('/api/auth/register', {
    name: 'Other User',
    email: 'other@example.in',
    password: 'UserPass123!',
    securityQuestion: 'What is your favourite colour?',
    securityAnswer: 'Blue',
  });
  assert.equal(otherRegister.response.status, 201);
  const otherLogin = await postJson('/api/auth/login', { email: 'other@example.in', password: 'UserPass123!' });
  const otherCookie = otherLogin.response.headers.get('set-cookie').split(';')[0];
  const otherRestore = await fetch(`${baseUrl}/api/bookings/${booking.id}/restore`, { method: 'PATCH', headers: { cookie: otherCookie } });
  assert.equal(otherRestore.status, 404);

  const unauth = await fetch(`${baseUrl}/api/bookings/${booking.id}/restore`, { method: 'PATCH' });
  assert.equal(unauth.status, 401);
});


test('failed simulated payment releases seats, retry succeeds, and card/net banking methods validate', async () => {
  const event = eventByKey('evt-paid');

  const firstAttempt = await startCheckout('evt-paid', { email: 'retry@example.in', quantity: 2 });
  assert.equal(firstAttempt.response.status, 201);
  assert.equal(event.reservedSeats, 2);

  const failed = await paySimulated(firstAttempt.data.checkout.checkoutRef, 'retry@example.in', {
    paymentDetails: { upiId: 'fail@upi' },
  });
  assert.equal(failed.response.status, 200);
  assert.equal(failed.data.success, false);
  assert.equal(failed.data.status, 'failed');
  assert.match(failed.data.failureReason, /declined/i);
  assert.match(failed.data.transactionId, /^TXN-/);
  assert.equal(failed.data.availableSeats, 10);
  assert.equal(store.bookings.length, 0);
  assert.equal(event.reservedSeats, 0);
  assert.equal(event.bookedSeats, 0);
  assert.equal(store.payments[0].status, 'failed');
  assert.equal(store.checkouts[0].status, 'failed');
  assert.equal('upiId' in store.payments[0], false);

  const retry = await startCheckout('evt-paid', { email: 'retry@example.in', quantity: 2 });
  assert.equal(retry.response.status, 201);
  assert.notEqual(retry.data.checkout.checkoutRef, firstAttempt.data.checkout.checkoutRef);
  assert.equal(event.reservedSeats, 2);

  const paid = await paySimulated(retry.data.checkout.checkoutRef, 'retry@example.in');
  assert.equal(paid.response.status, 200);
  assert.equal(paid.data.success, true);
  assert.equal(paid.data.booking.status, 'confirmed');
  assert.equal(paid.data.booking.paymentStatus, 'success');
  assert.equal(store.bookings.length, 1);
  assert.equal(event.bookedSeats, 2);
  assert.equal(event.reservedSeats, 0);

  const duplicate = await paySimulated(retry.data.checkout.checkoutRef, 'retry@example.in');
  assert.equal(duplicate.response.status, 200);
  assert.equal(duplicate.data.success, true);
  assert.equal(duplicate.data.booking.bookingRef, paid.data.booking.bookingRef);
  assert.equal(duplicate.data.transactionId, paid.data.transactionId);
  assert.equal(store.bookings.length, 1);
  assert.equal(event.bookedSeats, 2);

  const cardCheckout = await startCheckout('evt-paid', { email: 'card@example.in', quantity: 1 });
  assert.equal(cardCheckout.response.status, 201);
  const cardFailed = await paySimulated(cardCheckout.data.checkout.checkoutRef, 'card@example.in', {
    paymentMethod: 'card',
    paymentDetails: { cardHolderName: 'Card User', cardNumber: '4000000000000002', expiry: '12/30', cvv: '123' },
  });
  assert.equal(cardFailed.response.status, 200);
  assert.equal(cardFailed.data.success, false);
  assert.match(cardFailed.data.failureReason, /declined/i);
  assert.equal(store.bookings.length, 1);
  assert.equal(event.bookedSeats, 2);
  assert.equal(event.reservedSeats, 0);
  const failedCardPayment = store.payments.find((payment) => payment.transactionId === cardFailed.data.transactionId);
  assert.equal(failedCardPayment.status, 'failed');
  assert.equal('cardNumber' in failedCardPayment, false);
  assert.equal('cvv' in failedCardPayment, false);
  assert.equal('expiry' in failedCardPayment, false);

  const bankCheckout = await startCheckout('evt-paid', { email: 'bank@example.in', quantity: 1 });
  assert.equal(bankCheckout.response.status, 201);
  const bankPaid = await paySimulated(bankCheckout.data.checkout.checkoutRef, 'bank@example.in', {
    paymentMethod: 'netbanking',
    paymentDetails: { bankCode: 'hdfc' },
  });
  assert.equal(bankPaid.response.status, 200);
  assert.equal(bankPaid.data.success, true);
  assert.equal(bankPaid.data.booking.paymentStatus, 'success');
  assert.equal(bankPaid.data.booking.paymentMethod, 'netbanking');
  assert.match(bankPaid.data.booking.transactionId, /^TXN-/);
  assert.equal(store.bookings.length, 2);
  assert.equal(event.bookedSeats, 3);
});
