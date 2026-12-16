import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { COINBASE_SALES, coinbaseBtcTax, coinbaseHistoryHoldings, coinbaseSalesSummary, ledgerBtcTax } from "./btc-tax";

test("the sale brings in what Coinbase paid out and is costed from the oldest Coinbase lots first", () => {
  const s = coinbaseSalesSummary();
  assert.equal(COINBASE_SALES[0].btc, 0.41269825);
  assert.ok(Math.abs(s.btcSold - 0.41269825) < 1e-12);
  assert.ok(Math.abs(s.proceeds - 21587.5) < 0.01, "the $21,587.50 Coinbase paid out after its $412.50 fee");
  // Everything before the last lot ($22,191.13) plus the part of the 2026-07-08 lot ($6,000 for 0.0938 BTC) that was sold.
  assert.ok(Math.abs(s.costBasisSold - (22191.13 + 6000 * (0.08355425 / 0.0938))) < 0.5);
  assert.ok(Math.abs(s.realizedGain - (s.proceeds - s.costBasisSold)) < 1e-6);
});

// Tracked Ledger lots (0.9693134 BTC) that moved to Coinbase on 2026-12-03.
const LEDGER_BTC = 0.9693134;
const LEDGER_COST = 50070.32;

test("Coinbase keeps what was left of the last lot and also holds the lots that came over from the Ledger", () => {
  const coinbase = coinbaseBtcTax(0.010246 + LEDGER_BTC, 51559);
  assert.ok(Math.abs(coinbase.costBasis - (655.37 + LEDGER_COST)) < 1);
});

test("cost of what was sold plus what is on Coinbase now is everything originally put into both wallets", () => {
  const s = coinbaseSalesSummary();
  const coinbase = coinbaseBtcTax(0.010246 + LEDGER_BTC, 51559);
  assert.ok(Math.abs(s.costBasisSold + coinbase.costBasis - (191.13 + 3000 + 2000 + 5000 + 5000 + 7000 + 6000 + LEDGER_COST)) < 1);
});

test("the Ledger has nothing left after the move", () => {
  const ledger = ledgerBtcTax(0, 51559);
  assert.equal(ledger.grossValue, 0);
  assert.equal(ledger.costBasis, 0);
});

test("invested is the exact cost of everything bought, held plus sold, and does not move with the holdings typed in", () => {
  const history = coinbaseHistoryHoldings();
  assert.ok(Math.abs(history.btc - (0.010246 + LEDGER_BTC)) < 1e-6, "what the purchases and the sale leave");
  assert.ok(Math.abs(history.costBasis - (655.37 + LEDGER_COST)) < 0.01);
  const invested = history.costBasis + coinbaseSalesSummary().costBasisSold;
  assert.ok(Math.abs(invested - (191.13 + 3000 + 2000 + 5000 + 5000 + 7000 + 6000 + LEDGER_COST)) < 0.5, "every purchase in both wallets");
  // The tax math scales its lots to the holdings, so it must not be what "invested" reads.
  assert.ok(Math.abs(coinbaseBtcTax(0.81346271, 44465).costBasis - history.costBasis) > 5000);
});

test("Crypto Compare reads invested from the purchase history and says so when holdings and history disagree", () => {
  const page = readFileSync(new URL("../pages/finances.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("costBasis: coinbaseHistory.costBasis + coinbaseSales.costBasisSold"));
  assert.ok(!page.includes("costBasis: coinbaseTax.costBasis + coinbaseSales.costBasisSold"), "not the scaled figure");
  assert.ok(page.includes("const coinbaseUnexplainedBtc = coinbaseBtcHoldings - coinbaseHistory.btc;"));
  assert.ok(page.includes("has no sale recorded, so it counts as a loss until it does."));
  assert.ok(page.includes('{row.gapNote && <p data-testid="coinbase-gap-note"'));
  assert.ok(page.includes('row.costBasis === 0 && worth === 0 ? "—"'), "an empty wallet reads as a dash, not +— (+0.0%)");
});
