const TTL_MS = 5000;

let cache = null;

/**
 * Returns cached published events while the short TTL is still valid.
 */
export function getCachedEvents() {
  if (cache && cache.expiresAt > Date.now()) return cache.events;
  return null;
}

/**
 * Stores serialized published events for a short time.
 */
export function setCachedEvents(events) {
  cache = { events, expiresAt: Date.now() + TTL_MS };
}

/**
 * Clears cached events immediately after a seat-changing mutation.
 */
export function invalidateEventsCache() {
  cache = null;
}
