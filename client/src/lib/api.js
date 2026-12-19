const DEFAULT_PRODUCTION_API_BASE_URL = 'https://gatherly-event-management-system.onrender.com';
const envApiBaseUrl = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const API_BASE_URL = envApiBaseUrl || (import.meta.env?.PROD ? DEFAULT_PRODUCTION_API_BASE_URL : '');

export const apiUrl = (path) => `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeMobile(value) {
  return String(value ?? '').trim().replace(/[\s()-]+/g, '');
}

export function isValidMobile(value) {
  return /^\+?[0-9]{10,15}$/.test(normalizeMobile(value));
}

export function formatRupees(value) {
  if (typeof value === 'number') {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
  }
  const price = String(value ?? '').trim();
  if (!price) return 'Price to be announced';
  if (price.includes('₹') || /free/i.test(price)) return price;
  const amount = Number(price.replace(/[^\d.]/g, ''));
  return Number.isFinite(amount) && amount > 0
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount)
    : price;
}

export function parsePriceAmount(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const amount = Number(String(value ?? '').replace(/[^\d.]/g, '') || 0);
  return Number.isFinite(amount) ? amount : 0;
}

export async function readApiJson(response, serviceName = 'Gatherly service') {
  const contentType = response.headers.get('content-type') || '';
  const body = await response.text();

  if (!body.trim()) {
    throw new Error(`${serviceName} returned HTTP ${response.status} ${response.statusText || ''} with an empty response. Check that the API is running and configured.`.trim());
  }

  let data;
  try {
    data = JSON.parse(body);
  } catch {
    const type = contentType || 'no content type';
    throw new Error(`${serviceName} returned HTTP ${response.status} with a non-JSON response (${type}). Check the API server and proxy logs.`);
  }

  if (!response.ok) {
    throw new Error(data?.error || data?.message || `${serviceName} returned HTTP ${response.status}.`);
  }
  return data;
}
