import test from 'node:test';
import assert from 'node:assert/strict';
import { apiUrl, formatRupees, isValidMobile, parsePriceAmount, readApiJson } from '../src/lib/api.js';
import { findClosestEventCity } from '../src/lib/location.js';

test('reads successful JSON responses', async () => {
  const response = new Response(JSON.stringify({ user: { email: 'member@example.in' } }), {
    status: 200, headers: { 'content-type': 'application/json; charset=utf-8' },
  });
  assert.deepEqual(await readApiJson(response), { user: { email: 'member@example.in' } });
});

test('uses backend error messages for JSON errors', async () => {
  const response = new Response(JSON.stringify({ error: 'Email or password is incorrect.' }), {
    status: 401, headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(readApiJson(response), /Email or password is incorrect/);
});

test('reports an empty response with HTTP status instead of JSON parse failure', async () => {
  const response = new Response(null, { status: 502, statusText: 'Bad Gateway' });
  await assert.rejects(readApiJson(response), /HTTP 502 Bad Gateway.*empty response/);
});

test('reports non-JSON response metadata', async () => {
  const response = new Response('<html>proxy failed</html>', {
    status: 502, headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(readApiJson(response), /HTTP 502.*non-JSON response \(text\/html\)/);
});

test('reports malformed JSON without leaking the parser exception', async () => {
  const response = new Response('{"error":', {
    status: 500, headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(readApiJson(response), /HTTP 500 with a non-JSON response/);
});


test('validates Indian and international mobile numbers', () => {
  assert.equal(isValidMobile('9876543210'), true);
  assert.equal(isValidMobile('+91 98765 43210'), true);
  assert.equal(isValidMobile('12345'), false);
  assert.equal(isValidMobile('abc9876543210'), false);
});

test('formats and parses INR prices accurately', () => {
  assert.equal(formatRupees(1499), '₹1,499');
  assert.equal(parsePriceAmount('₹1,499'), 1499);
});

test('matches browser coordinates only to cities present in the catalogue', () => {
  const match = findClosestEventCity(12.9716, 77.5946, ['Kolkata', 'Bengaluru', 'Delhi']);
  assert.equal(match?.city, 'Bengaluru');
  assert.equal(match?.distanceKm, 0);
  assert.equal(findClosestEventCity(12.9716, 77.5946, ['UnknownCity']), null);
});

test('builds normalized API paths with leading slash', () => {
  assert.equal(apiUrl('/api/events').endsWith('/api/events'), true);
  assert.equal(apiUrl('api/events').endsWith('/api/events'), true);
});
