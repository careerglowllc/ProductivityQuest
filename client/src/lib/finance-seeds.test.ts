import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const finances = readFileSync(new URL("../pages/finances.tsx", import.meta.url), "utf8");

test("the cancelled WorkBetterClub Meta Verified badge is no longer added, and a copy left on an account is removed", () => {
  const name = "Meta Verified Instagram Badge (WorkBetterClub)";
  assert.equal(finances.includes(`item: "${name}"`), false, "not created any more");
  assert.ok(finances.includes(`const workBetterClubBadge = financialItems.find(i => i.item === "${name}");`), "matched by its exact name only");
  assert.ok(finances.includes("if (workBetterClubBadge) tasks.push(remove(workBetterClubBadge.id));"));
  assert.ok(finances.includes('item: "Instagram Verified Checkmark (MailWisp)"'), "the MailWisp badge stays");
});

test("Coinbase BTC is set to 0.81346271 on every device by a one-time migration, and is the default everywhere it is read", () => {
  const dashboard = readFileSync(new URL("../pages/dashboard.tsx", import.meta.url), "utf8");
  assert.ok(finances.includes('const MIGRATION_KEY = "nw-migration-20261215-coinbase-btc";'));
  assert.ok(finances.includes('localStorage.setItem("nw-coinbase-btc", "0.81346271");') && finances.includes("setCoinbaseBtcHoldings(0.81346271);"));
  assert.ok(finances.includes('localStorage.getItem("nw-coinbase-btc") || "0.81346271"'));
  assert.ok(dashboard.includes('readNum("nw-coinbase-btc", 0.81346271)'));
  assert.ok(!finances.includes('"nw-coinbase-btc") || "1.01092677"') && !dashboard.includes('"nw-coinbase-btc", 1.01092677'), "no stale default");
});

test("the 2605 Plumbago Ct estimated sale price is $642,000 on every device, and the default everywhere it is read", () => {
  const dashboard = readFileSync(new URL("../pages/dashboard.tsx", import.meta.url), "utf8");
  const migration = finances.indexOf('const MIGRATION_KEY = "nw-migration-20261215-plumbago-value";');
  assert.ok(migration > finances.indexOf('const MIGRATION_KEY = "nw-migration-20260928-plumbago-value";'), "runs after the earlier $645,000 one");
  const body = finances.slice(migration, finances.indexOf("}, []);", migration));
  assert.ok(body.includes('localStorage.setItem("nw-home-value", "642000");') && body.includes("setHomeEstValue(642000);"));
  assert.ok(finances.includes('localStorage.getItem("nw-home-value") || "642000"'));
  assert.ok(dashboard.includes('readNum("nw-home-value", 642000)'));
});
