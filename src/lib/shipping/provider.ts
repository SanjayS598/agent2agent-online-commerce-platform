import "server-only";
import { serverEnv } from "@/lib/env";
import { paymentProvider } from "@/lib/payments/provider";
import { randomBytes } from "node:crypto";
import type { Parcel } from "./parcel";

export type { Parcel } from "./parcel";
export interface Address { name?: string; line1?: string; line2?: string | null; city?: string; region?: string; postal_code: string; country?: string; phone?: string | null }
/** `shipmentRef` ties a rate to the carrier quote it came from, so exactly that price can be bought later. */
export interface Rate { id: string; shipmentRef: string; carrier: string; service: string; rateCents: number; days: number }
export interface Label { providerRef: string; trackingNumber: string; labelUrl: string | null; carrier: string; service: string; rateCents: number; trackingUrl: string }

export interface ShippingProvider {
  id: string;
  sandbox: boolean;
  rates(from: Address, to: Address, parcel: Parcel): Promise<Rate[]>;
  /** Safe to repeat: buying the same quote twice returns the label already bought. */
  buyLabel(rate: Rate, insureCents?: number): Promise<Label>;
  /** Asks for the postage back on a label nobody used. */
  voidLabel(providerRef: string): Promise<boolean>;
  /** Where the parcel is now, in our own words, for when a webhook went missing. */
  track(providerRef: string): Promise<string | null>;
  /** Everything the carrier has charged for this parcel, including corrections after a re-weigh. */
  charged(providerRef: string): Promise<number | null>;
  /** Free collections only. Nobody has agreed to pay for one. */
  schedulePickup(label: { providerRef: string }, from: Address): Promise<{ ok: boolean; window?: string }>;
}

const TRACK: Record<string, string> = { pre_transit: "label_created", in_transit: "in_transit", out_for_delivery: "out_for_delivery", available_for_pickup: "out_for_delivery", delivered: "delivered", return_to_sender: "exception", failure: "exception", error: "exception" };
export const trackingStatus = (s: string | undefined) => TRACK[s ?? ""] ?? null;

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
const tomorrow = () => new Date(Date.now() + 864e5);
const dayName = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

export const sandboxShipping: ShippingProvider = {
  id: "sandbox",
  sandbox: true,
  async rates(from, to, parcel) {
    const z = zone(from.postal_code, to.postal_code), volume = parcel.lengthIn * parcel.widthIn * parcel.heightIn;
    // Like real carriers: a big light box is charged as if it were heavier.
    const lbs = Math.max(1, Math.ceil(parcel.weightOz / 16), volume > 1728 ? Math.ceil(volume / 166) : 0);
    return SERVICES.filter((s) => !(parcel.weightOz > 320 && s.carrier === "USPS")).map((s, i) => ({
      id: `sbx_rate_${i}_${z}_${lbs}`, shipmentRef: `sbx_shp_${randomBytes(6).toString("hex")}`, carrier: s.carrier, service: s.service,
      rateCents: Math.round(s.base + s.perLb * lbs + s.perZone * z), days: s.days + (z > 5 ? 1 : 0),
    })).sort((a, b) => a.rateCents - b.rateCents);
  },
  async buyLabel(rate) {
    const tn = (rate.carrier === "USPS" ? "9400" : rate.carrier === "UPS" ? "1Z" : "7") + randomBytes(9).toString("hex").toUpperCase().slice(0, 18);
    return { providerRef: rate.shipmentRef, trackingNumber: tn, labelUrl: null, carrier: rate.carrier, service: rate.service, rateCents: rate.rateCents, trackingUrl: `/track/${tn}` };
  },
  async voidLabel() { return true; },
  async track() { return null; },
  async charged() { return null; },
  async schedulePickup() { return { ok: true, window: `${dayName(tomorrow())}, 9am to 5pm` }; },
};

// ── EasyPost (test or production key) ───────────────────────────────────────
interface EpShipment { id: string; tracking_code?: string; postage_label?: { label_url?: string }; tracker?: { public_url?: string; status?: string }; selected_rate?: { carrier: string; service: string; rate: string }; rates?: { id: string; carrier: string; service: string; rate: string; currency?: string; delivery_days?: number | null }[]; fees?: { type?: string; amount: string; refunded?: boolean }[] }
const toCents = (v: string | number) => Math.round(Number(v) * 100);
const isTestKey = (key: string) => key.startsWith("EZTK");

