import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/** People found it unclear when "it" meant their agent, since "it" is also the item, the offer and the listing. */
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
const VAGUE = [
  /\b[Yy]our agent\b[^"`<>{}]{0,140}[.:] It(?:'s|&apos;s)?\b/, // a new sentence that starts by pointing back at the agent
  /\b(?:[Tt]ell|[Ll]et|have) it (?:what|to|something|ask|buy|sell)\b/,
  /\bon its own\b/,
];

it("names the agent instead of calling it \"it\"", () => {
  const found = files("src").flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) => (/^\s*(\/\/|\*|\/\*)/.test(l) ? [] : VAGUE.filter((v) => v.test(l.replace(/\s\/\/\s.*$/, ""))).map((v) => `${f}:${i + 1} ${l.match(v)![0]}`))));
  expect(found).toEqual([]);
});
