import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import mongoose from 'mongoose';

let server;
let baseUrl;
before(async () => {
  process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
  if (mongoose.connection.readyState !== 0) throw new Error('API response tests require MongoDB to remain disconnected.');
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

test('login reports MongoDB unavailable as a JSON 503 response', async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'member@example.in', password: 'not-a-real-account' }),
  });
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /database is unavailable/i);
});

test('registration reports MongoDB unavailable as a JSON 503 response', async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test Member', email: 'member@example.in', password: 'not-a-real-account' }),
  });
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /database is unavailable/i);
});

test('health endpoint reports database readiness as JSON', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.deepEqual(await response.json(), { status: 'unavailable', database: 'disconnected' });
});

test('public event feed reports database unavailability as useful JSON', async () => {
  const response = await fetch(`${baseUrl}/api/events`);
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /event listings are unavailable/i);
});

test('single event lookup reports database unavailability as useful JSON', async () => {
  const response = await fetch(`${baseUrl}/api/events/evt-01`);
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /event listings are unavailable/i);
});

test('bookings endpoint reports database unavailability as JSON 503', async () => {
  const response = await fetch(`${baseUrl}/api/bookings/mine`);
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /database is unavailable/i);
});

test('admin endpoint reports database unavailability as JSON 503', async () => {
  const response = await fetch(`${baseUrl}/api/admin/registrations`);
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /database is unavailable/i);
});

test('contact endpoint reports database unavailability as JSON 503', async () => {
  const response = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Test User',
      email: 'member@example.in',
      subject: 'Question',
      message: 'This is a valid enquiry message.',
    }),
  });
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /could not submit your enquiry/i);
});

test('invalid JSON request body returns a JSON 400 response', async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":',
  });
  assert.equal(response.status, 400);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.match((await response.json()).error, /valid JSON/i);
});

test('unknown API routes return a JSON 404 response', async () => {
  const response = await fetch(`${baseUrl}/api/auth/unknown`);
  assert.equal(response.status, 404);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.equal((await response.json()).error, 'API endpoint not found.');
});
