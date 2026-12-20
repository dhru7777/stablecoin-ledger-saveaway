# StablecoinLedger

SaveAway lets a person pick a purchase, fund a plan toward it, and buy the item after the plan is paid for. The live product funds that plan from a bank account into an FDIC-insured wallet. SaveAway has said it is developing USDC rails so a plan can also be funded from a crypto wallet or exchange.

This repository is the ledger for that USDC path. It records a deposit against a plan, credits the USD value when the reported price is inside a 1% band around $1.00, and treats a transaction hash as the idempotency key. The test page calls this ledger. The ledger owns the rules.

- Product: [saveaway.net](https://saveaway.net/)
- How the live plan works: [saveaway.net/howItWorks](https://saveaway.net/howItWorks)

## The product

A SaveAway plan is save-then-buy:

1. The person picks an item and a due date.
2. They fund the plan on a weekly or monthly schedule. Friends can chip in.
3. When the funded balance covers the item, the purchase is delivered.

The wallet today is held at Huntington Bank. This ledger is the piece that would sit under a USDC deposit: one transfer, one plan, one credited dollar amount.

```text
Pick an item
→ open a plan
→ fund the plan
→ balance covers the goal
→ purchase is delivered
```

This take-home covers the funding step for a USDC deposit. It does not create plans, move bank money, or deliver a purchase.

## The problem

A plan balance is only useful if every deposit is counted once, and only if that deposit is worth about a dollar.

A USDC transfer can be reported more than once. A webhook, a retry, or a second click can submit the same transaction hash again. If the ledger adds the amount each time, the plan looks funded when it is not.

USDC is meant to stay near $1.00. If a deposit arrives while the reported price is far from the peg, crediting `amount × price` as if it were cash can overstate or understate what the plan can buy.

A third issue is arithmetic. Dollar amounts stored as JavaScript numbers pick up rounding error. A savings balance has to stay exact to the base unit.

## How this ledger approaches it

- **One hash, one deposit.** The transaction hash is the idempotency key. A replay with the same plan, amount, and price returns the existing record. A replay that changes any of those fields is an error, and the balance stays put.
- **Credit only inside the peg band.** A reported price below `0.99` or above `1.01` is stored as `FLAGGED`. Flagged deposits stay in the history and do not count toward `getBalance`. `0.99` and `1.01` are credited.
- **USD value is amount times the reported price.** `100` USDC at `1.00` credits `$100`. The oracle price is fetched and stored on the record so a later policy can compare the two.
- **Integer base units.** USDC and USD use 6 decimals. Amounts and prices arrive as decimal strings. The ledger never uses floating-point math.
- **Reject amounts that cannot fund a plan.** Zero and negative amounts are rejected. A hash that `ChainClient.isFinal` reports as not final is rejected and not stored.
- **Price and chain checks are replaceable.** `PriceOracle` and `ChainClient` are constructor dependencies. The demo uses a fixed price and a dummy chain. Neither calls a network. A Chainlink feed or a real chain client can implement the same interfaces.

## What nearby products solve

These products sit next to SaveAway. Each one solves a different money problem. This ledger solves the deposit-accounting problem under a USDC-funded plan.

| Product | What it solves | What happens to the purchase |
|---|---|---|
| **SaveAway** | Fund a specific item over time, with friends able to contribute, then buy it debt-free | Delivered after the plan is funded |
| **Affirm, Klarna, Afterpay** | Split a purchase into installments | Handed over at checkout, then repaid |
| **Layaway** | Pay a store over time while the store holds the item | Released after the last payment |
| **Qapital, Digit** | Move small amounts into savings goals | Stays as savings. The app does not buy the item |
| **Bank savings buckets** | Hold cash toward a goal inside a bank account | The person spends it later |
| **USDC wallets and exchanges** | Hold and send a dollar-pegged token | A transfer. No savings plan and no purchase |
| **This ledger** | Credit a plan from one USDC deposit, once, and only near $1.00 | Records the funded amount. Delivery stays with SaveAway |

Save-then-buy is the same job as layaway: pay first, receive the item after. Buy-now-pay-later does the reverse. Savings apps and bank buckets hold money without tying it to a merchant delivery. A USDC wallet can send the tokens. The ledger is what turns that transfer into a plan balance.

## Architecture

The test page does not compute balances. It sends the form to the demo server, and the server calls the ledger. The ledger owns the rules.

```mermaid
flowchart TD
  reviewer[Reviewer] --> page[Test page]
  page --> server[Demo server]
  server --> ledger[StablecoinLedger]
  ledger --> chain[ChainClient.isFinal]
  ledger --> oracle[PriceOracle.getPrice]
  chain --> dummyChain[Dummy chain]
  oracle --> fakeOracle[FakePriceOracle]
  ledger --> deposits[Deposits by transaction hash]
  ledger --> balances[Credited USD by plan]
  server --> page
```

### Deposit flow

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

`getBalance(planId)` returns only the credited total for that plan.

### Deposit decisions

| Incoming deposit | Result |
|---|---|
| New hash, amount greater than zero, price from `0.99` to `1.01`, transaction final | `CREDITED`. USD value is added to the plan |
| New hash, price below `0.99` or above `1.01` | `FLAGGED`. Stored, balance unchanged |
| Same hash, same plan, amount, and price | Existing record returned. Balance unchanged |
| Same hash, different plan, amount, or price | Error. Balance unchanged |
| Amount zero or negative | Rejected. Nothing stored |
| Hash reported as not final | Rejected. Nothing stored |

## What is in the repo

| Path | What it is |
|---|---|
| `src/ledger.ts` | `StablecoinLedger`: record a deposit, enforce idempotency, credit or flag |
| `src/money.ts` | Decimal-string parsing and integer USD math, 6 decimals |
| `src/types.ts` | `PriceOracle`, `ChainClient`, deposit input and record |
| `src/fakes.ts` | Fixed price oracle and dummy chain for tests and the demo |
| `src/errors.ts` | Typed errors for bad amounts, prices, duplicate hashes, and unfinished transactions |
| `demo/` | Reviewer page and a small HTTP server around the same ledger |
| `test/` | Unit tests for money math, ledger rules, and the demo API |

## Run it

```bash
npm test
```

Requires Node 22+ (`node --experimental-strip-types`). Tests run with no install. For `npm run typecheck`, run `npm install` first.

## Open the test page

```bash
npm run demo
```

Then open http://127.0.0.1:4173. The page calls `StablecoinLedger` with a fixed price and a dummy chain, so it works offline.

The case buttons cover the four checks from the brief, plus a negative amount:

| Button | What to expect |
|---|---|
| Normal deposit 100 at 1.00 | Credited. Plan balance becomes `$100.000000` |
| Same hash twice | Second submit returns the same deposit. Balance stays `$100.000000` |
| Price 0.95 | Stored as flagged. Balance unchanged |
| Amount 0 | Rejected |
| Amount -5 | Rejected |

A flagged deposit stays in the list. Submitting the same hash again does not add money.

## How a deposit works

1. The caller sends `planId`, `amount`, `txHash`, and `reportedPriceUsd`.
2. The ledger parses the amount and price into 6-decimal base units and rejects a missing field, a zero amount, or a negative amount.
3. If that hash is already stored, the ledger compares plan, amount, and price. A match returns the existing record. A mismatch throws.
4. For a new hash, `ChainClient.isFinal` must return true.
5. `PriceOracle.getPrice` is stored on the record. USD value is `amount × reported price`.
6. A reported price inside `0.99` to `1.01` is credited. A price outside that band is flagged and left out of the balance.

## Plug in

```ts
import {
  DummyChainClient,
  FakePriceOracle,
  StablecoinLedger,
} from "./src/index.ts";

const ledger = new StablecoinLedger({
  priceOracle: new FakePriceOracle("1.00"),
  chainClient: new DummyChainClient(true),
});

await ledger.recordDeposit({
  planId: "plan-a",
  amount: "100",
  txHash: "0xabc",
  reportedPriceUsd: "1.00",
});

ledger.getBalance("plan-a"); // 100_000_000n  ($100.000000)
```

`PriceOracle.getPrice(token)` and `ChainClient.isFinal(txHash)` are constructor dependencies. The fixed price and the dummy chain return set values and never call a network.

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
- SaveAway's public pages describe bank funding today and USDC funding as in development. This repository implements the ledger slice from the Part B brief.

## Left out, and why

- **Real chains.** The brief asks for injectable interfaces and a dummy chain. Wiring Base RPC or confirmations would hide the ledger rules behind network setup.
- **Persistence.** An in-memory map is enough to show credit, flag, and idempotency. A database would add schema and migration work without changing the rules under test.
- **Concurrent duplicate webhooks.** Two in-flight `recordDeposit` calls with the same hash could both miss the map and both write. A production store would need a unique constraint or a lock. This take-home keeps the happy-path idempotency check and documents the race.
- **The rest of SaveAway.** Plans, bank transfers, friend contributions, merchant delivery, and the Huntington wallet are the live product. This repository records a USDC deposit against a plan id.
- **Production UI, HTTP API, and withdrawals.** The test page is only a reviewer harness around the in-memory ledger. There is no production API, persistence, or withdrawal flow.
