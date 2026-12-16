import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./finances.tsx", import.meta.url), "utf8");
const count = (text: string) => source.split(text).length - 1;
const tab = source.slice(source.indexOf('<TabsContent value="credit-cards"'), source.indexOf('<TabsContent value="accounts"'));

// The Discover cards are listed in four places: the tab, its export sheet, and the Discover account on the Accounts tab and its export.
test("Discover it® Chrome is a credit card on the Credit Cards tab, in the export and in the Discover account", () => {
  const name = "Discover it® Chrome";
  assert.equal(count(`name: "${name}"`), 2, "the tab and the Credit Cards export sheet");
  const card = tab.slice(tab.indexOf(`name: "${name}"`));
  assert.ok(card.slice(0, card.indexOf("},")).includes('issuer: "Discover"'));
  assert.match(card.slice(0, card.indexOf("},")), /type: "Credit Card/);
  assert.ok(card.slice(0, card.indexOf("},")).includes('status: "active"'));
  assert.match(source, new RegExp(`type: "Credit Card[^"]*", status: "active", notes: ""`));
  assert.equal(count(`Discover it® Cash Back · Discover it® Chrome"`), 2, "listed under the Discover account and its export");
});

test("the Discover It Cashboard Card is no longer listed anywhere", () => {
  assert.equal(source.includes("Cashboard"), false);
});

// Listed in four places: the tab, its export sheet, and the Synchrony account on the Accounts tab and its export.
test("TJX Rewards® Platinum Mastercard is an active Synchrony card on the Credit Cards tab, in the export and in the accounts", () => {
  const name = "TJX Rewards® Platinum Mastercard";
  assert.equal(count(`name: "${name}"`), 4, "tab, Credit Cards export, Accounts tab, Accounts export");
  const card = tab.slice(tab.indexOf(`name: "${name}"`));
  const fields = card.slice(0, card.indexOf("},"));
  assert.ok(fields.includes('issuer: "Synchrony"') && fields.includes('status: "active"'));
  assert.match(source, new RegExp(`name: "${name}", issuer: "Synchrony", type: "[^"]+", status: "active", notes: ""`));
  assert.match(source, new RegExp(`name: "${name}", institution: "Synchrony", detail: "[^"]+", category: "Credit", status: "active"`));
  assert.ok(source.includes('name: "Bank of America Card"') && source.includes('name: "Optum HSA Debit Card **3290"'), "the cards around it stay");
});

test("the existing Discover card stays and every card on the tab has a unique name", () => {
  assert.ok(source.includes('name: "Discover it® Cash Back"'));
  const names = Array.from(tab.matchAll(/^\s+name: "([^"]+)",$/gm), (m) => m[1]);
  assert.ok(names.length >= 12);
  assert.equal(new Set(names).size, names.length);
});
