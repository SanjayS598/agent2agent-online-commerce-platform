"use client";
import { useSyncExternalStore } from "react";

const none = () => () => {};
/** A date and time in the reader's own time zone. The server doesn't know it, so it renders UTC first. */
export function LocalTime({ at }: { at: string }) {
  const zone = useSyncExternalStore(none, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "UTC");
  return <time dateTime={at}>{new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone })}</time>;
}
