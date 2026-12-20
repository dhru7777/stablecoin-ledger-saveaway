import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DuplicateHashMismatchError,
  DummyChainClient,
  FakePriceOracle,
  InvalidAmountError,
  StablecoinLedger,
  TransactionNotFinalError,
} from "../src/index.ts";
import type { ChainClient, PriceOracle } from "../src/index.ts";

function createLedger(overrides?: {
  priceOracle?: PriceOracle;
  chainClient?: ChainClient;
}): StablecoinLedger {
  return new StablecoinLedger({
    priceOracle: overrides?.priceOracle ?? new FakePriceOracle("1.00"),
    chainClient: overrides?.chainClient ?? new DummyChainClient(true),
  });
}

test("normal deposit of 100 at 1.00 credits $100", async () => {
  const ledger = createLedger();
  const deposit = await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xabc",
    reportedPriceUsd: "1.00",
  });

  assert.equal(deposit.status, "CREDITED");
  assert.equal(deposit.usdValueUnits, 100_000_000n);
  assert.equal(deposit.usdValue, "100.000000");
  assert.equal(ledger.getBalance("plan-a"), 100_000_000n);
});

test("duplicate tx hash with the same fields still leaves balance at $100", async () => {
  const ledger = createLedger();
  const first = await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xdup",
    reportedPriceUsd: "1.00",
  });
  const second = await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xdup",
    reportedPriceUsd: "1.00",
  });

  assert.equal(second, first);
  assert.equal(ledger.getBalance("plan-a"), 100_000_000n);
});

test("price 0.95 is flagged and does not change balance", async () => {
  const ledger = createLedger();
  await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xok",
    reportedPriceUsd: "1.00",
  });

  const flagged = await ledger.recordDeposit({
    planId: "plan-a",
    amount: "50",
    txHash: "0xflag",
    reportedPriceUsd: "0.95",
  });

  assert.equal(flagged.status, "FLAGGED");
  assert.equal(flagged.usdValueUnits, 47_500_000n);
  assert.equal(ledger.getBalance("plan-a"), 100_000_000n);
});

test("price above 1.01 is flagged and does not change balance", async () => {
  const ledger = createLedger();
  const flagged = await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xhighflag",
    reportedPriceUsd: "1.02",
  });

  assert.equal(flagged.status, "FLAGGED");
  assert.equal(ledger.getBalance("plan-a"), 0n);
});

test("zero amount is rejected", async () => {
  const ledger = createLedger();
  await assert.rejects(
    () =>
      ledger.recordDeposit({
        planId: "plan-a",
        amount: "0",
        txHash: "0xzero",
        reportedPriceUsd: "1.00",
      }),
    InvalidAmountError,
  );
  assert.equal(ledger.getBalance("plan-a"), 0n);
});

test("negative amount is rejected", async () => {
  const ledger = createLedger();
  await assert.rejects(
    () =>
      ledger.recordDeposit({
        planId: "plan-a",
        amount: "-1",
        txHash: "0xneg",
        reportedPriceUsd: "1.00",
      }),
    InvalidAmountError,
  );
  assert.equal(ledger.getBalance("plan-a"), 0n);
});

test("prices of exactly 0.99 and 1.01 are accepted", async () => {
  const ledger = createLedger();

  const low = await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xlow",
    reportedPriceUsd: "0.99",
  });
  const high = await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xhigh",
    reportedPriceUsd: "1.01",
  });

  assert.equal(low.status, "CREDITED");
  assert.equal(high.status, "CREDITED");
  assert.equal(low.usdValueUnits, 99_000_000n);
  assert.equal(high.usdValueUnits, 101_000_000n);
  assert.equal(ledger.getBalance("plan-a"), 200_000_000n);
});

test("same hash with a different plan, amount, or price is an error", async () => {
  const ledger = createLedger();
  await ledger.recordDeposit({
    planId: "plan-a",
    amount: "100",
    txHash: "0xmismatch",
    reportedPriceUsd: "1.00",
  });

  await assert.rejects(
    () =>
      ledger.recordDeposit({
        planId: "plan-b",
        amount: "100",
        txHash: "0xmismatch",
        reportedPriceUsd: "1.00",
      }),
    DuplicateHashMismatchError,
  );

  await assert.rejects(
    () =>
      ledger.recordDeposit({
        planId: "plan-a",
        amount: "50",
        txHash: "0xmismatch",
        reportedPriceUsd: "1.00",
      }),
    DuplicateHashMismatchError,
  );

  await assert.rejects(
    () =>
      ledger.recordDeposit({
        planId: "plan-a",
        amount: "100",
        txHash: "0xmismatch",
        reportedPriceUsd: "1.01",
      }),
    DuplicateHashMismatchError,
  );

  assert.equal(ledger.getBalance("plan-a"), 100_000_000n);
  assert.equal(ledger.getBalance("plan-b"), 0n);
});

test("constructor dependencies can be swapped without changing ledger code", async () => {
  const calls: string[] = [];
  const priceOracle: PriceOracle = {
    async getPrice(token: string) {
      calls.push(`price:${token}`);
      return "1.00";
    },
  };
  const chainClient: ChainClient = {
    async isFinal(txHash: string) {
      calls.push(`final:${txHash}`);
      return true;
    },
  };

  const ledger = createLedger({ priceOracle, chainClient });
  await ledger.recordDeposit({
    planId: "plan-a",
    amount: "10",
    txHash: "0xplug",
    reportedPriceUsd: "1.00",
    token: "USDC",
  });

  assert.deepEqual(calls, ["final:0xplug", "price:USDC"]);
  assert.equal(ledger.getBalance("plan-a"), 10_000_000n);
});

test("a non-final transaction is not recorded", async () => {
  const ledger = createLedger({ chainClient: new DummyChainClient(false) });
  await assert.rejects(
    () =>
      ledger.recordDeposit({
        planId: "plan-a",
        amount: "100",
        txHash: "0xpending",
        reportedPriceUsd: "1.00",
      }),
    TransactionNotFinalError,
  );
  assert.equal(ledger.getBalance("plan-a"), 0n);
  assert.equal(ledger.getDeposit("0xpending"), undefined);
});
