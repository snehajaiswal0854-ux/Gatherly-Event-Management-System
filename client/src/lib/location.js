const CITY_COORDINATES = {
  kolkata: { lat: 22.5726, lng: 88.3639 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  pune: { lat: 18.5204, lng: 73.8567 },
  delhi: { lat: 28.6139, lng: 77.209 },
  'new delhi': { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  kochi: { lat: 9.9312, lng: 76.2673 },
  goa: { lat: 15.2993, lng: 74.124 },
};

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Matches browser coordinates to the closest city that actually has events in the loaded catalogue.
 */
export function findClosestEventCity(lat, lng, availableCities) {
  let best = null;
  for (const city of availableCities) {
    const coords = CITY_COORDINATES[String(city || '').trim().toLowerCase()];
    if (!coords) continue;
    const distanceKm = haversineKm(lat, lng, coords.lat, coords.lng);
    if (!best || distanceKm < best.distanceKm) {
      best = { city, distanceKm: Math.round(distanceKm) };
    }
  }
  return best;
}
