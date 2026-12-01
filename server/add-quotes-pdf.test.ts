import test from "node:test";
import assert from "node:assert/strict";
import { NEW_QUOTES, mergeQuotes } from "../add-quotes-inspiration-pdf";
import { PDF_QUOTES } from "../client/src/lib/pdf-quotes";
import { DASHBOARD_QUOTE_MAX_CHARS, SEED_QUOTES, dashboardQuotes, localDay, pickQuoteOfTheDay, shiftDay, type Quote } from "../client/src/lib/quotes";

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

test("the PDF quotes are well-formed, unique and have no leftover typos or markup", () => {
  assert.ok(NEW_QUOTES.length > 150);
  assert.equal(new Set(NEW_QUOTES.map((q) => q.id)).size, NEW_QUOTES.length);
  assert.equal(new Set(PDF_QUOTES.map((q) => normalize(q.text))).size, PDF_QUOTES.length, "no quote is listed twice");
  for (const q of NEW_QUOTES) {
    assert.ok(q.text.trim() && typeof q.author === "string" && !Number.isNaN(Date.parse(q.createdAt)));
    assert.doesNotMatch(q.text, /\\n|\{PlainDealer|&[a-z]+;|\s{2,}/, q.id);
  }
  const text = NEW_QUOTES.map((q) => q.text).join("\n");
  for (const typo of ["abundanc\"", "surrounded yo ", "contentendly", "wouldnt'"]) assert.ok(!text.includes(typo), typo);
  assert.doesNotMatch(text, /\bvery day/);
});

test("authors follow the PDF, with the Stoics under their usual names", () => {
  const author = (start: string) => NEW_QUOTES.find((q) => q.text.startsWith(start))?.author;
  assert.equal(author("When a man does not know what harbor"), "Seneca");
  assert.equal(author("Thus it appears that exile"), "Musonius Rufus");
  assert.equal(author("Difficulty shows what men are"), "Epictetus");
  assert.equal(author("Look within"), "Marcus Aurelius");
  assert.equal(author("Science and spirituality"), "Naval");
  assert.equal(author("You don't try to build a wall"), "Will Smith");
  assert.equal(author("If there is no wind"), "Latin Proverb");
  assert.equal(author("You miss 100%"), "");
});

test("with no saved list the starter quotes are kept and the PDF quotes go first", () => {
  const merged = mergeQuotes(null);
  const skipped = SEED_QUOTES.filter((s) => NEW_QUOTES.some((q) => normalize(q.text) === normalize(s.text))).length;
  assert.equal(merged.length, SEED_QUOTES.length + NEW_QUOTES.length - skipped);
  assert.deepEqual(merged.slice(-SEED_QUOTES.length), SEED_QUOTES);
  assert.equal(merged[0].id, NEW_QUOTES[0].id);
});

test("a saved list keeps everything in it, and quotes it already has are not added again", () => {
  const mine: Quote[] = [
    { id: "mine-1", text: "Be water.", author: "Bruce Lee", createdAt: "2026-10-14T00:00:00.000Z" },
    { id: "mine-2", text: "fate leads the willing, and drags along the reluctant", author: "", createdAt: "2026-10-14T00:00:00.000Z" },
  ];
  const merged = mergeQuotes(mine);
  assert.deepEqual(merged.slice(-2), mine);
  assert.equal(merged.length, NEW_QUOTES.length - 1 + 2);
  assert.equal(merged.filter((q) => normalize(q.text) === normalize("Fate leads the willing and drags along the reluctant")).length, 1);
  assert.equal(mergeQuotes([]).length, NEW_QUOTES.length, "an emptied list gets all of them");
});

test("running it again adds nothing twice", () => {
  const once = mergeQuotes(null);
  assert.deepEqual(mergeQuotes(once), once);
});

test("the dashboard only picks quotes up to the character limit, while the full list keeps the long ones", () => {
  const all = mergeQuotes(null);
  const short = dashboardQuotes(all);
  assert.ok(all.some((q) => q.text.length > DASHBOARD_QUOTE_MAX_CHARS), "long quotes are in the list");
  assert.ok(short.length > 50 && short.length < all.length);
  assert.ok(short.every((q) => q.text.length <= DASHBOARD_QUOTE_MAX_CHARS));

  let history = {};
  const shown = new Set<string>();
  for (let i = 0; i < 120; i++) {
    const day = shiftDay("2026-12-01", i);
    const result = pickQuoteOfTheDay(all, day, history);
    history = result.history;
    assert.ok(result.quote && result.quote.text.length <= DASHBOARD_QUOTE_MAX_CHARS, day);
    shown.add(result.quote!.id);
  }
  assert.ok(shown.size > 60, "a good spread of the short quotes is shown");
  assert.equal(localDay(new Date(2026, 11, 1)), "2026-12-01");
});

test("a long quote already remembered for today is replaced by a short one", () => {
  const all = mergeQuotes(null);
  const long = all.find((q) => q.text.length > DASHBOARD_QUOTE_MAX_CHARS)!;
  const { quote, history } = pickQuoteOfTheDay(all, "2026-12-02", { "2026-12-02": long.id });
  assert.ok(quote!.text.length <= DASHBOARD_QUOTE_MAX_CHARS);
  assert.equal(history["2026-12-02"], quote!.id);
});

test("when too few quotes are short, every quote stays eligible so the no-repeat rule still works", () => {
  const longOnes = (n: number): Quote[] => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, text: "x".repeat(DASHBOARD_QUOTE_MAX_CHARS + 10 + i), author: "", createdAt: "" }));
  assert.equal(dashboardQuotes(longOnes(5)).length, 5);
  const mixed = [...longOnes(5), { id: "s1", text: "Short.", author: "", createdAt: "" }];
  assert.equal(dashboardQuotes(mixed).length, 6);
});
