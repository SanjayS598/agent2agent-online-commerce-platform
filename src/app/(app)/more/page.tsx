import { POLICIES } from "@/lib/routes";
import Link from "next/link";
import { Bot, Boxes, Code2, Handshake, Heart, ReceiptText, Settings, Share2, ShieldHalf, Tag, Target, Wallet, Zap } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { PageHeader } from "@/components/ui";

export default async function More() {
  const u = await requirePageUser();
  const items = [
    { href: "/settings?tab=agent", label: "Agent settings", icon: Bot }, { href: "/inventory", label: "Inventory", icon: Boxes }, { href: "/missions", label: "Missions", icon: Target }, { href: "/wallet", label: "Wallet", icon: Wallet },
    { href: "/listings", label: "My listings", icon: Tag }, { href: "/negotiations", label: "Negotiations", icon: Handshake }, { href: "/transactions", label: "Transactions", icon: ReceiptText }, { href: "/wishlist", label: "Wishlist", icon: Heart }, { href: "/connections", label: "Marketplaces", icon: Share2 }, { href: "/pro", label: "Amidly Pro", icon: Zap },
    { href: "/settings?tab=profile", label: "Settings", icon: Settings }, { href: "/developers", label: "Developers", icon: Code2 },
    ...(u.role !== "user" ? [{ href: "/admin", label: "Admin", icon: ShieldHalf }] : []),
  ];
  return (
    <>
      <PageHeader title="More" />
      <div className="snap">
        {items.map((i) => <Link key={i.href} href={i.href} className="group flex items-center gap-4 border-b border-line py-3.5 text-[17px] font-bold leading-tight"><i.icon className="size-5" strokeWidth={2.4} />{i.label}</Link>)}
        <form action="/auth/signout" method="post"><button className="w-full py-3.5 text-left text-[17px] font-bold text-bad">Sign out</button></form>
        <nav aria-label="Policies" className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t-2 border-line pt-6 text-[15px] font-semibold text-ink-2">{POLICIES.map((p) => <Link key={p.href} href={p.href}><span className="meet-line">{p.label}</span></Link>)}</nav>
      </div>
    </>
  );
}
