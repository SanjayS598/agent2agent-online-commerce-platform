import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/server/auth";
import * as search from "../market/search/route";
import * as estimate from "../market/estimate/route";
import * as demand from "../market/demand/route";
import * as listings from "../v1/listings/route";
import * as recommend from "../market/recommend/route";
import * as wishlist from "../wishlist/route";
import * as listing from "../v1/listings/[id]/route";
import * as missions from "../v1/missions/route";
import * as mission from "../v1/missions/[id]/route";
import * as negotiations from "../v1/negotiations/route";
import * as negotiation from "../negotiations/[id]/route";
import * as approvals from "../v1/approvals/route";
import * as approval from "../approvals/[id]/route";
import * as transactions from "../v1/transactions/route";
import * as transaction from "../v1/transactions/[id]/route";
import * as inventory from "../v1/inventory/route";
import * as me from "../v1/me/route";
import * as stop from "../agent/stop/route";

/**
 * Model Context Protocol server (Streamable HTTP, JSON responses).
 * Every tool dispatches to the same REST handler an app or SDK would call, so scopes,
 * validation, rate limits and money-movement rules are enforced identically.
 */
type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
interface Tool { name: string; description: string; inputSchema: Record<string, unknown>; handler: Handler; method: "GET" | "POST" | "PATCH"; path: (a: Record<string, unknown>) => string; pathParams?: string[] }

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const s = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const n = (description: string, extra: Record<string, unknown> = {}) => ({ type: "integer", description, ...extra });
const id = (what: string) => s(`${what} id (UUID)`, { format: "uuid" });

