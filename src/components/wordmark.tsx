import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";

export function Wordmark({ small, href = "/", mark = true }: { small?: boolean; href?: string; mark?: boolean }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-1.5" aria-label="Amidly home">
      {mark && <BrandMark size={small ? 24 : 30} className="mark-hover" />}
      <span className={`display thicken ${small ? "text-[19px]" : "text-[24px]"}`}>Amidly</span>
    </Link>
  );
}
