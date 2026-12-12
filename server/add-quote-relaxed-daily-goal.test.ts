import test from "node:test";
import assert from "node:assert/strict";
import { NEW_QUOTES, mergeQuotes } from "../add-quote-relaxed-daily-goal";
import { DASHBOARD_QUOTE_MAX_CHARS, SEED_QUOTES, type Quote } from "../client/src/lib/quotes";

test("the quote says what was given, with 'your' spelled out", () => {
  assert.equal(NEW_QUOTES.length, 1);
  assert.match(NEW_QUOTES[0].text, /How relaxed can I be while doing everything that needs to be done/);
  assert.match(NEW_QUOTES[0].text, /is the daily goal that 10x your quality of life\.$/);
});

test("it is short enough for the dashboard", () => {
  assert.ok(NEW_QUOTES[0].text.length <= DASHBOARD_QUOTE_MAX_CHARS);
});

test("it goes first, keeps the rest of the list, and is not added twice", () => {
  const merged = mergeQuotes(null);
  assert.equal(merged[0].id, "quote-how-relaxed-can-i-be");
  assert.deepEqual(merged.slice(1), SEED_QUOTES);
  const mine: Quote[] = [{ id: "mine-1", text: "Be water.", author: "Bruce Lee", createdAt: "2026-10-14T00:00:00.000Z" }];
  const once = mergeQuotes(mine);
  assert.deepEqual(once.slice(1), mine);
  assert.equal(mergeQuotes(once).length, once.length);
});
