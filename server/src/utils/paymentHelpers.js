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
  refunded: 'Refund Completed',
  partially_refunded: 'Refund Processing',
  refund_not_eligible: 'Refund Not Eligible',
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

export function toRupees(paise) {
  const value = Number(paise);
  return Number.isFinite(value) ? value / 100 : null;
}

export function formatPaymentRecord(payment) {
  const rawRefunds = Array.isArray(payment.refunds) ? payment.refunds : [];
  const refunds = rawRefunds.map((refund) => ({
    amount: toRupees(refund.amount),
    amountPaise: Number(refund.amount) || 0,
    currency: refund.currency || 'INR',
    status: refund.status || 'initiated',
    statusLabel: refundStatusLabel(refund.status || 'initiated'),
    reason: refund.reason || '',
    expectedDate: refund.expectedDate || null,
    createdAt: refund.createdAt || null,
    processedAt: refund.processedAt || null,
  }));
  const completedPaise = rawRefunds
    .filter((refund) => ['completed', 'processed'].includes(refund.status))
    .reduce((sum, refund) => sum + (Number(refund.amount) || 0), 0);
  const event = payment.event && typeof payment.event === 'object' && 'title' in payment.event ? payment.event : null;

  return {
    id: payment._id,
    transactionId: payment.transactionId || payment.razorpayPaymentId || null,
    orderId: payment.razorpayOrderId || null,
    razorpayOrderId: payment.razorpayOrderId || null,
    razorpayPaymentId: payment.razorpayPaymentId || null,
    bookingRef: payment.bookingRef || null,
    registrationId: payment.registrationId || null,
    email: payment.email || '',
    eventId: event?.id || (typeof payment.event === 'string' ? payment.event : null),
    eventTitle: event?.title || '',
    amount: toRupees(payment.amount),
    amountPaise: Number(payment.amount) || 0,
    currency: payment.currency || 'INR',
    method: payment.method || '',
    methodLabel: paymentMethodLabel(payment.method),
    mode: payment.mode === 'demo' ? 'legacy' : (payment.mode || 'simulated'),
    simulated: true,
    status: payment.status,
    statusLabel: paymentStatusLabel(payment.status),
    verifiedAt: payment.verifiedAt || null,
    failureCode: payment.failureCode || '',
    failureDescription: payment.failureDescription || '',
    refunds,
    refundedAmount: toRupees(completedPaise),
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}
