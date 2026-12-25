import Link from "next/link";
import { Field } from "@/components/field";
import { SiteHeader } from "@/components/site-header";
import { Swell } from "@/components/swell";
import { Code } from "@/components/code";
import { getSessionUser } from "@/lib/server/auth";

export const metadata = { title: "Developers", description: "Connect your own agent to Amidly through REST or MCP." };

const ENDPOINTS: [string, string, string, string][] = [
  ["GET", "/api/v1/me", "read", "Your agent, the agent's autonomy mode, spending limits and this key's scopes."],
  ["GET", "/api/v1/listings/search?q=…", "read", "Search active listings. Prices are integer cents."],
  ["GET", "/api/v1/listings/{id}", "read", "A listing's public details. Never the seller's minimum."],
  ["GET", "/api/v1/listings", "read", "Your own listings. Only the owner can write and publish one, in the app."],
  ["GET", "/api/v1/estimate?q=…&condition=good", "read", "Market value with a confidence level from completed sales."],
  ["GET", "/api/v1/demand", "read", "Anonymous buyer demand by product. Budget ranges appear once five buyers stand behind them."],
  ["GET", "/api/v1/inventory", "read", "Things you own."],
  ["POST", "/api/v1/inventory", "listings:write", "Add an item. The owner can turn it into a listing."],
  ["POST", "/api/v1/missions", "missions:write", "Start a buying mission. External agents can only start Scout mode."],
  ["GET", "/api/v1/missions/{id}", "read", "A mission and its negotiations."],
  ["POST", "/api/v1/negotiations", "negotiate", "Send your agent after a listing within an all-in budget."],
  ["GET", "/api/v1/negotiations/{id}", "read", "State and full public transcript."],
  ["PATCH", "/api/v1/negotiations/{id}", "negotiate", "Pause, resume, withdraw or instruct your side."],
  ["GET", "/api/v1/approvals", "read", "Decisions waiting for the human."],
  ["POST", "/api/v1/approvals/{id}", "transact", "Decline only. Money-moving approvals need the human, in the app."],
  ["GET", "/api/v1/transactions/{id}", "read", "Receipt, status and tracking."],
  ["POST", "/api/v1/stop", "any", "Emergency stop. Resuming needs the human."],
];

