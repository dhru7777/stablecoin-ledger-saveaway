export type DepositStatus = "CREDITED" | "FLAGGED";

export interface RecordDepositInput {
  planId: string;
  /** Stablecoin amount as a decimal string, e.g. "100" or "100.50". */
  amount: string;
  txHash: string;
  /** Reported USD price as a decimal string, e.g. "1.00". */
  reportedPriceUsd: string;
  /** Token symbol passed to PriceOracle.getPrice. Defaults to USDC. */
  token?: string;
}

export interface DepositRecord {
  planId: string;
  amountUnits: bigint;
  amount: string;
  txHash: string;
  reportedPriceUnits: bigint;
  reportedPriceUsd: string;
  oraclePriceUnits: bigint;
  oraclePriceUsd: string;
  usdValueUnits: bigint;
  usdValue: string;
  status: DepositStatus;
  token: string;
}

export interface LedgerDeps {
  priceOracle: PriceOracle;
  chainClient: ChainClient;
}

/**
 * Replace the fake with a Chainlink (or other) feed without changing ledger code.
 * Return a decimal USD price string so the ledger never sees a float.
 */
export interface PriceOracle {
  getPrice(token: string): Promise<string>;
}

/**
 * Replace the dummy chain with a real RPC/client without changing ledger code.
 * `isFinal` is true when the hash is confirmed enough to credit.
 */
export interface ChainClient {
  isFinal(txHash: string): Promise<boolean>;
}
