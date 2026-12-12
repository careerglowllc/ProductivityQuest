// Adds the "How relaxed can I be..." quote to the quotes list of alexbaer321@gmail.com (the list saved under "journal-quotes-v1").
// Until a list has been saved the app shows the starter quotes, so those are kept and the new quote goes first.
// Usage: TSX_TSCONFIG_PATH=tsconfig.test.json node -r dotenv/config --import tsx add-quote-relaxed-daily-goal.ts
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { QUOTES_KEY, SEED_QUOTES, type Quote } from "./client/src/lib/quotes";

export const NEW_QUOTES: Quote[] = [
  {
    id: "quote-how-relaxed-can-i-be",
    text: "\u201CHow relaxed can I be while doing everything that needs to be done\u201D is the daily goal that 10x your quality of life.",
    author: "",
    createdAt: "2026-12-12T00:00:00.000Z",
  },
];

// The new quote first, then the list as it is (or the starter quotes when none was saved). A quote already there is not added twice.
export function mergeQuotes(existing: Quote[] | null, additions: Quote[] = NEW_QUOTES): Quote[] {
  const base = existing ?? SEED_QUOTES;
  const have = new Set(base.map((q) => q.id));
  return [...additions.filter((q) => !have.has(q.id)), ...base];
}

async function run() {
  const sql = neon(process.env.DATABASE_URL!);
  const user = await sql`SELECT id FROM users WHERE email = 'alexbaer321@gmail.com' LIMIT 1`;
  if (!user.length) { console.error("User not found"); return; }
  const userId = user[0].id as string;

  const rows = await sql`SELECT value FROM user_kv WHERE user_id = ${userId} AND key = ${QUOTES_KEY} LIMIT 1`;
  const existing = rows.length ? (JSON.parse(rows[0].value as string) as Quote[]) : null;
  const next = mergeQuotes(existing);
  if (next.length === (existing ?? SEED_QUOTES).length) { console.log("The quote is already in the list."); return; }

  await sql`
    INSERT INTO user_kv (user_id, key, value, updated_at)
    VALUES (${userId}, ${QUOTES_KEY}, ${JSON.stringify(next)}, now())
    ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
  console.log(`✅ Quotes list saved: ${next.length} quotes (${existing ? "added to your saved list" : "starter quotes kept"}).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) run().catch(console.error);
