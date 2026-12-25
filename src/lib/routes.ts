/** First path segments that need an account. Signed-out visitors go to sign in; any other unknown address gets the 404 page. */
export const MEMBER_ROUTES = ["admin", "connections", "home", "inventory", "labels", "listings", "marketplace", "missions", "more", "negotiations", "onboarding", "pro", "profile", "settings", "transactions", "verify-payment", "wallet", "wishlist"];
/** First path segments anyone can open. `tests/routes.test.ts` fails if a page is in neither list. */
export const OPEN_ROUTES = ["", "auth", "contact", "cookies", "developers", "fees", "forgot", "legal", "login", "offer", "pricing", "privacy", "prohibited-items", "returns", "signup", "suspended", "terms", "track"];

export const needsSignIn = (path: string) => MEMBER_ROUTES.includes(path.split("/")[1] ?? "");

/** Where someone goes right after creating an account. Offer pages finish the setup themselves; everyone else gets the full one. */
export const afterSignup = (next: string) => (/^\/offer\/[0-9a-f-]{36}$/.test(next) ? next : "/onboarding");

export const POLICIES = [
  { href: "/terms", label: "Terms" }, { href: "/privacy", label: "Privacy" }, { href: "/cookies", label: "Cookies" },
  { href: "/returns", label: "Returns and disputes" }, { href: "/prohibited-items", label: "Prohibited items" }, { href: "/contact", label: "Contact" },
];
