/** Shown instantly on navigation while the next page renders on the server. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-[fadein_200ms_ease-out_120ms_both]">
      <div className="skeleton h-11 w-64 rounded-[12px]" />
      <div className="skeleton mt-4 h-4 w-96 max-w-full rounded-full" />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-40 rounded-[16px]" />)}
      </div>
    </div>
  );
}