const TOOLS: Tool[] = [
  { name: "get_agent", description: "Your agent's identity, autonomy mode, spending limits and this key's scopes.", inputSchema: obj({}), handler: me.GET as Handler, method: "GET", path: () => "/api/v1/me" },
  { name: "search_listings", description: "Search active marketplace listings (hybrid text + similarity). Prices are in cents.", inputSchema: obj({ q: s("Search text"), category: s("Category slug, e.g. laptops"), maxCents: n("Max price in cents"), near: s("ZIP, or city and state, to measure distance from. Defaults to the member's own location"), maxMiles: n("Max distance in miles. Listings that ship are kept at any distance"), limit: n("1-60") }), handler: search.GET as Handler, method: "GET", path: () => "/api/market/search" },
  { name: "get_listing", description: "Full public details of a listing (never the seller's minimum).", inputSchema: obj({ id: id("Listing") }, ["id"]), handler: listing.GET as Handler, method: "GET", path: (a) => `/api/v1/listings/${a.id}`, pathParams: ["id"] },
  { name: "estimate_value", description: "Market value estimate with confidence (high/medium/low/none) from completed sales.", inputSchema: obj({ q: s("Product description"), condition: s("new|like_new|good|fair|poor") }), handler: estimate.GET as Handler, method: "GET", path: () => "/api/market/estimate" },
  { name: "get_demand", description: "Aggregated buyer demand by product: buyer counts, recent sales and time to sell. Budget ranges appear only with five or more buyers.", inputSchema: obj({ category: s("Category slug") }), handler: demand.GET as Handler, method: "GET", path: () => "/api/market/demand" },
  { name: "list_inventory", description: "Items you own (private, discoverable, or listed).", inputSchema: obj({}), handler: inventory.GET as Handler, method: "GET", path: () => "/api/v1/inventory" },
  { name: "add_inventory_item", description: "Add something you own to your private inventory. It isn't for sale until you list it yourself in the app.", inputSchema: obj({ title: s("What it is"), category: s("Category slug"), condition: s("new|like_new|good|fair|poor"), specs: { type: "object" } }, ["title"]), handler: inventory.POST as Handler, method: "POST", path: () => "/api/v1/inventory" },
  { name: "list_my_listings", description: "Your listings and their status. Listings are written and published by you in the app; agents can't create them.", inputSchema: obj({}), handler: listings.GET as Handler, method: "GET", path: () => "/api/v1/listings" },
  { name: "recommend_price", description: "Suggested price range and three price options with evidence, sample size, confidence and estimated proceeds after fees.", inputSchema: obj({ title: s("Product"), category: s("Category slug"), condition: s("new|like_new|good|fair|poor"), specs: { type: "object" }, defects: { type: "array", items: { type: "string" } } }, ["title", "category", "condition"]), handler: recommend.POST as Handler, method: "POST", path: () => "/api/market/recommend" },
  { name: "list_wishlist", description: "Things you're watching, with target prices and the latest alert.", inputSchema: obj({}), handler: wishlist.GET as Handler, method: "GET", path: () => "/api/wishlist" },
  { name: "add_to_wishlist", description: "Watch a product or one listing for price drops and new matches.", inputSchema: obj({ title: s("Product to watch"), listingId: id("Listing"), targetCents: n("Target price in cents") }), handler: wishlist.POST as Handler, method: "POST", path: () => "/api/wishlist" },
  { name: "list_missions", description: "Your agent's missions (buy, sell, trade, upgrade, liquidate).", inputSchema: obj({ status: s("Filter by status") }), handler: missions.GET as Handler, method: "GET", path: () => "/api/v1/missions" },
  { name: "get_mission", description: "A mission with its negotiations.", inputSchema: obj({ id: id("Mission") }, ["id"]), handler: mission.GET as Handler, method: "GET", path: (a) => `/api/v1/missions/${a.id}`, pathParams: ["id"] },
  { name: "create_buying_mission", description: "Start a buying mission. maxTotalCents is the all-in budget (price + shipping + tax + fees). Your spending limits still apply.", inputSchema: obj({ kind: { const: "buy" }, title: s("What to buy"), maxTotalCents: n("All-in budget in cents"), targetCents: n("Hoped-for price in cents"), minCondition: s("new|like_new|good|fair"), delivery: s("ship|pickup|either"), radiusMiles: n("Pickup radius"), instruction: s("Extra guidance for your agent") }, ["kind", "title", "maxTotalCents"]), handler: missions.POST as Handler, method: "POST", path: () => "/api/missions" },
  { name: "update_mission", description: "Pause, resume, cancel, or add an instruction to a mission.", inputSchema: obj({ id: id("Mission"), action: s("pause|resume|cancel|instruct"), instruction: s("For action=instruct") }, ["id", "action"]), handler: mission.PATCH as Handler, method: "PATCH", path: (a) => `/api/v1/missions/${a.id}`, pathParams: ["id"] },
  { name: "negotiate_for_listing", description: "Send your agent to negotiate for a specific listing within an all-in budget.", inputSchema: obj({ listingId: id("Listing"), maxTotalCents: n("All-in budget in cents"), targetCents: n("Hoped-for price"), instruction: s("Guidance") }, ["listingId", "maxTotalCents"]), handler: negotiations.POST as Handler, method: "POST", path: () => "/api/negotiations" },
  { name: "list_negotiations", description: "Your open and recent negotiations.", inputSchema: obj({}), handler: negotiations.GET as Handler, method: "GET", path: () => "/api/v1/negotiations" },
  { name: "get_negotiation", description: "A negotiation's state and full public transcript.", inputSchema: obj({ id: id("Negotiation") }, ["id"]), handler: negotiation.GET as Handler, method: "GET", path: (a) => `/api/negotiations/${a.id}`, pathParams: ["id"] },
  { name: "control_negotiation", description: "Pause, resume, withdraw, or instruct your side of a negotiation.", inputSchema: obj({ id: id("Negotiation"), action: s("pause|resume|withdraw|instruct"), text: s("For action=instruct") }, ["id", "action"]), handler: negotiation.PATCH as Handler, method: "PATCH", path: (a) => `/api/negotiations/${a.id}`, pathParams: ["id"] },
  { name: "list_pending_approvals", description: "Decisions waiting for the human (purchases, sales, questions). Money-moving approvals must be granted in the app.", inputSchema: obj({}), handler: approvals.GET as Handler, method: "GET", path: () => "/api/v1/approvals" },
  { name: "decline_approval", description: "Decline a pending approval on the user's behalf (declining never moves money).", inputSchema: obj({ id: id("Approval") }, ["id"]), handler: approval.POST as Handler, method: "POST", path: (a) => `/api/approvals/${a.id}`, pathParams: ["id"] },
  { name: "list_transactions", description: "Your purchases and sales with fees and status.", inputSchema: obj({}), handler: transactions.GET as Handler, method: "GET", path: () => "/api/v1/transactions" },
  { name: "get_transaction", description: "A transaction's receipt, status and tracking.", inputSchema: obj({ id: id("Transaction") }, ["id"]), handler: transaction.GET as Handler, method: "GET", path: (a) => `/api/v1/transactions/${a.id}`, pathParams: ["id"] },
  { name: "emergency_stop", description: "Immediately pause the agent, all missions and negotiations. Resuming requires the human.", inputSchema: obj({}), handler: stop.POST as Handler, method: "POST", path: () => "/api/agent/stop" },
];

