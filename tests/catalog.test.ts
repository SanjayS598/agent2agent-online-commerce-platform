import { describe, expect, it } from "vitest";
import { identifyProduct, specQuestion } from "@/lib/catalog";

describe("identifyProduct", () => {
  it.each([
    [`MacBook Air 13" M4, 16GB`, "macbook-air-m4-13"],
    ["macbook air 13-inch m4", "macbook-air-m4-13"],
    ["M4 MacBook Air", "macbook-air-m4-13"],
    ["Find me a MacBook Air M4 under $830", "macbook-air-m4-13"],
  ])("recognises %s", (text, key) => expect(identifyProduct(text)?.product.key).toBe(key));
  it("prefers the more specific product", () => expect(identifyProduct("MacBook Pro 14 M4")?.product.key).toBe("macbook-pro-14-m4"));
  it("returns null for unknown items", () => expect(identifyProduct("hand-knitted scarf")).toBeNull());
});

describe("specQuestion", () => {
  it("uses plural agreement and friendly labels", () => {
    expect(specQuestion("dimensions")).toBe("What are the dimensions?");
    expect(specQuestion("storage_gb")).toBe("What is the storage?");
    expect(specQuestion("accessories")).toBe("What's included?");
  });
});
