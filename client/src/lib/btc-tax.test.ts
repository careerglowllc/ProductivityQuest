import assert from "node:assert/strict";
import { test } from "node:test";
import { COINBASE_SALES, coinbaseBtcTax, coinbaseSalesSummary } from "./btc-tax";

test("the sale brings in what Coinbase paid out and is costed from the oldest Coinbase lots first", () => {
  const s = coinbaseSalesSummary();
  assert.equal(COINBASE_SALES[0].btc, 0.41269825);
  assert.ok(Math.abs(s.btcSold - 0.41269825) < 1e-12);
  assert.ok(Math.abs(s.proceeds - 21587.5) < 0.01, "the $21,587.50 Coinbase paid out after its $412.50 fee");
  // Everything before the last lot ($22,191.13) plus the part of the 2026-07-08 lot ($6,000 for 0.0938 BTC) that was sold.
  assert.ok(Math.abs(s.costBasisSold - (22191.13 + 6000 * (0.08355425 / 0.0938))) < 0.5);
  assert.ok(Math.abs(s.realizedGain - (s.proceeds - s.costBasisSold)) < 1e-6);
});

test("what is left in Coinbase keeps the cost of the part of the last lot that was not sold", () => {
  const left = coinbaseBtcTax(0.01092677, 51559);
  assert.ok(Math.abs(left.costBasis - 698.94) < 1);
});

test("cost of what was sold plus what is left is what was originally put in", () => {
  const s = coinbaseSalesSummary();
  const left = coinbaseBtcTax(0.010246, 51559);
  assert.ok(Math.abs(s.costBasisSold + left.costBasis - (191.13 + 3000 + 2000 + 5000 + 5000 + 7000 + 6000)) < 0.5);
});
