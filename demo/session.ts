import {
  DuplicateHashMismatchError,
  DummyChainClient,
  FakePriceOracle,
  InvalidAmountError,
  LedgerError,
  StablecoinLedger,
  TransactionNotFinalError,
  formatUnits,
  USD_DECIMALS,
} from "../src/index.ts";
import type { DepositRecord, RecordDepositInput } from "../src/index.ts";

export interface DepositView {
  planId: string;
  amount: string;
  txHash: string;
  reportedPriceUsd: string;
  usdValue: string;
  status: DepositRecord["status"];
}

export interface LedgerView {
  planId: string;
  balanceUsd: string;
  deposits: DepositView[];
}

export type FlowState = "done" | "stopped" | "skipped";

export interface FlowStep {
  title: string;
  detail: string;
  state: FlowState;
}

export interface ActionResult {
  ok: boolean;
  message: string;
  view: LedgerView;
  steps: FlowStep[];
}

/**
 * Reviewer session around one in-memory ledger. Balance and deposit status
 * always come from StablecoinLedger; this class only formats them for the page.
 */
export class DemoSession {
  private ledger: StablecoinLedger;
  private hashes: string[];

  constructor() {
    this.ledger = createLedger();
    this.hashes = [];
  }

  reset(): LedgerView {
    this.ledger = createLedger();
    this.hashes = [];
    return this.view("");
  }

  view(planId: string): LedgerView {
    const selected = planId.trim();
    return {
      planId: selected,
      balanceUsd: formatUnits(this.ledger.getBalance(selected), USD_DECIMALS),
      deposits: this.depositsFor(selected),
    };
  }

  async deposit(input: RecordDepositInput): Promise<ActionResult> {
    const planId = input.planId.trim();
    const before = this.ledger.getBalance(planId);
    const existing = this.ledger.getDeposit(input.txHash.trim());

    try {
      const record = await this.ledger.recordDeposit(input);
      if (!this.hashes.includes(record.txHash)) {
        this.hashes.push(record.txHash);
      }

      const after = this.ledger.getBalance(planId);
      const view = this.view(planId);
      const replayed = existing !== undefined && record === existing;

      return {
        ok: true,
        message: describeSuccess(record, replayed, before, after),
        view,
        steps: describeSuccessSteps(record, replayed, view.balanceUsd),
      };
    } catch (error) {
      const view = this.view(planId);
      return {
        ok: false,
        message: describeError(error, view.balanceUsd),
        view,
        steps: describeErrorSteps(error, view.balanceUsd),
      };
    }
  }

  private depositsFor(planId: string): DepositView[] {
    const deposits: DepositView[] = [];
    for (const hash of this.hashes) {
      const record = this.ledger.getDeposit(hash);
      if (!record) {
        continue;
      }
      if (planId && record.planId !== planId) {
        continue;
      }
      deposits.push({
        planId: record.planId,
        amount: record.amount,
        txHash: record.txHash,
        reportedPriceUsd: record.reportedPriceUsd,
        usdValue: record.usdValue,
        status: record.status,
      });
    }
    return deposits;
  }
}

function createLedger(): StablecoinLedger {
  return new StablecoinLedger({
    priceOracle: new FakePriceOracle("1.00"),
    chainClient: new DummyChainClient(true),
  });
}

function describeSuccess(
  record: DepositRecord,
  replayed: boolean,
  before: bigint,
  after: bigint,
): string {
  const balance = formatUnits(after, USD_DECIMALS);
  if (replayed) {
    return (
      `This transaction hash was already recorded with the same plan, amount, and price. ` +
      `The existing ${record.status.toLowerCase()} deposit was returned, and the balance did not change. ` +
      `Plan ${record.planId} balance is $${balance}.`
    );
  }
  if (record.status === "FLAGGED") {
    return (
      `Deposit flagged: the reported price ${record.reportedPriceUsd} or oracle price ${record.oraclePriceUsd} ` +
      `is below 0.99 or above 1.01, or the two differ by more than 0.005. ` +
      `It stays in the list and does not change the balance. ` +
      `Plan ${record.planId} balance is still $${balance}.`
    );
  }
  const credited = formatUnits(after - before, USD_DECIMALS);
  return (
    `Deposit credited $${credited} for ${record.amount} at oracle price ${record.oraclePriceUsd}. ` +
    `Plan ${record.planId} balance is $${balance}.`
  );
}

