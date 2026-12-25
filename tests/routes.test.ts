import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { afterSignup, MEMBER_ROUTES, needsSignIn, OPEN_ROUTES, POLICIES } from "@/lib/routes";

const app = path.join(import.meta.dirname, "../src/app");
const pages = readdirSync(app, { recursive: true, encoding: "utf8" }).filter((f) => path.basename(f) === "page.tsx").map((f) => f.split(path.sep));

describe("routes", () => {
  it("puts every page in exactly one of the two lists", () => {
    for (const p of pages) {
      const first = p.find((s) => !s.startsWith("(")) ?? "", seg = first === "page.tsx" ? "" : first;
      expect([MEMBER_ROUTES.includes(seg), OPEN_ROUTES.includes(seg)].filter(Boolean), p.join("/")).toHaveLength(1);
      if (p[0] === "(app)") expect(MEMBER_ROUTES, p.join("/")).toContain(seg);
    }
  });
  it("protects nested pages and leaves unknown addresses to the 404 page", () => {
    expect(needsSignIn("/transactions/abc")).toBe(true);
    expect(needsSignIn("/homes")).toBe(false);
    expect(needsSignIn("/nope")).toBe(false);
    for (const p of POLICIES) expect(needsSignIn(p.href)).toBe(false);
  });
});

describe("after signing up", () => {
  const id = "0b9f7c1e-1111-4222-8333-444455556666";
  it("goes back to the offer they came for, and nowhere else", () => {
    expect(afterSignup(`/offer/${id}`)).toBe(`/offer/${id}`);
    for (const n of ["/home", "/settings", "//evil.com", `//evil.com/offer/${id}`, `/offer/${id}/../../admin`, "https://evil.com", "/offer/"]) expect(afterSignup(n), n).toBe("/onboarding");
  });
});
