import Link from "next/link";

export function Wordmark({ small, href = "/" }: { small?: boolean; href?: string }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-2" aria-label="Concordly home">
      <svg width={small ? 20 : 24} height={small ? 20 : 24} viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#000" />
        <path d="M7 12h12" stroke="#2B44FF" strokeWidth="3" strokeLinecap="round" className="transition-transform duration-300 group-hover:translate-x-1" />
        <path d="M25 20H13" stroke="#D6336C" strokeWidth="3" strokeLinecap="round" className="transition-transform duration-300 group-hover:-translate-x-1" />
      </svg>
      <span className={`wide font-bold ${small ? "text-[15px]" : "text-[18px]"}`}>Concordly</span>
    </Link>
  );
}
