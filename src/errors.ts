export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidAmountError extends LedgerError {}

export class InvalidPriceError extends LedgerError {}

export class InvalidDepositError extends LedgerError {}

export class TransactionNotFinalError extends LedgerError {}

export class DuplicateHashMismatchError extends LedgerError {
  readonly txHash: string;

  constructor(txHash: string, message: string) {
    super(message);
    this.txHash = txHash;
  }
}
