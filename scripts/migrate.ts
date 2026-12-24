/**
 * Applies supabase/migrations/*.sql in order through the Supabase Management API.
 * Tracks applied files in public._migrations (service-role only).
 */
import { config } from "dotenv";
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
config({ path: ".env.local" });

const ref = process.env.SUPABASE_PROJECT_REF!;
const token = process.env.SUPABASE_ACCESS_TOKEN!;
if (!ref || !token) throw new Error("SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN are required");

export async function sql<T = unknown>(query: string): Promise<T[]> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL failed (${res.status}): ${text}`);
  return text ? (JSON.parse(text) as T[]) : [];
}

async function main() {
  await sql(`create table if not exists public._migrations (name text primary key, checksum text not null, applied_at timestamptz not null default now());
             alter table public._migrations enable row level security;
             revoke all on public._migrations from anon, authenticated;`);
  const applied = new Map((await sql<{ name: string; checksum: string }>("select name, checksum from public._migrations")).map((r) => [r.name, r.checksum]));
  const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    const body = readFileSync(`supabase/migrations/${f}`, "utf8");
    const checksum = createHash("sha256").update(body).digest("hex").slice(0, 16);
    if (applied.has(f)) {
      if (applied.get(f) !== checksum) console.warn(`! ${f} changed after being applied (add a new migration instead)`);
      continue;
    }
    process.stdout.write(`→ applying ${f} … `);
    const name = f.replace(/'/g, "''");
    await sql(`begin;\n${body}\n;insert into public._migrations(name, checksum) values ('${name}', '${checksum}');\ncommit;`);
    console.log("ok");
  }
  console.log("migrations up to date");
}

if (process.argv[1]?.endsWith("migrate.ts")) main().catch((e) => { console.error(e.message); process.exit(1); });
