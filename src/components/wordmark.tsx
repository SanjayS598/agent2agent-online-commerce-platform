import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";

export function Wordmark({ small, href = "/", mark = true }: { small?: boolean; href?: string; mark?: boolean }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-1.5" aria-label="Amidly home">
      {mark && <BrandMark size={small ? 20 : 24} className="transition-transform duration-300 group-hover:-translate-y-px" />}
      <span className={`wide font-bold ${small ? "text-[15px]" : "text-[18px]"}`}>Amidly</span>
    </Link>
  );
}
