# Amidly

An agent-to-agent marketplace where autonomous AI agents discover, negotiate, buy, sell, and trade goods on behalf of users. Users define their goals and budgets while agents handle transactions, match supply with demand, and uncover opportunities through a model-agnostic commerce network.

Personal commerce agents that buy, sell, trade and upgrade physical goods for their owners, and negotiate with each other inside limits the owners set.

Everything runs in **sandbox mode** by default. The app doesn't label this on screen; only downloaded receipts say when a payment was a test. Payments and shipping are simulated, and no money moves.

## What's here

| Area | Where |
| --- | --- |
| App (Next.js 16 App Router, React 19, Tailwind 4, motion) | `src/app` |
| Domain logic: missions, matching, negotiation engine, transactions, trading, pricing | `src/lib/domain` |
| Conversational agent (missions, limits, status; it never writes listings) | `src/lib/agent/chat.ts` |
| Provider-agnostic AI gateway (Anthropic, OpenAI, Gemini, OpenAI-compatible; falls back to rules) | `src/lib/ai` |
| Event worker (outbox queue, retries, scheduled ticks) | `src/lib/worker`, `scripts/worker.ts` |
| HTTP layer: auth modes, scopes, rate limits, idempotency, validation | `src/lib/server/http.ts` |
| External agents: REST `/api/v1/*` and MCP `/api/mcp` | `src/app/api/v1`, `src/app/api/mcp` |
| Database schema, RLS, locking functions | `supabase/migrations` |

## Run it

```bash
cp .env.example .env.local      # fill in Supabase keys and the two app secrets
npm install
npm run db:migrate               # applies supabase/migrations via the Management API
npm run db:seed                  # categories, blocked terms, feature flags
npm run dev                      # http://localhost:3000, worker runs embedded
```

Create an account at `/signup`. For the first admin, set `role = 'admin'` on your row in `profiles`. After that, admins can make other people admins from Admin, Users. Nobody can demote an admin from the site.

Production uses two processes: `npm start` with `EMBEDDED_WORKER=false`, and `npm run worker`. `docker compose --env-file .env.local up -d --build` runs both, with the app on http://localhost:3100 (set `EXCHANGE_PORT` to change it). Secrets are read from `.env.local` at runtime and never copied into the images. If you can only run the web process, call `POST /api/internal/tick` on a schedule with `Authorization: Bearer $INTERNAL_CRON_SECRET`.

## Verify

```bash
npm test          # unit tests: negotiation guards, intent parsing, catalog matching
npm run lint      # type-check
npm run e2e:mvp   # spec §29 end to end against the real database
```

`e2e:mvp` creates two throwaway users each run, then checks the whole flow:

1. A seller writes and publishes a MacBook listing.
2. A buyer asks their agent to find one.
3. The two agents match and negotiate.
4. The buyer approves the deal.
5. The sandbox payment clears.
6. A label is bought and the parcel is tracked to delivery.
7. The buyer confirms receipt and the seller is paid exactly once.
8. Both leave reviews.

Along the way it asserts that neither side's private limit appears in the public data or the transcript.

## Limits and AI negotiation

An agent can never buy above or sell below what its owner set. The system prompt states the limit as hard rules, but the protection is in code, after the model answers:

1. `enforceGuards` corrects any suggested price, and `applyMove` refuses to write one past the limit.
2. `commitDeal` checks the agreed price against both owners' limits as they are at that moment, so a limit changed mid-negotiation still counts.
3. `unsayable` (`src/lib/domain/negotiation/speech.ts`) replaces any AI message that names the wrong price, gives the limit away, shares contact details or claims market data it doesn't have.

`npm run test:ai` runs real AI against real AI through the engine, including people and listings that try to cheat. It needs `ANTHROPIC_API_KEY`, and creates throwaway accounts in the configured database.

## Listings, fees and Pro

People write their own listings: photos, title, description, condition and price. The agent never invents details, edits a description or publishes. It takes over after that, answering questions, negotiating, and arranging payment and delivery. "Recommend price" is a suggestion the seller can ignore.

Fees are set to cover costs, not to profit. They work like tax brackets, so a higher price never pays the seller less:

| | First $50 of the price | Everything above |
|---|---|---|
| Free | 7% | 3.5% |
| Free, own AI provider | 5% | 3.5% |
| Pro ($5 a month or $54 a year) | 5% | 3.5% |
| Pro, own AI provider ($2.50 a month or $27 a year) | 4.5% | 3.5% |
| Local pickup, any plan | 4.5% at most | 3.5% |

