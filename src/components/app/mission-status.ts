export const MISSION_STATUS: Record<string, { label: string; tone: "bid" | "good" | "neutral" | "bad" | "warn" | "ink"; live?: boolean }> = {
  DRAFT: { label: "Draft", tone: "neutral" }, ACTIVE: { label: "Active", tone: "bid", live: true }, SEARCHING: { label: "Searching", tone: "bid", live: true },
  NEGOTIATING: { label: "Negotiating", tone: "bid", live: true }, AWAITING_APPROVAL: { label: "Needs you", tone: "warn" }, EXECUTING: { label: "Completing", tone: "bid", live: true },
  COMPLETED: { label: "Done", tone: "good" }, PAUSED: { label: "Paused", tone: "warn" }, EXPIRED: { label: "Expired", tone: "neutral" }, CANCELED: { label: "Canceled", tone: "neutral" }, FAILED: { label: "Didn't work out", tone: "bad" },
};
export const MISSION_KIND: Record<string, string> = { buy: "Buying", sell: "Selling", trade: "Trading", upgrade: "Upgrading", liquidate: "Selling several" };
