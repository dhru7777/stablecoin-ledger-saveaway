# StablecoinLedger

SaveAway lets a person pick a purchase, fund a plan toward it, and buy the item after the plan is paid for. The live product funds that plan from a bank account into an FDIC-insured wallet. SaveAway could potentially plan developing USDC rails so a plan can also be funded from a crypto wallet or exchange.

This repository is the ledger for that USDC path. It records a deposit against a plan, credits the USD value at the oracle price when the reported and oracle prices are inside a 1% band around $1.00 and agree with each other, and treats a transaction hash as the idempotency key. The test page calls this ledger. The ledger owns the rules.

## The problem

A plan balance is only useful if every deposit is counted once, and only if that deposit is worth about a dollar.

A USDC transfer can be reported more than once. A webhook, a retry, or a second click can submit the same transaction hash again. If the ledger adds the amount each time, the plan looks funded when it is not.

USDC is meant to stay near $1.00. If a deposit arrives while the reported price is far from the peg, crediting `amount × price` as if it were cash can overstate or understate what the plan can buy.

A third issue is arithmetic. Dollar amounts stored as JavaScript numbers pick up rounding error. A savings balance has to stay exact to the base unit.

## How this ledger approaches it

- **One hash, one deposit.** The transaction hash is the idempotency key. A replay with the same plan, amount, and price returns the existing record. A replay that changes any of those fields is an error, and the balance stays put.
- **Credit only inside the peg band.** A reported or oracle price below `0.99` or above `1.01`, or a gap of more than `0.005` between them, is stored as `FLAGGED`. Flagged deposits stay in the history and do not count toward `getBalance`. `0.99` and `1.01` are credited.
- **USD value is amount times the oracle price.** `100` USDC at `1.00` credits `$100`. The price reported by the caller is only a cross-check, so a payload cannot set its own value.
- **Integer base units.** USDC and USD use 6 decimals. Amounts and prices arrive as decimal strings. The ledger never uses floating-point math.
- **Reject amounts that cannot fund a plan.** Zero and negative amounts are rejected. A hash that `ChainClient.isFinal` reports as not final is rejected and not stored.
- **Price and chain checks are replaceable.** `PriceOracle` and `ChainClient` are constructor dependencies. The demo uses a fixed price and a dummy chain. Neither calls a network. A Chainlink feed or a real chain client can implement the same interfaces.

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
  final -->|Yes| price[Read oracle price]
  price --> again{Hash stored while waiting?}
  again -->|Yes| replay
  again -->|Same hash, different fields| mismatch
  again -->|No| peg{Either price off peg, or gap over 0.005?}
  peg -->|Yes| flag[Store as FLAGGED, do not add to balance]
  peg -->|No| credit[Store as CREDITED and add USD value to the plan balance]
```

`getBalance(planId)` returns only the credited total for that plan.

### Deposit decisions

| Incoming deposit | Result |
|---|---|
| New hash, amount greater than zero, both prices from `0.99` to `1.01` and within `0.005`, transaction final | `CREDITED`. USD value is added to the plan |
| New hash, either price off peg, or gap over `0.005` | `FLAGGED`. Stored, balance unchanged |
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

Then open http://127.0.0.1:4173. The page calls `StablecoinLedger` with a fixed price and a dummy chain, so it works offline. After each deposit, reset, or case button, the **What happened** section lists the background steps returned by the server: the page sent the deposit, the server called the ledger, the amount and hash were checked, the dummy chain checked the hash, the reported price was checked against the 1% peg, the USD value was stored, and a flagged deposit stayed out of the balance. The page does not compute the balance.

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
5. `PriceOracle.getPrice` gives the price used for the USD value, `amount × oracle price`. The ledger then checks the hash again, in case another call stored it in the meantime.
6. The deposit is credited if both prices are inside `0.99` to `1.01` and within `0.005` of each other. Otherwise it is flagged and left out of the balance.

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

- Reported or oracle price below `0.99` or above `1.01`, or a gap over `0.005` → status `FLAGGED`. Flagged deposits are stored and do not count toward `getBalance`.
- `0.99` and `1.01` are accepted.
- Same hash, same plan/amount/price → return the existing record, no extra credit.
- Same hash, different plan, amount, or price → error.
- Zero or negative amounts are rejected.
- A hash that `ChainClient.isFinal` reports as not final is rejected and not stored.

## Assumptions

- One reported token, default `USDC`, 6 decimals.
- Amounts and prices arrive as decimal strings so callers do not introduce float rounding.
- The brief's reported price is checked against `$1.00` as specified. The ledger also reads the oracle itself and uses that price for the value.
- If the oracle call fails, nothing is stored and a retry can try again.
- Balances are per plan and only include `CREDITED` deposits.
- Idempotency is in-process and keyed only by transaction hash.
- Money math truncates toward zero if a product is not an exact number of USD base units. The unit tests use amounts and prices that divide evenly.
- SaveAway's public pages describe bank funding today and USDC funding as in development. This repository implements the ledger slice from the Part B brief.

## Left out, and why

- **Real chains.** The brief asks for injectable interfaces and a dummy chain. Wiring Base RPC or confirmations would hide the ledger rules behind network setup.
- **Persistence.** An in-memory map is enough to show credit, flag, and idempotency. A database would add schema and migration work without changing the rules under test.
- **Concurrency across processes.** Concurrent calls inside one process are handled by checking the hash again right before the write. With several servers or a database, this needs a unique constraint on the transfer (chain, hash, log index).
- **The rest of SaveAway.** Plans, bank transfers, friend contributions, merchant delivery, and the Huntington wallet are the live product. This repository records a USDC deposit against a plan id.
- **Production UI, HTTP API, and withdrawals.** The test page is only a reviewer harness around the in-memory ledger. There is no production API, persistence, or withdrawal flow.
