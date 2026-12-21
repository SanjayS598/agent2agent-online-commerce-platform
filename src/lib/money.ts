export const usd = (cents: number | null | undefined, opts: { cents?: boolean } = {}) => {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return "—";
  const showCents = opts.cents ?? cents % 100 !== 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: showCents ? 2 : 0,
    maximumFractionDigits: showCents ? 2 : 0,
  }).format(cents / 100);
};
export const dollars = (n: number) => Math.round(n * 100);
/** Round cents to a "human" negotiation step ($5 under $500, $10 above). */
export const roundStep = (cents: number, dir: "up" | "down" | "nearest" = "nearest") => {
  const step = cents >= 50000 ? 1000 : 500;
  const fn = dir === "up" ? Math.ceil : dir === "down" ? Math.floor : Math.round;
  return fn(cents / step) * step;
};
