# StablecoinLedger

In-memory TypeScript ledger for SaveAway take-home Part B. This repository is the ledger only. It records USDC deposits against a plan, credits USD value when the reported price is inside a 1% band around $1.00, and treats a transaction hash as the idempotency key.

## Run tests

```bash
npm test
```

Requires Node 22+ (`node --experimental-strip-types`). Tests run with no install. For `npm run typecheck`, run `npm install` first.

## Open the test page

```bash
npm run demo
```

Then open http://127.0.0.1:4173. The page calls `StablecoinLedger` with `FakePriceOracle` and `FakeChainClient`, so it works offline. Use the form or the four case buttons. A flagged deposit stays in the list and does not change the balance. Submitting the same hash again does not add money.

## Architecture

The test page does not compute balances. It sends the form to the demo server, and the server calls the ledger. The ledger owns the rules.

```mermaid
flowchart TD
  reviewer[Reviewer] --> page[Test page]
  page --> server[Demo server]
  server --> ledger[StablecoinLedger]
  ledger --> chain[ChainClient.isFinal]
  ledger --> oracle[PriceOracle.getPrice]
  chain --> fakeChain[FakeChainClient]
  oracle --> fakeOracle[FakePriceOracle]
  ledger --> deposits[Deposits by transaction hash]
  ledger --> balances[Credited USD by plan]
  server --> page
```

Deposit flow:

```mermaid
flowchart TD
  start[recordDeposit] --> validate[Reject missing fields, zero, or negative amount]
  validate --> seen{Hash already stored?}
  seen -->|Same plan, amount, and price| replay[Return the existing record]
  seen -->|Different plan, amount, or price| mismatch[Error, balance unchanged]
  seen -->|New hash| final{ChainClient says final?}
  final -->|No| rejectFinal[Reject and do not store]
  final -->|Yes| price[Read oracle price and compute amount times reported price]
  price --> peg{Reported price outside 0.99 to 1.01?}
  peg -->|Yes| flag[Store as FLAGGED, do not add to balance]
  peg -->|No| credit[Store as CREDITED and add USD value to the plan balance]
```

`getBalance(planId)` returns only the credited total for that plan. A real Chainlink feed or chain client can replace the fakes by implementing the same interfaces. The ledger code does not change.

## Plug in

```ts
import {
  FakeChainClient,
  FakePriceOracle,
  StablecoinLedger,
} from "./src/index.ts";

const ledger = new StablecoinLedger({
  priceOracle: new FakePriceOracle("1.00"),
  chainClient: new FakeChainClient(true),
});

await ledger.recordDeposit({
  planId: "plan-a",
  amount: "100",
  txHash: "0xabc",
  reportedPriceUsd: "1.00",
});

ledger.getBalance("plan-a"); // 100_000_000n  ($100.000000)
```

`PriceOracle.getPrice(token)` and `ChainClient.isFinal(txHash)` are constructor dependencies. A Chainlink price feed and a real chain client can implement those interfaces and be passed in without changing ledger code. The fakes in this package return fixed values and never call a network.

USD value is `amount × reported price`, computed in integer base units (USDC and USD use 6 decimals). Amounts and prices are decimal strings, never JavaScript numbers.

## Rules

- Price below `0.99` or above `1.01` → status `FLAGGED`. Flagged deposits are stored and do not count toward `getBalance`.
- `0.99` and `1.01` are accepted.
- Same hash, same plan/amount/price → return the existing record, no extra credit.
- Same hash, different plan, amount, or price → error.
- Zero or negative amounts are rejected.
- A hash that `ChainClient.isFinal` reports as not final is rejected and not stored.

## Assumptions

- One reported token, default `USDC`, 6 decimals.
- Amounts and prices arrive as decimal strings so callers do not introduce float rounding.
- Flagging uses the reported USD price against `$1.00`, as specified. The oracle price is fetched and stored on the record so a later policy can compare the two.
- Balances are per plan and only include `CREDITED` deposits.
- Idempotency is in-process and keyed only by transaction hash.
- Money math truncates toward zero if a product is not an exact number of USD base units. The unit tests use amounts and prices that divide evenly.

## Left out, and why

- **Real chains.** The brief asks for injectable interfaces and fakes. Wiring Base RPC or confirmations would hide the ledger rules behind network setup.
- **Persistence.** An in-memory map is enough to show credit, flag, and idempotency. A database would add schema and migration work without changing the rules under test.
- **Concurrent duplicate webhooks.** Two in-flight `recordDeposit` calls with the same hash could both miss the map and both write. A production store would need a unique constraint or a lock. This take-home keeps the happy-path idempotency check and documents the race.
- **Production UI, HTTP API, and withdrawals.** The test page is only a reviewer harness around the in-memory ledger. There is no production API, persistence, or withdrawal flow.