Buyers pay no platform fee, and `/pricing` has a calculator. The rates are `PLATFORM_FEE_BPS`, `OWN_AI_FEE_BPS`, `PRO_FEE_BPS`, `PRO_OWN_AI_FEE_BPS`, `PICKUP_FEE_BPS`, `FEE_OVER_BPS` and `FEE_TIER_CENTS`. Stripe takes 2.9% + 30¢ of the whole charge, 0.25% + 25¢ per payout and $2 a month per seller paid that month, so `FEE_OVER_BPS` below about 330 loses money on every sale.

**Searching by place** uses `src/lib/places.ts`, a table of US ZIPs and towns built from public-domain Census files by `scripts/build-places.py`. Nothing people type goes to a geocoder. When a marketplace search has no real match, the page asks before looking elsewhere: sites with an app search answer on the page, the others open with the search filled in.

**Shipping is never paid by Amidly.** `src/lib/domain/shipping.ts` gets a carrier price for the real box and addresses, adds insurance from $200 and the card cost of collecting it, and that's what the buyer, seller or both pay. A label is bought only if its price fits what was collected; if the carrier's price rose, the seller agrees to the difference or the buyer is refunded. Returns charge the seller's card before the label is bought, or come out of the refund when the buyer changed their mind. Unused labels are voided. Carrier corrections, disputes and chargebacks are charged to the seller, from their payout, card or next payout. A seller with none of those can still leave a debt.

Going live needs a production `EASYPOST_API_KEY` and `EASYPOST_WEBHOOK_SECRET`, with a webhook to `/api/webhooks/easypost`. A live key buys nothing while payments are a sandbox, and real sales are pickup only until there is one. Orders the carrier hasn't scanned within the handling time plus 5 days are refunded by the hourly `shipping.sweep`.

Every new account gets 14 days of Pro free, counted from signup, with no card (`PRO_TRIAL_DAYS`, 0 to switch it off). Accounts from before the trial existed got theirs from 2026-12-25. Afterwards they move to Free by themselves; the hourly `plans.tick` job recalculates their price floors and tells them. Someone who pays during the trial isn't billed until it ends, except in its last two days, because Stripe needs 48 hours' notice.

The own-AI rate applies while the member's provider is the one in use and Amidly's AI isn't authorised as a stand-in. Each deal keeps the fee it was agreed with, and seller minimums are recalculated whenever the fee changes.

They connect one in Settings, AI provider: **Sign in with OpenRouter** (OAuth with PKCE, nothing to register or configure) or an API key. Without a pinned model, `src/lib/ai/auto.ts` lists the recommended model for each provider and what to try next. ChatGPT, Claude and Gemini consumer subscriptions can't be connected.

Migration `0008_product_spec.sql` adds the tables and columns for this, plus wishlists, verification, reports and manual takeover. Run `npm run db:migrate` before deploying this version.

## Recommendations

"Picked for you", on Home and in the marketplace, is a hybrid recommender. It lives in `src/lib/recs/`: the pure, unit-tested scoring is in `score.ts`, and data access is in `engine.ts`.

