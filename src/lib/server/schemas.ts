import { z } from "zod";
import { zText } from "./http";

export const AddressBody = z.object({
  kind: z.enum(["shipping", "return", "pickup"]), label: zText(60).default(""), name: zText(80).min(1), line1: zText(120).min(3), line2: zText(120).nullish(),
  city: zText(80).min(2), region: zText(40).min(2), postalCode: z.string().trim().regex(/^\d{5}(-\d{4})?$/, "Use a 5-digit ZIP"), phone: z.string().trim().max(20).nullish(),
  isDefault: z.boolean().default(true), availability: z.record(z.string().max(20), z.string().max(40)).optional(),
});
export type AddressInput = z.infer<typeof AddressBody>;
export const addressRow = (userId: string, a: AddressInput) => ({
  user_id: userId, kind: a.kind, label: a.label, name: a.name, line1: a.line1, line2: a.line2 ?? null, city: a.city, region: a.region.toUpperCase().slice(0, 2),
  postal_code: a.postalCode, country: "US", phone: a.phone ?? null, is_default: a.isDefault, availability: a.availability ?? {},
});
