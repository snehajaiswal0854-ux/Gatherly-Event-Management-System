import { apiUrl } from './api';

export const PAYMENT_STATUS_LABELS = {
  created: 'Payment Started',
  pending: 'Payment Pending',
  authorized: 'Payment Authorized',
  captured: 'Successful',
  paid: 'Successful',
  success: 'Successful',
  demo_created: 'Payment Started',
  demo_paid: 'Paid (Legacy)',
  demo_failed: 'Payment Failed',
  failed: 'Payment Failed',
  refund_pending: 'Refund Initiated',
  refund_initiated: 'Refund Initiated',
  refund_processing: 'Refund Processing',
  refund_completed: 'Refund Completed',
  refund_not_eligible: 'Refund Not Eligible',
  partially_refunded: 'Refund Processing',
  refunded: 'Refund Completed',
  not_required: 'No Payment Required',
  legacy_unpaid: 'Before payments · Not paid',
};

export const REFUND_STATUS_LABELS = {
  not_applicable: 'Refund Not Applicable – Payment Not Completed',
  refund_initiated: 'Refund Initiated',
  refund_processing: 'Refund Processing',
  refund_completed: 'Refund Completed',
  refund_not_eligible: 'Refund Not Eligible',
  initiated: 'Refund Initiated',
  processing: 'Refund Processing',
  completed: 'Refund Completed',
  pending: 'Refund Initiated',
  processed: 'Refund Completed',
  failed: 'Refund Not Eligible',
};

export const PAYMENT_METHOD_LABELS = {
  upi: 'UPI',
  card: 'Credit/Debit Card',
  netbanking: 'Net Banking',
  demo_upi: 'UPI (Legacy)',
};

export const PAYMENT_METHOD_OPTIONS = [
  { id: 'upi', label: 'UPI', hint: 'Pay with any UPI ID' },
  { id: 'card', label: 'Credit/Debit Card', hint: 'Visa, Mastercard, RuPay' },
  { id: 'netbanking', label: 'Net Banking', hint: 'All major Indian banks' },
];

export const NET_BANKING_OPTIONS = [
  { code: 'sbi', label: 'State Bank of India' },
  { code: 'hdfc', label: 'HDFC Bank' },
  { code: 'icici', label: 'ICICI Bank' },
  { code: 'axis', label: 'Axis Bank' },
  { code: 'kotak', label: 'Kotak Mahindra Bank' },
  { code: 'pnb', label: 'Punjab National Bank' },
  { code: 'bob', label: 'Bank of Baroda' },
  { code: 'canara', label: 'Canara Bank' },
];

export function paymentStatusLabel(status) {
  return PAYMENT_STATUS_LABELS[status] || 'Not Applicable';
}

export function refundStatusLabel(status) {
  return REFUND_STATUS_LABELS[status] || 'Not Applicable';
}

export function paymentMethodLabel(method) {
  if (!method) return '—';
  return PAYMENT_METHOD_LABELS[String(method).toLowerCase()] || String(method).toUpperCase();
}

export const CANCELLATION_WINDOW_HOURS = 24;

export const CANCELLATION_POLICY = [
  'This is a project demonstration rule, not a real financial guarantee.',
  `A confirmed booking can be cancelled only within ${CANCELLATION_WINDOW_HOURS} hours after it was created.`,
  'After cancellation, seats are restored immediately and the booking cannot be cancelled again.',
  'For paid bookings, a simulated refund starts after successful cancellation. Unpaid bookings show Refund Not Applicable – Payment Not Completed.',
  'The expected refund date is 7 calendar days after cancellation (configurable by the project).',
  'Payments and refunds are simulated. No real money is transferred or refunded at any step.',
].join(' ');

export function getCancellationDeadline(booking) {
  if (typeof booking?.cancellationDeadline === 'string' && booking.cancellationDeadline) return booking.cancellationDeadline;
  if (!booking?.createdAt) return null;
  const created = new Date(booking.createdAt);
  if (Number.isNaN(created.getTime())) return null;
  return new Date(created.getTime() + CANCELLATION_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
}

export function canCancelBooking(booking) {
  if (!booking || booking.status !== 'confirmed') return false;
  if (typeof booking.canCancel === 'boolean') return booking.canCancel;
  const deadline = getCancellationDeadline(booking);
  return deadline ? Date.now() <= new Date(deadline).getTime() : false;
}

export function getRefundStatus(booking) {
  if (!booking) return 'not_applicable';
  if (booking.refundStatus) return booking.refundStatus;
  if (booking.refund?.status) return booking.refund.status;
  if (booking.status !== 'cancelled') return 'not_applicable';
  if (booking.paymentStatus === 'not_required') return 'not_applicable';
  if (['refund_completed', 'refunded'].includes(booking.paymentStatus)) return 'refund_completed';
  if (['refund_initiated', 'refund_pending'].includes(booking.paymentStatus)) return 'refund_initiated';
  if (['refund_processing', 'partially_refunded'].includes(booking.paymentStatus)) return 'refund_processing';
  return 'refund_not_eligible';
}

export async function fetchTicketPdf({ bookingRef, email }) {
  const response = await fetch(apiUrl('/api/bookings/ticket'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookingRef, email }),
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    const text = await response.text();
    let message = 'Could not load the ticket. Please try again.';
    try {
      const data = JSON.parse(text);
      if (data?.error) message = data.error;
    } catch {
      // Keep the friendly message when the body is not JSON.
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  return { blob, filename: `Gatherly-Ticket-${bookingRef}.pdf` };
}

export function openPdfBlob(blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function downloadPdfBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
