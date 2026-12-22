const positiveNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export function getPaymentConfig() {
  const holdMinutes = positiveNumber(process.env.CHECKOUT_HOLD_MINUTES, 10);
  const refundPolicyDays = Math.floor(positiveNumber(process.env.REFUND_POLICY_DAYS, 7));
  return {
    simulatedMode: true,
    holdMinutes,
    holdMs: holdMinutes * 60 * 1000,
    refundPolicyDays,
  };
}
