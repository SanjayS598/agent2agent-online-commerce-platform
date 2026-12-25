import "server-only";
import { z } from "zod";
import { findPlace } from "@/lib/places";

/** A ZIP or town sent by a client, turned into the place it names. */
export const zPlace = z.string().max(80).transform((s, ctx) => {
  const p = findPlace(s);
  if (!p) ctx.addIssue({ code: "custom", message: "We don't know that place. Try a ZIP, or a city and state." });
  return p ?? z.NEVER;
});
