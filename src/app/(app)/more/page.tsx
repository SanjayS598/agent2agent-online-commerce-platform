import Link from "next/link";
import { Boxes, Code2, Settings, ShieldHalf, Target, Wallet } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { PageHeader } from "@/components/ui";

export default async function More() {
  const u = await requirePageUser();
  const items = [
    { href: "/inventory", label: "Inventory", icon: Boxes }, { href: "/missions", label: "Missions", icon: Target }, { href: "/wallet", label: "Wallet", icon: Wallet },
    { href: "/settings", label: "Settings", icon: Settings }, { href: "/developers", label: "Developers", icon: Code2 },
    ...(u.role !== "user" ? [{ href: "/admin", label: "Admin", icon: ShieldHalf }] : []),
  ];
  return (
    <>
      <PageHeader title="More" />
      <div className="divide-y divide-line rounded-[16px] border border-line">
        {items.map((i) => <Link key={i.href} href={i.href} className="flex items-center gap-3 px-4 py-4 text-[15px] font-medium"><i.icon className="size-5 text-muted" />{i.label}</Link>)}
        <form action="/auth/signout" method="post"><button className="w-full px-4 py-4 text-left text-[15px] font-medium text-bad">Sign out</button></form>
      </div>
    </>
  );
}
