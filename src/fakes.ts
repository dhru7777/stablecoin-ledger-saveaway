import type { ChainClient, PriceOracle } from "./types.ts";

/** Fixed-price oracle for tests and local wiring. Makes no network calls. */
export class FakePriceOracle implements PriceOracle {
  private readonly priceUsd: string;

  constructor(priceUsd = "1.00") {
    this.priceUsd = priceUsd;
  }

  async getPrice(_token: string): Promise<string> {
    return this.priceUsd;
  }
}

/** Fixed finality for tests and local wiring. Makes no network calls. */
export class FakeChainClient implements ChainClient {
  private readonly final: boolean;

  constructor(final = true) {
    this.final = final;
  }

  async isFinal(_txHash: string): Promise<boolean> {
    return this.final;
  }
}