function describeSuccessSteps(
  record: DepositRecord,
  replayed: boolean,
  balanceUsd: string,
): FlowStep[] {
  const sent = sentSteps();
  const amountChecked: FlowStep = {
    title: "Amount checked",
    detail: `Amount ${record.amount} is greater than zero.`,
    state: "done",
  };
  if (replayed) {
    return [
      ...sent,
      amountChecked,
      {
        title: "Hash checked for a repeat",
        detail: `Hash ${record.txHash} was already recorded with the same plan, amount, and price. The ledger returned that existing deposit.`,
        state: "done",
      },
      skipped("Dummy chain checked the hash", "A repeated hash is answered from the stored deposit, so the chain is not asked again."),
      skipped("Price checked against the 1% peg", "A repeated hash keeps the price decision already stored on that deposit."),
      skipped("USD value stored", "The USD value was stored when this hash was first recorded."),
      {
        title: "Balance left unchanged",
        detail: `A repeat does not credit the plan again. Flagged deposits also stay out of the balance. The ledger balance for this plan is $${balanceUsd}.`,
        state: "done",
      },
    ];
  }

  const pegDetail =
    record.status === "FLAGGED"
      ? `Reported price ${record.reportedPriceUsd} is outside 0.99 to 1.01, so the deposit is flagged.`
      : `Reported price ${record.reportedPriceUsd} is inside 0.99 to 1.01, so the deposit can be credited.`;

  return [
    ...sent,
    amountChecked,
    {
      title: "Hash checked for a repeat",
      detail: `Hash ${record.txHash} was not already recorded.`,
      state: "done",
    },
    {
      title: "Dummy chain checked the hash",
      detail: `The dummy chain reported hash ${record.txHash} as final.`,
      state: "done",
    },
    {
      title: "Price checked against the 1% peg",
      detail: pegDetail,
      state: "done",
    },
    {
      title: "USD value stored",
      detail: `The ledger stored USD value $${record.usdValue} for ${record.amount} at ${record.reportedPriceUsd}.`,
      state: "done",
    },
    record.status === "FLAGGED"
      ? {
          title: "Flagged deposit kept out of the balance",
          detail: `The flagged deposit stays in the list. The ledger balance for this plan is still $${balanceUsd}.`,
          state: "done",
        }
      : {
          title: "Credited deposit added to the balance",
          detail: `The ledger added the stored USD value. The plan balance is $${balanceUsd}.`,
          state: "done",
        },
  ];
}

function describeErrorSteps(error: unknown, balanceUsd: string): FlowStep[] {
  const sent = sentSteps();
  const unchanged = {
    title: "Balance left unchanged",
    detail: `The ledger did not store a deposit. The plan balance stays $${balanceUsd}.`,
    state: "done" as const,
  };

  if (error instanceof InvalidAmountError) {
    return [
      ...sent,
      {
        title: "Amount checked",
        detail: `${error.message}. Zero and negative amounts stop here.`,
        state: "stopped",
      },
      skipped("Hash checked for a repeat", "The amount was rejected before the hash was checked."),
      skipped("Dummy chain checked the hash", "The amount was rejected before the chain was asked."),
      skipped("Price checked against the 1% peg", "The amount was rejected before the peg check."),
      skipped("USD value stored", "Nothing was stored."),
      unchanged,
    ];
  }

  if (error instanceof DuplicateHashMismatchError) {
    return [
      ...sent,
      {
        title: "Hash checked for a repeat",
        detail: `${error.message}. A repeat must use the same plan, amount, and price.`,
        state: "stopped",
      },
      skipped("Dummy chain checked the hash", "The hash check stopped the deposit."),
      skipped("Price checked against the 1% peg", "The hash check stopped the deposit."),
      skipped("USD value stored", "Nothing new was stored."),
      unchanged,
    ];
  }

  if (error instanceof TransactionNotFinalError) {
    return [
      ...sent,
      {
        title: "Hash checked for a repeat",
        detail: "This hash was not already recorded.",
        state: "done",
      },
      {
        title: "Dummy chain checked the hash",
        detail: `${error.message}. A hash that is not final is not recorded.`,
        state: "stopped",
      },
      skipped("Price checked against the 1% peg", "The chain check stopped the deposit."),
      skipped("USD value stored", "Nothing was stored."),
      unchanged,
    ];
  }

  const reason = error instanceof Error ? error.message : "The deposit could not be recorded";
  return [
    ...sent,
    {
      title: "Ledger rejected the deposit",
      detail: `${reason}. The later checks did not finish.`,
      state: "stopped",
    },
    unchanged,
  ];
}

function sentSteps(): FlowStep[] {
  return [
    {
      title: "Page sent the deposit",
      detail: "The page posted the plan, amount, hash, and reported price to the server.",
      state: "done",
    },
    {
      title: "Server called the ledger",
      detail: "The server passed those fields to StablecoinLedger. The page does not calculate the balance.",
      state: "done",
    },
  ];
}

function skipped(title: string, detail: string): FlowStep {
  return { title, detail, state: "skipped" };
}

function describeError(error: unknown, balanceUsd: string): string {
  if (error instanceof InvalidAmountError) {
    return `${error.message}. Zero and negative amounts are rejected, and the balance stays $${balanceUsd}.`;
  }
  if (error instanceof DuplicateHashMismatchError) {
    return `${error.message}. The balance stays $${balanceUsd}.`;
  }
  if (error instanceof LedgerError) {
    return `${error.message}. The balance stays $${balanceUsd}.`;
  }
  if (error instanceof Error) {
    return `${error.message}. The balance stays $${balanceUsd}.`;
  }
  return `The deposit could not be recorded. The balance stays $${balanceUsd}.`;
}
