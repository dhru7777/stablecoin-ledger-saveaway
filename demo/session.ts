import {
  DuplicateHashMismatchError,
  DummyChainClient,
  FakePriceOracle,
  InvalidAmountError,
  LedgerError,
  StablecoinLedger,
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

export interface ActionResult {
  ok: boolean;
  message: string;
  view: LedgerView;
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
      };
    } catch (error) {
      const view = this.view(planId);
      return {
        ok: false,
        message: describeError(error, view.balanceUsd),
        view,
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
