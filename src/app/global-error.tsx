"use client";
/** Shown only when the root layout itself fails, so it can't rely on our stylesheet or fonts. */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", alignContent: "center", padding: "32px max(24px, 8vw)", fontFamily: "Archivo, Helvetica, Arial, sans-serif", color: "#000", background: "#fff" }}>
        <title>Something broke | Amidly</title>
        <svg aria-hidden viewBox="0 0 64 40" width="220" fill="none" strokeWidth="7" strokeLinecap="round"><path stroke="#2B44FF" d="M8 35 24 5" /><path stroke="#E5142E" d="M56 35 40 5" /><circle fill="#000" cx="32" cy="35" r="4.4" /></svg>
        <h1 style={{ fontSize: "clamp(40px, 7vw, 72px)", fontWeight: 900, lineHeight: 1, letterSpacing: "-0.03em", margin: "32px 0 0" }}>Something broke on our side</h1>
        <p style={{ fontSize: 18, lineHeight: 1.6, maxWidth: "52ch" }}>Amidly didn&apos;t load. Your deals and limits haven&apos;t changed. Try again in a moment.</p>
        <div><button onClick={() => retry()} style={{ height: 56, padding: "0 28px", border: 0, borderRadius: 14, background: "#000", color: "#fff", font: "inherit", fontSize: 17, fontWeight: 800, cursor: "pointer" }}>Try again</button></div>
        {error.digest && <p style={{ fontSize: 14 }}>Error code {error.digest}</p>}
      </body>
    </html>
  );
}