const PROTOCOL = "2025-06-18";
const rpc = (idv: unknown, result: unknown) => ({ jsonrpc: "2.0", id: idv, result });
const rpcErr = (idv: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: idv ?? null, error: { code, message } });

async function callTool(req: NextRequest, t: Tool, args: Record<string, unknown>) {
  const url = new URL(t.path(args), req.nextUrl.origin);
  const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !t.pathParams?.includes(k)));
  let body: string | undefined;
  if (t.method === "GET") for (const [k, v] of Object.entries(rest)) url.searchParams.set(k, String(v));
  else body = JSON.stringify(t.name === "decline_approval" ? { decision: "reject" } : rest);
  const inner = new NextRequest(url, { method: t.method, body, headers: { authorization: req.headers.get("authorization") ?? "", "content-type": "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" } });
  const params = Object.fromEntries((t.pathParams ?? []).map((k) => [k, String(args[k])]));
  const res = await t.handler(inner, { params: Promise.resolve(params) });
  const json = await res.json().catch(() => ({}));
  return { content: [{ type: "text", text: JSON.stringify(json, null, 2) }], structuredContent: json, isError: !res.ok };
}

export async function POST(req: NextRequest) {
  const key = await authenticateApiKey(req.headers.get("authorization"));
  if (!key) return NextResponse.json(rpcErr(null, -32001, "Unauthorized: create an API key under Settings → Developers"), { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="exchange"' } });
  let msg: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
  try { msg = await req.json(); } catch { return NextResponse.json(rpcErr(null, -32700, "Parse error"), { status: 400 }); }
  if (Array.isArray(msg)) return NextResponse.json(rpcErr(null, -32600, "Batching is not supported"), { status: 400 });
  const { id: idv, method, params } = msg;
  if (idv === undefined) return new NextResponse(null, { status: 202 }); // notification (e.g. notifications/initialized)
  switch (method) {
    case "initialize":
      return NextResponse.json(rpc(idv, { protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "amidly", version: "1.0.0" }, instructions: "Tools act on behalf of the key owner's commerce agent. All amounts are integer cents (USD). Purchases and sales that need approval must be approved by the human in the app." }));
    case "ping": return NextResponse.json(rpc(idv, {}));
    case "tools/list": return NextResponse.json(rpc(idv, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }));
    case "tools/call": {
      const t = TOOLS.find((x) => x.name === params?.name);
      if (!t) return NextResponse.json(rpcErr(idv, -32602, `Unknown tool: ${String(params?.name)}`));
      const args = (params?.arguments ?? {}) as Record<string, unknown>;
      for (const p of t.pathParams ?? []) if (typeof args[p] !== "string" || !/^[0-9a-f-]{36}$/.test(args[p] as string)) return NextResponse.json(rpcErr(idv, -32602, `Invalid ${p}`));
      return NextResponse.json(rpc(idv, await callTool(req, t, args)));
    }
    default: return NextResponse.json(rpcErr(idv, -32601, `Method not found: ${method}`));
  }
}

export async function GET() {
  return NextResponse.json({ error: "This MCP server uses JSON responses over POST (no SSE stream)." }, { status: 405, headers: { Allow: "POST" } });
}
