"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { Switch } from "@/components/ui";

const toBytes = (b64: string) => { const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64.length / 4) * 4, "=")); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };

/** Notifications on this device while the app is closed. */
export function PushToggle({ onEnabled }: { onEnabled: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<"checking" | "unsupported" | "unavailable" | "off" | "on">("checking");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
    void (async () => {
      const r = await api<{ enabled: boolean; publicKey: string | null }>("/api/push", { quiet: true }).catch(() => null);
      if (!r?.publicKey) return setState("unavailable");
      setKey(r.publicKey);
      const reg = await navigator.serviceWorker.getRegistration("/");
      setState((await reg?.pushManager.getSubscription()) ? "on" : "off");
    })();
  }, []);
  async function toggle(on: boolean) {
    try {
      if (on) {
        if ((await Notification.requestPermission()) !== "granted") { toast.error("Your browser is blocking notifications for this site. Allow them in the address bar, then try again."); return; }
        await navigator.serviceWorker.register("/sw.js");
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key!) });
        const j = sub.toJSON();
        await api("/api/push", { body: { endpoint: j.endpoint, keys: j.keys } });
        setState("on"); onEnabled(); toast.success("This device will get notifications");
      } else {
        const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
        if (sub) { await api("/api/push", { method: "DELETE", body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
        setState("off");
      }
    } catch (e) { if (!(e as { status?: number }).status) toast.error((e as Error).message); }
  }
  const text = { checking: "Checking this browser.", unsupported: "This browser can't receive push notifications.", unavailable: "Push isn't set up on this server yet. In-app alerts still work.", off: "Hear about decisions even when Amidly is closed.", on: "On for this browser." }[state];
  return <Switch checked={state === "on"} disabled={state !== "on" && state !== "off"} onCheckedChange={toggle} label="Push to this device" description={text} />;
}
