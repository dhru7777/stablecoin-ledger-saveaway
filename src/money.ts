/** USDC uses 6 decimal places. 1 USDC = 1_000_000 base units. */
export const USDC_DECIMALS = 6;

/** USD values and prices are stored in the same 6-decimal base. $1.00 = 1_000_000. */
export const USD_DECIMALS = 6;

export const ONE_USD = 10n ** BigInt(USD_DECIMALS);

/** Inclusive peg band: 0.99 and 1.01 are accepted. */
export const PEG_MIN = 990_000n;
export const PEG_MAX = 1_010_000n;

const DECIMAL = /^-?\d+(?:\.\d+)?$/;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/**
 * Parse a decimal string into integer base units. Rejects extra fractional
 * digits instead of rounding, and never goes through IEEE floats.
 */
export function parseDecimalToUnits(value: string, decimals: number): bigint {
  const trimmed = value.trim();
  if (!DECIMAL.test(trimmed)) {
    throw new MoneyError(`invalid decimal amount: ${value}`);
  }

  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart, fractionPart = ""] = unsigned.split(".");
  if (fractionPart.length > decimals) {
    throw new MoneyError(
      `too many fractional digits in ${value}; max is ${decimals}`,
    );
  }

  const paddedFraction = fractionPart.padEnd(decimals, "0");
  const units = BigInt(wholePart + paddedFraction);
  return negative ? -units : units;
}

export function formatUnits(units: bigint, decimals: number): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const fraction = (abs % scale).toString().padStart(decimals, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

/**
 * USD base units = amount base units × price base units / 10^USD_DECIMALS.
 * Both inputs are already scaled by 10^6, so the product is scaled by 10^12
 * and we divide back to 10^6.
 */
export function usdValueFromAmountAndPrice(
  amountUnits: bigint,
  priceUnits: bigint,
): bigint {
  return (amountUnits * priceUnits) / ONE_USD;
}

/** Largest accepted gap between reported and oracle price: $0.005, inclusive. */
export const MAX_PRICE_DIVERGENCE = 5_000n;

export function pricesDiverge(a: bigint, b: bigint): boolean {
  const gap = a > b ? a - b : b - a;
  return gap > MAX_PRICE_DIVERGENCE;
}

export function isOutsidePegBand(priceUnits: bigint): boolean {
  return priceUnits < PEG_MIN || priceUnits > PEG_MAX;
}
