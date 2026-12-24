import { PolicyNav } from "@/components/policy-nav";
import { SiteFooter } from "@/components/site-footer";
import { Wordmark } from "@/components/wordmark";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      <div className="mx-auto w-full max-w-[1100px] flex-1 px-5 pb-28 pt-6 sm:px-8">
        <Wordmark />
        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-10 lg:mt-16 lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-16">
          <PolicyNav />
          <main>{children}</main>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