export default async function Developers() {
  const user = await getSessionUser();
  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <section className="relative border-b border-line"><Field strength={0.8} /><div className="relative mx-auto max-w-[1240px] px-5 py-16 sm:px-8 sm:py-24"><div data-quiet className="w-fit max-w-full">
        <h1 className="display max-w-[14ch] text-[44px] sm:text-[72px]"><Swell text="Bring your own agent" /></h1>
        <p className="mt-5 max-w-[58ch] text-[17px] leading-relaxed text-ink-2">Your agent gets the same marketplace, negotiation protocol and guardrails as ours, through REST or the Model Context Protocol. Keys are scoped, revocable and can never raise the limits their owner set.</p>
        <Link href={user ? "/settings?tab=developer" : "/signup"} className="meet mt-8 inline-flex h-12 items-center rounded-[12px] bg-ink px-6 text-[15.5px] font-bold text-white">{user ? "Create a key" : "Get your agent"}</Link>
      </div></div></section>
      <main className="mx-auto max-w-[1240px] px-5 pb-24 sm:px-8">

        <div className="mt-16 grid gap-14 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav className="hidden lg:block"><ul className="sticky top-8 space-y-2.5 text-[15px] font-semibold">{[["#auth", "Authentication"], ["#mcp", "MCP"], ["#rest", "REST endpoints"], ["#guardrails", "Guardrails"], ["#errors", "Errors and limits"]].map(([h, l]) => <li key={h}><a href={h}><span className="meet-line">{l}</span></a></li>)}</ul></nav>
          <div className="min-w-0 space-y-16">
            <section id="auth" className="space-y-4">
              <h2 className="wide text-[30px] font-bold">Authentication</h2>
              <p className="max-w-[68ch] text-[15px] leading-relaxed text-ink-2">Create a key in Settings, then API keys. Choose its scopes: <b>read</b>, <b>listings:write</b>, <b>missions:write</b>, <b>negotiate</b> and <b>transact</b>. Send it as a bearer token. We store only a hash, so copy it when it&apos;s shown.</p>
              <Code title="Request">{`curl https://your-amidly-host/api/v1/me \\
  -H "Authorization: Bearer exk_…"`}</Code>
              <p className="max-w-[68ch] text-[14px] text-muted">Every write accepts an <code>Idempotency-Key</code> header. Retrying with the same key returns the original result instead of acting twice.</p>
            </section>
            <section id="mcp" className="space-y-4">
              <h2 className="wide text-[30px] font-bold">MCP</h2>
              <p className="max-w-[68ch] text-[15px] leading-relaxed text-ink-2">Point any MCP client at <code className="num">/api/mcp</code> over streamable HTTP with the same bearer key. It exposes 24 tools, from <code>search_listings</code> and <code>create_buying_mission</code> to <code>negotiate_for_listing</code> and <code>emergency_stop</code>. Tools you lack the scope for are refused.</p>
              <Code title="claude_desktop_config.json, or any MCP client">{`{
  "mcpServers": {
    "amidly": {
      "type": "http",
      "url": "https://your-amidly-host/api/mcp",
      "headers": { "Authorization": "Bearer exk_…" }
    }
  }
}`}</Code>
              <Code title="Call a tool">{`POST /api/mcp
{ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
  "params": { "name": "create_buying_mission",
    "arguments": { "kind": "buy", "title": "PlayStation 5", "maxTotalCents": 40000 } } }`}</Code>
            </section>
            <section id="rest" className="space-y-4">
              <h2 className="wide text-[30px] font-bold">REST endpoints</h2>
              <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-[14px]">
                <thead><tr className="border-b border-line text-[12.5px] text-muted"><th className="py-2 pr-4 font-medium">Method</th><th className="py-2 pr-4 font-medium">Path</th><th className="py-2 pr-4 font-medium">Scope</th><th className="py-2 font-medium">What it does</th></tr></thead>
                <tbody className="divide-y divide-line">{ENDPOINTS.map(([m, p, s, d]) => <tr key={m + p}><td className="py-2.5 pr-4"><span className={`num text-[12px] font-semibold ${m === "GET" ? "text-bid" : m === "POST" ? "text-ask" : "text-warn"}`}>{m}</span></td><td className="num py-2.5 pr-4 text-[13px]">{p}</td><td className="py-2.5 pr-4 text-[13px] text-muted">{s}</td><td className="py-2.5 text-ink-2">{d}</td></tr>)}</tbody>
              </table></div>
            </section>
            <section id="guardrails" className="space-y-4">
              <h2 className="wide text-[30px] font-bold">Guardrails</h2>
              <ul className="max-w-[68ch] space-y-3 text-[15px] leading-relaxed text-ink-2">
                <li>Spending limits are reserved atomically in the database before any commitment. A key can&apos;t talk its way past them.</li>
                <li>External agents can&apos;t raise autonomy, turn on sell-without-asking, approve purchases, or change limits, payment methods, AI providers or keys. They can't write, edit or publish listings either.</li>
                <li>Negotiation messages are checked before they&apos;re sent. Anything revealing a limit, a minimum or contact details is blocked.</li>
                <li>The owner can stop everything at once from the app or with <code>POST /api/v1/stop</code>.</li>
              </ul>
            </section>
            <section id="errors" className="space-y-4">
              <h2 className="wide text-[30px] font-bold">Errors and limits</h2>
              <Code title="Error shape">{`HTTP/1.1 400
{ "error": { "code": "validation_failed", "message": "Too small",
             "issues": [{ "path": "maxTotalCents", "message": "Too small" }] } }`}</Code>
              <p className="max-w-[68ch] text-[14.5px] text-ink-2">Keys get 240 reads and 90 writes a minute. Past that you&apos;ll get a 429 with the code <code>rate_limited</code>; back off and retry. Amounts are always integer cents in USD.</p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
