import { Wordmark } from "@/components/wordmark";

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Wordmark />
        <div className="flex flex-1 items-center justify-center py-12">{children}</div>
        <p className="text-[12.5px] text-faint">Sandbox: payments and shipping are simulated.</p>
      </div>
      <div className="relative hidden overflow-hidden bg-surface lg:block" aria-hidden>
        <div className="absolute inset-0 flex flex-col justify-center gap-10 px-16">
          {[[0.18, 0.86, 0.52], [0.3, 0.74, 0.55], [0.42, 0.61, 0.5], [0.12, 0.92, 0.47], [0.36, 0.68, 0.53]].map(([b, a, d], i) => (
            <div key={i} className="relative h-3">
              <div className="absolute inset-x-0 top-1 h-1 rounded-full bg-line" />
              <div className="absolute top-0 h-3 w-1.5 rounded-[3px] bg-bid" style={{ left: `${b * 100}%` }} />
              <div className="absolute top-0 h-3 w-1.5 rounded-[3px] bg-ask" style={{ left: `${a * 100}%` }} />
              {i === 2 && <div className="absolute -top-1 size-5 -translate-x-1/2 rounded-full bg-ink ring-4 ring-surface" style={{ left: `${d * 100}%` }} />}
            </div>
          ))}
          <p className="display mt-6 max-w-[14ch] text-[44px] text-ink">Every deal is two agents meeting in the middle.</p>
        </div>
      </div>
    </div>
  );
}
