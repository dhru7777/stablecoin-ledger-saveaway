import assert from "node:assert/strict";
import { test } from "node:test";
import { DemoSession } from "../demo/session.ts";

test("demo session credits 100 at 1.00 through the ledger", async () => {
  const session = new DemoSession();
  const result = await session.deposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xabc",
    reportedPriceUsd: "1.00",
  });

  assert.equal(result.ok, true);
  assert.equal(result.view.balanceUsd, "100.000000");
  assert.equal(result.view.deposits[0]?.status, "CREDITED");
  assert.match(result.message, /credited/i);
});

test("demo session does not credit the same hash twice", async () => {
  const session = new DemoSession();
  await session.deposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xdup",
    reportedPriceUsd: "1.00",
  });
  const second = await session.deposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xdup",
    reportedPriceUsd: "1.00",
  });

  assert.equal(second.ok, true);
  assert.equal(second.view.balanceUsd, "100.000000");
  assert.equal(second.view.deposits.length, 1);
  assert.match(second.message, /did not change/i);
});

test("demo session keeps a flagged 0.95 deposit visible and balance unchanged", async () => {
  const session = new DemoSession();
  await session.deposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xok",
    reportedPriceUsd: "1.00",
  });
  const flagged = await session.deposit({
    planId: "plan-a",
    amount: "50",
    txHash: "0xflag",
    reportedPriceUsd: "0.95",
  });

  assert.equal(flagged.ok, true);
  assert.equal(flagged.view.balanceUsd, "100.000000");
  assert.equal(flagged.view.deposits.at(-1)?.status, "FLAGGED");
  assert.match(flagged.message, /flagged/i);
});

test("demo session rejects zero and negative amounts", async () => {
  const session = new DemoSession();
  const zero = await session.deposit({
    planId: "plan-a",
    amount: "0",
    txHash: "0xzero",
    reportedPriceUsd: "1.00",
  });
  const negative = await session.deposit({
    planId: "plan-a",
    amount: "-5",
    txHash: "0xneg",
    reportedPriceUsd: "1.00",
  });

  assert.equal(zero.ok, false);
  assert.equal(negative.ok, false);
  assert.equal(zero.view.balanceUsd, "0.000000");
  assert.equal(negative.view.deposits.length, 0);
});
