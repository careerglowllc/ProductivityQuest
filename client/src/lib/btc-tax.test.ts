import assert from "node:assert/strict";
import { test } from "node:test";
import { COINBASE_SALES, coinbaseBtcTax, coinbaseSalesSummary, ledgerBtcTax } from "./btc-tax";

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
