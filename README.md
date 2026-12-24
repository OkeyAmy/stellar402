# stellar402

**Pay-per-query Stellar market and network data over HTTP 402 (x402), backed by tamper-evident Soroban receipts and automatic on-chain revenue splitting.**

stellar402 sells live Horizon, Stellar DEX, and CoinGecko data by the call — settling in XLM or 7-decimal USD stablecoins (USDC / USDX) for fractions of a cent with no accounts, API keys, or subscriptions. Every settled payment appends a gapless, publicly verifiable receipt to a Soroban `ReceiptLog` contract and fans revenue out to shareholders via a Soroban `RevenueSplitter` contract, leaving zero private database state.

> **Live on Stellar Testnet:** `ReceiptLog` [`CBEXVFI…4GWC`](https://stellar.expert/explorer/testnet/contract/CBEXVFIKTEKSYCVAVTUIZSIZVCX3EWBAFP7MZ54OWDATCDBXSE3U4GWC) · `RevenueSplitter` [`CDZEL5F…2EUA`](https://stellar.expert/explorer/testnet/contract/CDZEL5F23X5JZKEPANJSWF4PE5L4EGMDQEDYMUF7QVMTU2CSAMQB2EUA), seeded with live settlements from `pnpm spike` and `pnpm customer`. Run `pnpm stellar:deploy` to deploy your own contract instances.

---

## What It Does / Key Features

- **Four Live Pay-Per-Call Data Products:** Serves real-time `xlm-spot` ($0.001), `network-pulse` ($0.002), `asset-snapshot` ($0.003), and `whale-watch` ($0.005) endpoints backed by Horizon, SDEX, and CoinGecko — zero mocked data.
- **Multi-Asset HTTP 402 Negotiation:** Every `402 Payment Required` response advertises both native XLM and a 7-decimal USD SEP-41 token (Circle testnet USDC or self-issued USDX via `pnpm stellar:setup`); buyers automatically select whichever asset they hold.
- **Zero-Cost Validation Guard:** Requests that fail query-parameter validation return `4xx` before payment settlement is triggered, so malformed calls never charge the buyer.
- **Tamper-Evident On-Chain Receipts (`ReceiptLog`):** Post-settlement hooks append structured receipts (`seq`, `product`, `asset`, `amount`, `payer`, `pay_to`, `tx_hash`, `timestamp`) with gapless 1-based sequence numbers and emit `ReceiptAppended` contract events.
- **Automated On-Chain Revenue Splits (`RevenueSplitter`):** After each settlement, the seller's proceeds are proportionally fanned out to configured shareholders in basis points (`10_000` BPS total) across any SEP-41 token, with floor-division dust routed to the final shareholder.
- **Stateless Ledger-Backed UI:** The `/receipts` dashboard polls Soroban directly with no backing database; every figure is recomputed from public on-chain state.
- **Reference Paying Client & Autonomous Buyer Scripts:** Includes `lib/x402/client.ts` (`createPayingFetch` with spend controls and retries) plus `pnpm buy`, `pnpm spike`, `pnpm customer`, and `pnpm stellar:backfill` recovery tooling.

---

## Why Stellar & Soroban

x402 solves machine-to-machine payment, but it does **not** solve public receipts: after a standard x402 settlement, the buyer receives a `PAYMENT-RESPONSE` header and the seller logs a private database row that no third party can audit or meter against.

Stellar closes this receipt gap natively:

1. **Sub-Cent Fee Floor:** At Stellar's 100-stroop (0.00001 XLM) base fee, writing an on-chain receipt and executing a Soroban revenue split costs a fraction of a cent — preserving unit economics for $0.001–$0.005 API micropayments.
2. **Unified SEP-41 Asset Interface:** Native XLM (via its Stellar Asset Contract) and issued stablecoins (USDC / USDX) share the exact same 7-decimal SEP-41 interface, allowing `ExactStellarScheme` and `RevenueSplitter` to handle both assets identically without asset-specific branching.
3. **Deterministic, Testable Splits on Soroban:** Unlike protocol-level custom fees (see the archived [Hedera prototype](docs/PROTOTYPE.md) where treasury-exemption rules silently disabled splits), Soroban's `RevenueSplitter` is explicit Rust code covered by unit tests (`16/16` passing across both contracts).
4. **Fast Consensus Finality (~5s):** Ledger-paced settlement and receipt indexing enable autonomous agents to pay, receive data, and verify receipts in seconds.

---

## The Catalog

| Endpoint | Price (USD) | Price (XLM) | Returns |
| --- | --- | --- | --- |
| `/api/v1/xlm-spot` | `$0.001` | `0.0004 XLM` | XLM/USD spot, 24h change, volume, market cap |
| `/api/v1/network-pulse` | `$0.002` | `0.0008 XLM` | Observed ledger throughput, close times, success rate, fee pool over 20 ledgers |
| `/api/v1/asset-snapshot?asset=CODE:ISSUER` | `$0.003` | `0.0012 XLM` | Asset circulating supply, holder count, auth flags, home domain |
| `/api/v1/orderbook-depth?selling=native&buying=CODE:ISSUER` | `$0.004` | `0.0016 XLM` | Top-N SDEX bids/asks, best bid/ask, mid-price, and spread in basis points |
| `/api/v1/whale-watch?account=G…&min=100` | `$0.005` | `0.002 XLM` | Large native payments touching an account, ranked by size |

---

## Architecture

```mermaid
flowchart LR
  Buyer["Buyer / Agent\n(lib/x402/client.ts)"]
  Route["Next.js Paid Route\napp/api/v1/[product]/route.ts"]
  Facilitator["x402 Facilitator\n(ExactStellarScheme)"]
  Stellar["Stellar Network\n(SEP-41 Transfer)"]
  ReceiptLog["Soroban ReceiptLog\n(gapless seq + events)"]
  Splitter["Soroban RevenueSplitter\n(BPS fan-out)"]
  UI["Receipts Dashboard\n(/receipts — stateless)"]

  Buyer -- "1. HTTP GET -> 402 (XLM | USD)" --> Route
  Buyer -- "2. Signed Payment Header" --> Route
  Route -- "3. Verify & Settle" --> Facilitator
  Facilitator -- "4. Submit SEP-41 tx" --> Stellar
  Route -- "5a. onAfterSettle: append()" --> ReceiptLog
  Route -- "5b. onAfterSettle: split()" --> Splitter
  UI -- "Public Soroban RPC reads" --> ReceiptLog
```

### Module Reference

| Path | Role |
| --- | --- |
| `app/api/v1/[product]/route.ts` | Paid Next.js route handler; advertises multi-asset `accepts` and guards against drained response bodies |
| `app/receipts/page.tsx` & `actions.ts` | Server-rendered receipts page and Server Action polling `ReceiptLog` |
| `components/receipts-board.tsx` | Live polling table (10s interval, visibility-aware) with explorer links |
| `lib/catalog.ts` | Product definitions, atomic base-unit pricing (7 decimals), and param validation |
| `lib/x402/server.ts` | `x402ResourceServer` setup, `ExactStellarScheme`, `onAfterSettle` receipt & fan-out hooks, structured error logging |
| `lib/x402/client.ts` | Reference paying-fetch client with `spendControls`, asset selector, and ledger-paced retries |
| `lib/stellar/` | Network config, operator keypair signing, Soroban RPC helpers, `receipt-client.ts`, `splitter-client.ts` |
| `lib/data/` | Live data providers (`horizon.ts`, `coingecko.ts`, `providers.ts`) |
| `stellar/contracts/receipt-log/` | Append-only Soroban `ReceiptLog` contract + unit tests |
| `stellar/contracts/revenue-splitter/` | Basis-points Soroban `RevenueSplitter` contract + unit tests |
| `scripts/stellar/` | `setup-testnet.ts`, `deploy.ts`, `smoke-receipts.ts`, `backfill-receipt.ts` |
| `scripts/` | Reference buyer CLIs: `buy.ts`, `spike.ts`, `reference-customer.ts` |

---

## Soroban Smart Contract Reference

Workspace: [`stellar/Cargo.toml`](stellar/Cargo.toml) (`soroban-sdk` 23, `wasm32v1-none`).

> **Note:** Keep `stellar/Cargo.lock` committed. It pins `ed25519-dalek` to `2.2.0` to prevent `rand_core` drift during test compilation.

### 1. `ReceiptLog` (`stellar/contracts/receipt-log/src/lib.rs`)

Append-only on-chain receipt ledger with gapless 1-based sequence numbers and `ReceiptAppended` (`topics = ["receipt", seq]`) events.

| Function | Auth | Description |
| --- | --- | --- |
| `initialize(env, admin: Address)` | None (once) | Sets the contract admin and initializes `Count` to `0`. Fails with `AlreadyInitialized` on repeat calls. |
| `append(env, product, asset, amount: i128, payer, pay_to, tx_hash) -> u64` | `admin` | Appends a `Receipt` to persistent storage, increments `Count`, emits `ReceiptAppended`, and returns the new `seq`. |
| `count(env) -> u64` | Public | Returns the total number of receipts appended (equals the highest `seq`). |
| `get(env, seq: u64) -> Option<Receipt>` | Public | Fetches a single `Receipt` by 1-based sequence number. |
| `page(env, from: u64, limit: u32) -> Vec<Receipt>` | Public | Paginates receipts with `seq >= from` ascending; `limit` is clamped to `1..=50`. |
| `set_admin(env, new_admin: Address)` | `admin` | Transfers admin write authority to `new_admin`. |

### 2. `RevenueSplitter` (`stellar/contracts/revenue-splitter/src/lib.rs`)

Proportional SEP-41 revenue distributor using basis points (`BPS_TOTAL = 10_000`).

| Function | Auth | Description |
| --- | --- | --- |
| `initialize(env, admin: Address)` | None (once) | Sets admin and initializes an empty shareholder table. |
| `set_shares(env, shares: Vec<(Address, u32)>)` | `admin` | Validates non-empty shares summing to exactly `10_000` BPS and stores the table. |
| `split(env, from: Address, token: Address, total: i128) -> Vec<i128>` | `from` | Transfers `total` of SEP-41 `token` from `from` to each shareholder proportionally (floor division; dust goes to the last shareholder). Returns amounts paid. |
| `shares(env) -> Vec<(Address, u32)>` | Public | Returns the active `(Address, u32)` basis-point share table. |

### Contract Build & Test Commands

```bash
pnpm contracts:test     # runs: cargo test --manifest-path stellar/Cargo.toml (16/16 unit tests)
pnpm contracts:build    # runs: cd stellar && stellar contract build
```

Verify any live deployment directly via CLI:

```bash
stellar contract invoke --id <RECEIPT_LOG_CONTRACT_ID> --source-account <any-funded-key> \
  --network testnet -- count
```

---

## Quickstart & Verification

### Prerequisites

- **Node.js** `>= 20.9` (Node 22+ recommended) and **pnpm** `10.x`
- **Rust** toolchain with `wasm32v1-none` target (`rustup target add wasm32v1-none`)
- **Stellar CLI** `>= 28` ([install guide](https://developers.stellar.org/docs/tools/cli))

### Local Setup & End-to-End Run

```bash
pnpm install
cp .env.example .env.local

# 1. Bootstrap testnet accounts, trustlines, and self-issued test USDX
pnpm stellar:setup

# 2. Build & deploy ReceiptLog + RevenueSplitter contracts, init, and seed shares
pnpm stellar:deploy

# 3. Start the Next.js app (http://localhost:3000 — landing, /receipts, /docs)
pnpm dev

# 4. Run live paid calls over x402
pnpm buy xlm-spot     # single paid call
pnpm spike            # every product x both assets
pnpm customer         # 10-call reference run (--loop 60 for autonomous buyer)
pnpm stellar:smoke    # direct contract append + read smoke test
```

### Verification Checklist (Before Opening a PR)

```bash
pnpm contracts:test     # Rust / Soroban unit tests (receipt-log + revenue-splitter)
pnpm contracts:build    # Compile Soroban contracts to WASM
pnpm typecheck          # tsc --noEmit
pnpm lint               # eslint .
pnpm build              # Next.js production build
```

> **Operational notes:** The public `x402.org` facilitator intermittently returns Cloudflare `504`s on settle — `lib/x402/client.ts` retries with ledger-paced spacing, and `lib/x402/server.ts` logs structured JSON failures so `pnpm stellar:backfill` can reconstruct any missed receipt from public settlement history.

---

## Drips Stellar Wave Roadmap

This repository participates in **Drips Stellar Wave**. Contributors can claim scoped issues across Soroban smart contracts, x402 server/client infrastructure, data products, and the stateless receipts dashboard.


| Complexity Tier | Points | Open Focus Areas |
| --- | --- | --- |
| **Trivial** (`good first issue`) | **100 pts** | Catalog & validation unit tests, explorer URL network-awareness, CSV export on `/receipts` |
| **Medium** | **150 pts** | `ReceiptLog` TTL extension & duplicate `tx_hash` guard, `RevenueSplitter` events & zero-amount guard, `/receipts` product/asset filtering, SDEX orderbook data product |
| **High** | **200 pts** | Atomic settlement-and-receipt verification, batch `append_many` + cursor pagination in `ReceiptLog`, multi-asset `RevenueSplitter` accumulator with pull-based claims |

---

## Notes for the x402 Team

Two upstream issues encountered while building this integration:

1. **`withX402` can deliver an empty body after charging the buyer.** The response body is teed for settlement hooks and the original stream is raced (~25% empty rate after settlement). Worked around in `app/api/v1/[product]/route.ts` by regenerating idempotent payloads for already-paid callers.
2. **A failed `initialize()` permanently poisons `getResourceServer()`.** Memoising a rejected promise causes all future requests to fail until process restart. Worked around in `lib/x402/server.ts` by clearing `serverPromise` on rejection and retrying with backoff.

---

## Contributing & License

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for local validation steps, PR conventions, and Drips Stellar Wave guidelines. Security reports go through [SECURITY.md](SECURITY.md).

Licensed under [MIT](LICENSE).
