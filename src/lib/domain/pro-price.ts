import "server-only";
import { usd } from "@/lib/money";
import { setProPrice, stripeEnabled } from "@/lib/payments/stripe-setup";
import { notify } from "./activity";
import { proPrice, subscriptionFor, usesOwnAi } from "./plans";

/**
 * Keeps a subscription's price in step with whose AI the agent runs on, so the discount can't outlive the reason for it.
 * Nothing is charged or refunded now; the new price starts at the next renewal. Safe to run any number of times.
 */
export async function repricePro(userId: string) {
  const sub = await subscriptionFor(userId);
  if (!stripeEnabled() || sub.plan !== "pro" || sub.provider !== "stripe" || !sub.provider_ref) return;
  const own = await usesOwnAi(userId), interval = await setProPrice(sub.provider_ref, own);
  if (!interval) return;
  await notify({
    userId, priority: "important", title: `Pro will be ${usd(proPrice(interval, own))} a ${interval}`, link: "/pro", groupKey: "pro-price",
    body: `${own ? "Your agent now runs on your own AI, so Pro costs less." : "Your agent now runs on Amidly's AI, so the own-AI discount ends."} This starts with your next renewal.`,
  });
}