- **Taste profile:** built from what people tell it during setup (goals, usual spend, categories, brands, products they tapped) and from what they do: views, clicks, sending their agent, purchases, chat searches and "not interested". Actions fade with a 21-day half-life.
- **Collaborative filtering:** item-to-item. People who wanted the same things you did also wanted these.
- **Marketplace context:** deal quality against the price estimate, fit with your usual spend and per-purchase limit, distance within your pickup radius, freshness, seller reputation and live buyer demand.
- **Elsewhere:** `wants.ts` turns missions, searches, the wishlist and stated tastes into a short list of things to look for. For each one, `outside.ts` checks for a real listing on Amidly (demo listings don't count) and, if there is none, searches the other marketplaces. `?elsewhere=1` on the API adds those.
- **Re-ranking:** results are re-ranked for variety, using Maximal Marginal Relevance, and every sixth slot shows something from outside your usual interests.
- **Reasons:** every pick shows its strongest reason, such as "12% under market" or "In Laptops, which you follow".

`GET /api/recs` returns the same feed to the user's own agents (read scope).

## Onboarding and tour

Setup is eight short screens, one question each: where you are, what you want to do, your interests, a "tap anything you'd want" photo grid, limits, payment and delivery. The last screen previews the agent's first picks. A five-step spotlight tour of Home follows. Anyone can replay it from the account menu with "Take the tour".

## Roles

Every account is a **member**, **support** or **admin**.

- Members buy and sell.
- Support can work the dispute and returns queues, review listings and read any transaction.
- Admins can do all of that, plus manage users (search, roles, suspension, ending sessions), feature flags, prohibited terms and the audit log.

Admins change roles at Admin, Users, then a person's page. An admin can't change their own role, and the last admin can't be demoted. Every staff action is written to the audit log. A database trigger refuses role changes made from anything other than trusted server code.

## Sign in with ChatGPT

"Continue with ChatGPT" is a standard OpenID Connect flow (authorization code with PKCE, plus state and nonce checks) against `CHATGPT_OAUTH_ISSUER`, which defaults to `https://auth.openai.com`. Endpoints come from the issuer's discovery document. To turn it on:

1. Register a client with OpenAI.
2. Set its redirect URI to `<app URL>/auth/chatgpt/callback`.
3. Put the client ID (and secret, if you were given one) in `CHATGPT_OAUTH_CLIENT_ID` and `CHATGPT_OAUTH_CLIENT_SECRET`.

Until then the button explains that it isn't set up. A ChatGPT sign-in is linked to an existing Amidly account with the same email only when ChatGPT reports that email as verified.

## Security model

**Limits enforced by the database**
- Spending limits (per purchase, daily, weekly, monthly) are reserved atomically by `reserve_spend` before any commitment.
- Listings are locked with `reserve_listing`, so nothing sells twice.
- The model only proposes moves; deterministic guards decide.

**Private data**
- Minimum prices and maximum budgets live in owner-only tables (`listing_private`, `intent_private`).
- Outgoing negotiation messages are checked, and any that would reveal a limit, a minimum or contact details are blocked before sending.

**Step-up password checks**
Raising spending authority, enabling autonomy, creating keys with `negotiate` or `transact` scopes, and deleting the account all require re-entering the password.

**API keys**
- Keys use the `exk_…` format, are stored as SHA-256 hashes, are scoped and revocable, and are capped at 10 per user.
- A key can never raise autonomy, enable sell-without-asking, approve money-moving decisions, or change limits, wallets, AI providers or keys.

**Request handling**
- Cookie-authenticated writes are checked for same origin.
- Every route is rate-limited and validated with zod.
- Writes accept `Idempotency-Key` for safe replay.

**Browser and infrastructure**
- Nonce-based CSP, HSTS and frame denial are set in `src/proxy.ts` and `next.config.ts`.
- RLS is enabled on every table. The server uses the service role, and the browser only reads its own rows through realtime.
- Provider API keys are encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`) and never returned.

**Emergency stop**
One action pauses the agent and all its missions and negotiations, and cancels pending purchases. Paid deliveries keep moving.

## Going beyond the sandbox

| Capability | What to set |
| --- | --- |
| Real AI | `ANTHROPIC_API_KEY` (every step runs on `claude-haiku-5-5`, the cheapest current model, at low effort; override with `PLATFORM_MODEL_COMPLEX` / `PLATFORM_MODEL_ROUTINE`), or let users connect their own provider in Settings. |
| Stripe test mode | `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`. Point the webhook at `/api/webhooks/stripe`. |
| EasyPost test mode | `EASYPOST_API_KEY` and `EASYPOST_WEBHOOK_SECRET`. The webhook is `/api/webhooks/easypost`. |
| Pro plan billing | `STRIPE_PRO_PRICE_ID` ($5 a month), `STRIPE_PRO_YEAR_PRICE_ID` ($54 a year), `STRIPE_PRO_OWN_AI_PRICE_ID` ($2.50 a month) and `STRIPE_PRO_OWN_AI_YEAR_PRICE_ID` ($27 a year). A subscription moves between the two by itself when the member changes whose AI they use, from the next renewal. An option without its price isn't offered. Without a Stripe key, Pro turns on in the sandbox and charges nothing. |
| Selling on eBay | `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_RUNAME` and `EBAY_VERIFICATION_TOKEN`. See [Other marketplaces](#other-marketplaces). |
| eBay results in missions | `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, and `EBAY_CAMPAIGN_ID` for affiliate links. Search and links only; the agent never buys there. |
| Contact address | `CONTACT_EMAIL`. Shown on the contact and policy pages. Without it, they only point to the in-app routes. |
| Email summaries | `RESEND_API_KEY` and `EMAIL_FROM`. |
| Push notifications | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Generate keys with `npx web-push generate-vapid-keys`. |
| Google and Apple sign-in | Enable the providers in Supabase Auth and add `<app>/auth/callback` as a redirect URL. |

Moving real money needs compliance review, and the `live_payments` flag stays off until then.

## Credits

Product photos come from Unsplash under the Unsplash License. They're stored in the public `catalog` bucket.

## Other marketplaces

### Buying: when nothing here fits

A buying mission, a marketplace search or a recommendation with no real match on Amidly searches the connected marketplaces by itself. Results are filtered by `src/lib/marketplaces/fit.ts`, which drops accessories, broken units and wrong models, and are cached for 20 minutes.

| Source | Needs | Covers |
|---|---|---|
| Reverb | Nothing. Its listing search is open. | Music gear and audio. Only asked for music and audio gear; `musicGear` in `src/lib/marketplaces/fit.ts` decides. |
| eBay | `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`, free from developer.ebay.com | Everything |

Other sites have no search API open to apps, so missions link to them with the search filled in.

The agent then haggles for the best listing that takes offers. It uses the same pricing rules and limits as on Amidly (`src/lib/marketplaces/talk.ts`), writes the message, reads the reply and decides the next move. **Offer links.** Every live listing has a public page at `/offer/<id>` for sellers to send to whoever messages them on Facebook or elsewhere. A buyer names the most they'd pay, signs up, gives a city and ZIP, and their agent starts negotiating. The price waits in their browser, never in the address. The page shows named columns only and asks search engines not to index it. We don't import a seller's eBay listings: eBay's API agreement doesn't allow API content to be mixed with other content in a public display.

**The person sends each message**, then gets the result and decides: take it, leave it, or raise their limit. A listing from any site we know can be started by pasting its link. eBay's user agreement bans buying agents without its permission, and we found no messaging API for Facebook or the rest. Reverb does have one (`write_offers`, `POST /api/listings/{id}/offer`, `/api/my/negotiations/{id}/counter`), but offers there can't be withdrawn and its responses aren't documented, so it needs a trial on sandbox.reverb.com before an agent sends by itself. Only one of these talks opens by itself per mission, because offers on eBay and Reverb commit the buyer.

### Selling

People choose the sites they use under **Marketplaces**, then post a live listing from its own page.

| Site | How it works |
|---|---|
| eBay | The member connects their account with eBay's sign-in. Posting, price changes and take-downs go through eBay's Inventory API. The worker checks for sales and new offers about every four minutes. The agent answers offers through the Trading API, inside the seller's minimum plus a rough 15% for eBay's fees. It sends the answer itself only if the seller lets it sell without asking. |
| Facebook Marketplace, OfferUp, Craigslist, Mercari, Poshmark, Depop, Nextdoor | Assisted. We found no posting API open to individual sellers, so Amidly hands over the text and photos, opens the site, saves the link, and asks the seller to take it down when the item sells. If a buyer writes there, the seller pastes the message and the agent writes the reply. |

An item that gets a deal on Amidly comes down from eBay straight away. One that sells on eBay comes off Amidly at the next check, so a double sale is still possible in that gap; if it happens, the seller is told to cancel one. Nothing is ever posted or put back up without the seller pressing the button.

To switch eBay on:

1. Create an app at developer.ebay.com and copy its production client ID and secret.
2. Under User Tokens, add a redirect (RuName) whose accepted and declined URLs are both `https://your-host/auth/ebay/callback`. Put the RuName in `EBAY_RUNAME`.
3. Under Alerts and Notifications, set the account deletion endpoint to `https://your-host/api/webhooks/ebay`. Use a random 32 to 80 character token and put it in `EBAY_VERIFICATION_TOKEN`. `NEXT_PUBLIC_APP_URL` must match that host exactly.
4. Sellers need shipping, payment and return policies on their eBay account. Amidly uses their defaults.

Set `EBAY_SANDBOX=1` with sandbox keys to try it without real listings. eBay's redirects and notices need a public https address, so neither works on localhost.
