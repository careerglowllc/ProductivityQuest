import test from "node:test";
import assert from "node:assert/strict";
import { NEW_QUOTES, mergeQuotes } from "../add-quote-arrow-let-go";
import { DASHBOARD_QUOTE_MAX_CHARS, SEED_QUOTES, type Quote } from "../client/src/lib/quotes";

test("the quote says what was given", () => {
  assert.equal(NEW_QUOTES.length, 1);
  assert.equal(NEW_QUOTES[0].text, "You can aim forever but the arrow only flies when you let go.");
  assert.ok(NEW_QUOTES[0].text.length <= DASHBOARD_QUOTE_MAX_CHARS);
});

test("it goes first, keeps the rest of the list, and is not added twice", () => {
  assert.equal(mergeQuotes(null)[0].id, "quote-arrow-only-flies-when-you-let-go");
  assert.deepEqual(mergeQuotes(null).slice(1), SEED_QUOTES);
  const mine: Quote[] = [{ id: "mine-1", text: "Be water.", author: "Bruce Lee", createdAt: "2026-10-14T00:00:00.000Z" }];
  const once = mergeQuotes(mine);
  assert.deepEqual(once.slice(1), mine);
  assert.equal(mergeQuotes(once).length, once.length);
});
