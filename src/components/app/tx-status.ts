export const TX_STATUS: Record<string, { label: string; tone: "bid" | "good" | "neutral" | "bad" | "warn" | "ink"; live?: boolean }> = {
  PENDING_AUTHORIZATION: { label: "Waiting for approval", tone: "warn" }, PENDING_PAYMENT: { label: "Processing payment", tone: "bid", live: true },
  PAYMENT_AUTHENTICATION_REQUIRED: { label: "Verify payment", tone: "warn" }, PAID: { label: "Paid", tone: "bid" }, AWAITING_FULFILLMENT: { label: "Arranging handoff", tone: "bid", live: true },
  SHIPPED: { label: "On its way", tone: "bid", live: true }, DELIVERED: { label: "Delivered", tone: "good" }, COMPLETED: { label: "Complete", tone: "good" },
  CANCELED: { label: "Canceled", tone: "neutral" }, REFUNDED: { label: "Refunded", tone: "neutral" }, DISPUTED: { label: "In dispute", tone: "bad" },
};
