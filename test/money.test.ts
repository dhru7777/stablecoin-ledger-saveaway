import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatUnits,
  parseDecimalToUnits,
  usdValueFromAmountAndPrice,
  USDC_DECIMALS,
  USD_DECIMALS,
} from "../src/money.ts";

test("100 USDC at $1.00 is $100 in integer base units", () => {
  const amountUnits = parseDecimalToUnits("100", USDC_DECIMALS);
  const priceUnits = parseDecimalToUnits("1.00", USD_DECIMALS);

  assert.equal(amountUnits, 100_000_000n);
  assert.equal(priceUnits, 1_000_000n);

  // 100_000_000 * 1_000_000 / 1_000_000 = 100_000_000 micro-USD
  const usdUnits = usdValueFromAmountAndPrice(amountUnits, priceUnits);
  assert.equal(usdUnits, 100_000_000n);
  assert.equal(formatUnits(usdUnits, USD_DECIMALS), "100.000000");
});

test("100 USDC at $0.99 is $99 without floating point", () => {
  const amountUnits = parseDecimalToUnits("100", USDC_DECIMALS);
  const priceUnits = parseDecimalToUnits("0.99", USD_DECIMALS);
  const usdUnits = usdValueFromAmountAndPrice(amountUnits, priceUnits);

  assert.equal(priceUnits, 990_000n);
  assert.equal(usdUnits, 99_000_000n);
  assert.equal(formatUnits(usdUnits, USD_DECIMALS), "99.000000");
});

test("fractional USDC multiplies in base units", () => {
  const amountUnits = parseDecimalToUnits("1.5", USDC_DECIMALS);
  const priceUnits = parseDecimalToUnits("1.01", USD_DECIMALS);
  const usdUnits = usdValueFromAmountAndPrice(amountUnits, priceUnits);

  // 1_500_000 * 1_010_000 / 1_000_000 = 1_515_000 → $1.515000
  assert.equal(amountUnits, 1_500_000n);
  assert.equal(usdUnits, 1_515_000n);
});
