// Adds the quotes from the "Inspiration Quotes" PDF to the quotes list of alexbaer321@gmail.com (the list saved under "journal-quotes-v1").
// Until a list has been saved the app shows the starter quotes, so those are kept. The new quotes go first, like quotes added on the page.
// Quotes already in the list (same words, ignoring case and punctuation) are skipped, so running it twice adds nothing.
// Usage: TSX_TSCONFIG_PATH=tsconfig.test.json node -r dotenv/config --import tsx add-quotes-inspiration-pdf.ts
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { QUOTES_KEY, SEED_QUOTES, type Quote } from "./client/src/lib/quotes";
import { PDF_QUOTES } from "./client/src/lib/pdf-quotes";

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const NEW_QUOTES: Quote[] = PDF_QUOTES.map((q, i) => ({
  id: `quote-pdf-${String(i + 1).padStart(3, "0")}`,
  text: q.text,
  author: q.author ?? "",
  ...(q.source ? { source: q.source } : {}),
  createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, 0, i)).toISOString(),
}));

// The new quotes first (in PDF order), then the list as it is (or the starter quotes when none was saved).
export function mergeQuotes(existing: Quote[] | null, additions: Quote[] = NEW_QUOTES): Quote[] {
  const base = existing ?? SEED_QUOTES;
  const have = new Set(base.map((q) => normalize(q.text)));
  const ids = new Set(base.map((q) => q.id));
  const fresh = additions.filter((q) => {
    const key = normalize(q.text);
    if (have.has(key) || ids.has(q.id)) return false;
    have.add(key);
    return true;
  });
  return [...fresh, ...base];
}

async function run() {
  const sql = neon(process.env.DATABASE_URL!);
  const user = await sql`SELECT id FROM users WHERE email = 'alexbaer321@gmail.com' LIMIT 1`;
  if (!user.length) { console.error("User not found"); return; }
  const userId = user[0].id as string;

  const rows = await sql`SELECT value FROM user_kv WHERE user_id = ${userId} AND key = ${QUOTES_KEY} LIMIT 1`;
  const existing = rows.length ? (JSON.parse(rows[0].value as string) as Quote[]) : null;
  const next = mergeQuotes(existing);
  const before = (existing ?? SEED_QUOTES).length;
  if (next.length === before) { console.log("All the PDF quotes are already in the list."); return; }

  await sql`
    INSERT INTO user_kv (user_id, key, value, updated_at)
    VALUES (${userId}, ${QUOTES_KEY}, ${JSON.stringify(next)}, now())
    ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
  console.log(`✅ Quotes list saved: ${next.length} quotes (${next.length - before} added to ${existing ? "your saved list" : "the starter quotes"}).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) run().catch(console.error);
