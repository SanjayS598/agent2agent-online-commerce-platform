/** Ad-hoc SQL against the linked project (dev tooling): npx tsx scripts/sql.ts "select 1" */
import { sql } from "./migrate";
for (const q of process.argv.slice(2)) console.table(await sql(q));
