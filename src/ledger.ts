import {
  DuplicateHashMismatchError,
  InvalidAmountError,
  InvalidDepositError,
  InvalidPriceError,
  TransactionNotFinalError,
} from "./errors.ts";
import {
  formatUnits,
  isOutsidePegBand,
  MoneyError,
  parseDecimalToUnits,
  pricesDiverge,
  USDC_DECIMALS,
  USD_DECIMALS,
  usdValueFromAmountAndPrice,
} from "./money.ts";
import type {
  ChainClient,
  DepositRecord,
  LedgerDeps,
  PriceOracle,
  RecordDepositInput,
} from "./types.ts";

const DEFAULT_TOKEN = "USDC";

export class StablecoinLedger {
  private readonly priceOracle: PriceOracle;
  private readonly chainClient: ChainClient;
  private readonly depositsByHash = new Map<string, DepositRecord>();
  private readonly creditedUsdByPlan = new Map<string, bigint>();

  constructor(deps: LedgerDeps) {
    this.priceOracle = deps.priceOracle;
    this.chainClient = deps.chainClient;
  }

  /**
   * Record a deposit. Idempotent on `txHash`: a replay with the same plan,
   * amount, and reported price returns the existing record. A replay with any
   * of those fields changed is an error.
   */
  async recordDeposit(input: RecordDepositInput): Promise<DepositRecord> {
    const planId = input.planId.trim();
    const txHash = input.txHash.trim();
    const token = (input.token ?? DEFAULT_TOKEN).trim();

    if (!planId) {
      throw new InvalidDepositError("planId is required");
    }
    if (!txHash) {
      throw new InvalidDepositError("txHash is required");
    }
    if (!token) {
      throw new InvalidDepositError("token is required");
    }

    const amountUnits = this.parsePositiveAmount(input.amount);
    const reportedPriceUnits = this.parsePositivePrice(input.reportedPriceUsd);
    const amount = formatUnits(amountUnits, USDC_DECIMALS);
    const reportedPriceUsd = formatUnits(reportedPriceUnits, USD_DECIMALS);

    const existing = this.depositsByHash.get(txHash);
    if (existing) {
      this.assertSameDeposit(existing, {
        planId,
        amountUnits,
        reportedPriceUnits,
      });
      return existing;
    }

    const final = await this.chainClient.isFinal(txHash);
    if (!final) {
      throw new TransactionNotFinalError(
        `transaction ${txHash} is not final`,
      );
    }

    const oraclePriceRaw = await this.priceOracle.getPrice(token);
    const oraclePriceUnits = this.parsePositivePrice(oraclePriceRaw);
    const oraclePriceUsd = formatUnits(oraclePriceUnits, USD_DECIMALS);

    // Another call for this hash may have finished while we were awaiting.
    // Nothing below awaits, so this check and the write happen as one step.
    const recorded = this.depositsByHash.get(txHash);
    if (recorded) {
      this.assertSameDeposit(recorded, {
        planId,
        amountUnits,
        reportedPriceUnits,
      });
      return recorded;
    }

    // The oracle price sets the value. The reported price is a cross-check.
    const usdValueUnits = usdValueFromAmountAndPrice(
      amountUnits,
      oraclePriceUnits,
    );
    const status =
      isOutsidePegBand(oraclePriceUnits) ||
      isOutsidePegBand(reportedPriceUnits) ||
      pricesDiverge(reportedPriceUnits, oraclePriceUnits)
        ? "FLAGGED"
        : "CREDITED";

    const record: DepositRecord = {
      planId,
      amountUnits,
      amount,
      txHash,
      reportedPriceUnits,
      reportedPriceUsd,
      oraclePriceUnits,
      oraclePriceUsd,
      usdValueUnits,
      usdValue: formatUnits(usdValueUnits, USD_DECIMALS),
      status,
      token,
    };

    this.depositsByHash.set(txHash, record);
    if (status === "CREDITED") {
      const previous = this.creditedUsdByPlan.get(planId) ?? 0n;
      this.creditedUsdByPlan.set(planId, previous + usdValueUnits);
    }

    return record;
  }

  /** Sum of USD values of credited deposits for `planId`, in 6-decimal base units. */
  getBalance(planId: string): bigint {
    return this.creditedUsdByPlan.get(planId) ?? 0n;
  }

  getDeposit(txHash: string): DepositRecord | undefined {
    return this.depositsByHash.get(txHash);
  }

  private parsePositiveAmount(amount: string): bigint {
    let units: bigint;
    try {
      units = parseDecimalToUnits(amount, USDC_DECIMALS);
    } catch (error) {
      if (error instanceof MoneyError) {
        throw new InvalidAmountError(error.message);
      }
      throw error;
    }
    if (units <= 0n) {
      throw new InvalidAmountError("amount must be greater than zero");
    }
    return units;
  }

  private parsePositivePrice(price: string): bigint {
    let units: bigint;
    try {
      units = parseDecimalToUnits(price, USD_DECIMALS);
    } catch (error) {
      if (error instanceof MoneyError) {
        throw new InvalidPriceError(error.message);
      }
      throw error;
    }
    if (units <= 0n) {
      throw new InvalidPriceError("price must be greater than zero");
    }
    return units;
  }

  private assertSameDeposit(
    existing: DepositRecord,
    incoming: {
      planId: string;
      amountUnits: bigint;
      reportedPriceUnits: bigint;
    },
  ): void {
    const mismatches: string[] = [];
    if (existing.planId !== incoming.planId) {
      mismatches.push("planId");
    }
    if (existing.amountUnits !== incoming.amountUnits) {
      mismatches.push("amount");
    }
    if (existing.reportedPriceUnits !== incoming.reportedPriceUnits) {
      mismatches.push("price");
    }
    if (mismatches.length > 0) {
      throw new DuplicateHashMismatchError(
        existing.txHash,
        `transaction ${existing.txHash} already recorded with a different ${mismatches.join(", ")}`,
      );
    }
  }
}
