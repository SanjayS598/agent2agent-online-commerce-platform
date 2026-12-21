import "server-only";
import { serverEnv } from "@/lib/env";
import { randomBytes } from "node:crypto";

export interface Address { name?: string; line1: string; line2?: string | null; city: string; region: string; postal_code: string; country?: string; phone?: string | null }
export interface Parcel { weightOz: number; lengthIn?: number; widthIn?: number; heightIn?: number }
export interface Rate { id: string; carrier: string; service: string; rateCents: number; days: number; insuranceAvailable: boolean }
export interface Label { providerRef: string; trackingNumber: string; labelUrl: string | null; carrier: string; service: string; rateCents: number; trackingUrl: string }

export interface ShippingProvider {
  id: string;
  sandbox: boolean;
  verifyAddress(a: Address): Promise<{ ok: boolean; normalized?: Address; message?: string }>;
  rates(from: Address, to: Address, parcel: Parcel): Promise<Rate[]>;
  buyLabel(rate: Rate, from: Address, to: Address, parcel: Parcel, insureCents?: number): Promise<Label>;
  schedulePickup?(label: Label, from: Address): Promise<{ ok: boolean; window?: string }>;
}

// ── Sandbox ────────────────────────────────────────────────────────────────
const zone = (a: string, b: string) => {
  const x = Number(a.slice(0, 3)) || 0, y = Number(b.slice(0, 3)) || 0;
  return Math.min(8, 1 + Math.floor(Math.abs(x - y) / 120));
};
const SERVICES = [
  { carrier: "USPS", service: "Ground Advantage", base: 520, perLb: 62, perZone: 55, days: 4 },
  { carrier: "USPS", service: "Priority Mail", base: 890, perLb: 85, perZone: 70, days: 2 },
  { carrier: "UPS", service: "Ground", base: 1050, perLb: 70, perZone: 60, days: 4 },
  { carrier: "FedEx", service: "Home Delivery", base: 1110, perLb: 72, perZone: 58, days: 3 },
  { carrier: "UPS", service: "2nd Day Air", base: 1890, perLb: 140, perZone: 120, days: 2 },
];

export const sandboxShipping: ShippingProvider = {
  id: "sandbox",
  sandbox: true,
  async verifyAddress(a) {
    if (!/^\d{5}(-\d{4})?$/.test(a.postal_code)) return { ok: false, message: "ZIP code must be 5 digits" };
    if (!a.line1 || !a.city || !/^[A-Za-z]{2}$/.test(a.region)) return { ok: false, message: "Street, city and 2-letter state are required" };
    return { ok: true, normalized: { ...a, region: a.region.toUpperCase(), city: a.city.replace(/\b\w/g, (c) => c.toUpperCase()) } };
  },
  async rates(from, to, parcel) {
    const z = zone(from.postal_code, to.postal_code);
    const lbs = Math.max(1, Math.ceil(parcel.weightOz / 16));
    const heavy = lbs > 20;
    return SERVICES.filter((s) => !(heavy && s.carrier === "USPS")).map((s, i) => ({
      id: `sbx_rate_${i}_${z}_${lbs}`,
      carrier: s.carrier,
      service: s.service,
      rateCents: Math.round(s.base + s.perLb * lbs + s.perZone * z),
      days: s.days + (z > 5 ? 1 : 0),
      insuranceAvailable: true,
    })).sort((a, b) => a.rateCents - b.rateCents);
  },
  async buyLabel(rate) {
    const tn = (rate.carrier === "USPS" ? "9400" : rate.carrier === "UPS" ? "1Z" : "7") + randomBytes(9).toString("hex").toUpperCase().slice(0, 18);
    const ref = `sbx_shp_${randomBytes(6).toString("hex")}`;
    return { providerRef: ref, trackingNumber: tn, labelUrl: null, carrier: rate.carrier, service: rate.service, rateCents: rate.rateCents, trackingUrl: `/track/${tn}` };
  },
  async schedulePickup() {
    const d = new Date(Date.now() + 864e5);
    return { ok: true, window: `${d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}, 9am–5pm` };
  },
};

// ── EasyPost (test or production key) ───────────────────────────────────────
function easypost(key: string): ShippingProvider {
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(`https://api.easypost.com/v2${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Basic ${Buffer.from(key + ":").toString("base64")}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? `EasyPost HTTP ${res.status}`);
    return json;
  };
  const addr = (a: Address) => ({ name: a.name, street1: a.line1, street2: a.line2, city: a.city, state: a.region, zip: a.postal_code, country: a.country ?? "US", phone: a.phone });
  const shipments = new Map<string, string>();
  return {
    id: "easypost",
    sandbox: key.startsWith("EZTK"),
    async verifyAddress(a) {
      const r = await call("/addresses", { address: addr(a), verify: ["delivery"] });
      const ok = r.verifications?.delivery?.success !== false;
      return { ok, normalized: ok ? { ...a, line1: r.street1, city: r.city, region: r.state, postal_code: r.zip } : undefined, message: ok ? undefined : r.verifications?.delivery?.errors?.[0]?.message };
    },
    async rates(from, to, parcel) {
      const s = await call("/shipments", { shipment: { from_address: addr(from), to_address: addr(to), parcel: { weight: parcel.weightOz, length: parcel.lengthIn, width: parcel.widthIn, height: parcel.heightIn } } });
      return (s.rates ?? []).map((r: { id: string; carrier: string; service: string; rate: string; delivery_days: number }) => {
        shipments.set(r.id, s.id);
        return { id: r.id, carrier: r.carrier, service: r.service, rateCents: Math.round(Number(r.rate) * 100), days: r.delivery_days ?? 5, insuranceAvailable: true };
      }).sort((a: Rate, b: Rate) => a.rateCents - b.rateCents);
    },
    async buyLabel(rate, _f, _t, _p, insureCents) {
      const shipmentId = shipments.get(rate.id);
      if (!shipmentId) throw new Error("rate expired — re-quote");
      const s = await call(`/shipments/${shipmentId}/buy`, { rate: { id: rate.id }, insurance: insureCents ? (insureCents / 100).toFixed(2) : undefined });
      return { providerRef: s.id, trackingNumber: s.tracking_code, labelUrl: s.postage_label?.label_url ?? null, carrier: rate.carrier, service: rate.service, rateCents: rate.rateCents, trackingUrl: s.tracker?.public_url ?? `/track/${s.tracking_code}` };
    },
  };
}

export function shippingProvider(): ShippingProvider {
  const key = serverEnv.easypostKey;
  return key ? easypost(key) : sandboxShipping;
}

/** Quick estimate used during negotiation (before addresses are final). */
export async function estimateShipping(fromZip: string | null, toZip: string | null, weightOz: number) {
  const rates = await sandboxShipping.rates(
    { line1: "x", city: "x", region: "NY", postal_code: fromZip ?? "10001" },
    { line1: "x", city: "x", region: "NY", postal_code: toZip ?? "10001" },
    { weightOz },
  );
  return rates[0]?.rateCents ?? 1500;
}