function easypost(key: string): ShippingProvider {
  const call = async <T>(path: string, body?: unknown): Promise<T> => {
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
  // Homes cost more than businesses with some carriers, so everything is priced as a home.
  const addr = (a: Address) => ({ name: a.name, street1: a.line1, street2: a.line2, city: a.city, state: a.region, zip: a.postal_code, country: a.country ?? "US", phone: a.phone, residential: true });
  const toLabel = (s: EpShipment, rate: Rate): Label => ({ providerRef: s.id, trackingNumber: s.tracking_code!, labelUrl: s.postage_label?.label_url ?? null, carrier: s.selected_rate?.carrier ?? rate.carrier, service: s.selected_rate?.service ?? rate.service, rateCents: s.selected_rate ? toCents(s.selected_rate.rate) : rate.rateCents, trackingUrl: s.tracker?.public_url ?? `/track/${s.tracking_code}` });
  return {
    id: "easypost",
    sandbox: isTestKey(key),
    async rates(from, to, p) {
      const s = await call<EpShipment>("/shipments", { shipment: { from_address: addr(from), to_address: addr(to), parcel: { weight: p.weightOz, length: p.lengthIn, width: p.widthIn, height: p.heightIn }, options: { label_format: "PNG", label_size: "4x6" } } });
      return (s.rates ?? []).filter((r) => (r.currency ?? "USD") === "USD").map((r) => ({ id: r.id, shipmentRef: s.id, carrier: r.carrier, service: r.service, rateCents: toCents(r.rate), days: r.delivery_days ?? 5 })).sort((a, b) => a.rateCents - b.rateCents);
    },
    async buyLabel(rate, insureCents) {
      try {
        return toLabel(await call<EpShipment>(`/shipments/${rate.shipmentRef}/buy`, { rate: { id: rate.id }, ...(insureCents ? { insurance: (insureCents / 100).toFixed(2) } : {}) }), rate);
      } catch (e) {
        // A timeout may still have bought it. Look before giving up, so a retry can't buy a second one.
        const s = await call<EpShipment>(`/shipments/${rate.shipmentRef}`).catch(() => null);
        if (s?.postage_label && s.tracking_code) return toLabel(s, rate);
        throw e;
      }
    },
    async voidLabel(ref) { return call<{ refund_status?: string }>(`/shipments/${ref}/refund`, {}).then((r) => r.refund_status !== "rejected", () => false); },
    async track(ref) { return trackingStatus((await call<EpShipment>(`/shipments/${ref}`)).tracker?.status); },
    async charged(ref) {
      const fees = (await call<EpShipment>(`/shipments/${ref}`)).fees?.filter((f) => /postage/i.test(f.type ?? "") && !f.refunded);
      return fees?.length ? fees.reduce((n, f) => n + toCents(f.amount), 0) : null;
    },
    async schedulePickup(label, from) {
      const day = tomorrow().toISOString().slice(0, 10);
      try {
        const p = await call<{ id: string; pickup_rates?: { carrier: string; service: string; rate: string }[] }>("/pickups", { pickup: { address: addr(from), shipment: { id: label.providerRef }, min_datetime: `${day} 09:00:00`, max_datetime: `${day} 17:00:00`, is_account_address: false, instructions: "At the front door" } });
        const free = p.pickup_rates?.find((r) => Number(r.rate) === 0);
        if (!free) return { ok: false };
        await call(`/pickups/${p.id}/buy`, { carrier: free.carrier, service: free.service });
        return { ok: true, window: `${dayName(tomorrow())}, 9am to 5pm` };
      } catch { return { ok: false }; }
    },
  };
}

/** Real postage is only ever bought with real money: a live EasyPost key does nothing while payments are a sandbox. */
export function shippingProvider(): ShippingProvider {
  const key = serverEnv.easypostKey;
  return !key || (!isTestKey(key) && paymentProvider().sandbox) ? sandboxShipping : easypost(key);
}
/** And nobody pays real money for a pretend label. Until there's a live key, real sales are pickup only. */
export const shippingAvailable = () => paymentProvider().sandbox || !shippingProvider().sandbox;
