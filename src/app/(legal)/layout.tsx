import { PolicyNav } from "@/components/policy-nav";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <div className="mx-auto w-full max-w-[1240px] flex-1 px-5 pb-28 pt-4 sm:px-8">
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10 lg:mt-14 lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-16">
          <PolicyNav />
          <main>{children}</main>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
