# stellar402 — Stellar edition design

**Date:** 2026-10-15 · **Status:** approved in brainstorming, pending spec review
**Program:** cycle 1 of 7 (stellar-drips → Drips Stellar Wave) · **Scope:** full port, live on Stellar testnet, plus UI rework

## 1. Problem

x402 settles payments but leaves no shared record: the buyer gets a response header, the seller writes a private row, and neither party can hand a stranger proof. stellar402 sells per-query market and network data over HTTP 402 and makes the whole business auditable by writing every purchase to a public, tamper-evident receipt log — a receipt that cannot exist for a payment that never landed. The working prototype (`hbar402`, Hedera) proved the model end-to-end. This design ports it to Stellar: x402 settlement on Stellar, receipts in a Soroban contract, data from Horizon/CoinGecko, and a UI rework.

## 2. Context and constraints

- **Prototype shape (kept):** Next.js app; `@x402/next` `withX402` route with dynamic prices and a self-documenting unpaid body; a shared resource server with the chain's Exact scheme; an `onAfterSettle` hook that writes the receipt; four data products; a reference buyer on `@x402/fetch`; demo scripts (`spike`, `buy`, `reference-customer`); three pages (landing / docs / receipts) on a deliberate ink-violet instrument-panel design system.
- **Ecosystem facts (verified live 2026-10-15):**
  - `@x402/stellar` implements the Exact scheme via Soroban SEP-41 transfers — the payer signs an auth entry; a facilitator verifies and settles.
  - `https://x402.org/facilitator` advertises `exact` on `stellar:testnet` with `areFeesSponsored: true`.
  - USDC on testnet (SEP-41 token contract): `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
  - OpenZeppelin runs a production-grade Stellar facilitator (alternative; defaults to USDC).
- **Constraints:** testnet only for v1; agents/scripts are the buyers (no browser-wallet purchase flow); staging copies intentionally carry no git history (the spec is committed when the GitHub repo is created); Drips submission requires a genuinely running Stellar implementation, not just source files.

## 3. Approaches considered

1. **In-place port** — swap chain modules 1:1 inside the current flat `lib/`. Smallest diff; rejected because the user explicitly chose the cleaner structure.
2. **Reorganize while porting — chosen.** Chain-shaped modules move into purposeful homes (`lib/stellar/`, `lib/x402/`, `lib/data/`, `scripts/stellar/`) as they are swapped. Larger diff, but reviewable against the prototype's structure and a better long-term shape.
3. **Interface abstraction first** — Payment / ReceiptStore / DataSource seams with Stellar as first implementation. Rejected: speculative generality; no second chain is planned.

## 4. Design

### 4.1 Repo layout

```
stellar/                        Soroban workspace (Rust)
  contracts/receipt-log/        append-only public receipt log
  contracts/revenue-splitter/   per-shareholder fan-out
lib/
  stellar/                      chain adapter — config · server-account · receipt-client · splitter-client
  x402/                         resource server (ExactStellarScheme) · reference buyer client
  data/                         horizon.ts · coingecko.ts · providers.ts
  catalog.ts · config.ts · stats.ts     app logic, chain-free
scripts/
  stellar/                      deploy · setup-testnet · backfill-receipt
  buy.ts · spike.ts · reference-customer.ts
app/ + components/              unchanged paths — Next stays at repo root
```

Mapping: `hcs.ts` → `lib/stellar/receipt-client.ts`; `hedera-operator.ts` → `lib/stellar/server-account.ts`; `x402-server.ts` → `lib/x402/server.ts`; `x402-hedera-client.ts` → `lib/x402/client.ts`; `mirror.ts` → `lib/data/horizon.ts`; `providers.ts` → `lib/data/providers.ts`. The Hedera-only scripts (`create-hcs-topic`, `create-credits-token`, `fund-credits`, `create-revenue-account`) are replaced by `scripts/stellar/*`. **Config split:** chain env (`STELLAR_*`, contract ids, SAC asset addresses) funnels through `lib/stellar/config.ts` (with `assertServerConfig()`); app-level config (`BASE_URL`, `FACILITATOR_URL`, the site/source link) stays in root `lib/config.ts`. Dependencies out: `@hiero-ledger/sdk`, `@x402/hedera`. In: `@x402/stellar`, `@stellar/stellar-sdk`. The x402 v2 core/fetch/next packages stay.

### 4.2 Contracts (`stellar/` — Rust workspace)

#### `receipt-log` — the trust anchor

- **Storage:** instance `{ admin: Address, count: u64 }`; persistent `Entry(u64)` per receipt.
- **Receipt fields:** `seq` u64 · `version` u32 (starts at 1) · `product` String(≤32) · `asset` String(≤8) · `amount` i128 (atomic units) · `payer` String(56, G-address) · `pay_to` String(56) · `tx_hash` String(64-hex) · `timestamp` u64 (`env.ledger().timestamp()` — the ledger's clock).
- **API:** `initialize(admin)` once · `append()` requires admin auth, writes at `seq = count + 1`, increments count, emits an event, returns seq · `get(seq) -> Option<Receipt>` · `page(from, limit) -> Vec<Receipt>` (limit clamped 1..=50) · `count() -> u64` · `set_admin(new)` (admin auth).
- **Event:** topic `"receipt"`, data `(seq, product, amount, asset, payer, tx_hash)` — powers the live dashboard tail.
- **Invariants:** seq is 1-based; `count` == number of receipts; `last seq == count` while gapless. The UI audit rail keys off this; a missing seq is the provable "suppressed sale" signal.
- **Tests:** init-once (double init fails) · gapless growth with interleaved reads · non-admin append fails · page clamp and paging order · event emitted · `set_admin`.

#### `revenue-splitter` — replaces HTS fractional fees

- **Storage:** instance `{ admin, shares: Vec<(Address, u32 bps)> }` (order preserved).
- **API:** `initialize(admin)` · `set_shares(vec)` (admin auth; bps must sum to exactly 10 000; empty vec rejected) · `split(from, token, total)` requires `from`'s auth (the server's payTo), fans out via the SEP-41 token contract (`token` = SAC address) to each shareholder proportionally.
- **Dust rule:** floor division; the remainder (`total − sum`) goes to the last shareholder in the stored order. Deterministic and documented.
- **Tests:** bps validation (≠ 10 000 rejected) · proportional math including dust · non-authorizer fails · multi-shareholder split.

Both contracts are plain soroban-sdk with `cargo test` suites, deployed to testnet via stellar-cli.

### 4.3 x402 payment flow

- **Server** (`lib/x402/server.ts`): keeps `withX402`, the dynamic-price `accepts` array, the self-documenting unpaid body, the drained-body guard, and the memoised-init-cleared-on-failure behaviour. Scheme: `ExactStellarScheme` from `@x402/stellar/exact/server`. Facilitator default `https://x402.org/facilitator` (env override).
- **Assets in `accepts`:** **USDC** (SAC address from config; money-string prices) and **XLM** (native SAC; static atomic amounts). A Phase-3 spike verifies the facilitator settles an XLM-SAC transfer; if it does not, ship USDC-only and document it honestly.
- **Price table** (static constants, reviewed periodically — no live FX):

  | product | USDC (7 dec — Stellar SAC) | XLM (7 dec) |
  |---|---|---|
  | `xlm-spot` | 10 000 ($0.001) | 4 000 |
  | `network-pulse` | 20 000 ($0.002) | 8 000 |
  | `asset-snapshot` | 30 000 ($0.003) | 12 000 |
  | `whale-watch` | 50 000 ($0.005) | 20 000 |

  XLM amounts assume roughly $0.26/XLM at set time; they are constants, not rates, and are documented as such in the catalog.
- **Settle hook:** `onAfterSettle` — the receipt's `tx_hash` is the settlement transaction hash returned by the facilitator; the hook appends the receipt under operator auth. If the append fails after settlement: a structured error log carries the full receipt payload, and `scripts/stellar/backfill-receipt.ts` lets the operator append it later. The gap stays visible until backfilled — that is the proof story, not a bug. When `SPLITTER_CONTRACT_ID` is set, the same hook also fans out `SPLITTER_SHARE_BPS` (default 2 000 = 20 %) of the settlement amount — same asset — through the splitter contract: one extra sub-cent call after the append.
- **Buyer** (`lib/x402/client.ts`): `createEd25519Signer(SECRET)` + `wrapFetchWithPaymentFromConfig` from `@x402/fetch`.
- **Env** (renamed; chain vars funnel through `lib/stellar/config.ts` + `assertServerConfig()`, while `FACILITATOR_URL` and `BASE_URL` stay in root `lib/config.ts`): `STELLAR_NETWORK` (passphrase; default testnet) · `STELLAR_RPC_URL` (default soroban-testnet RPC) · `STELLAR_HORIZON_URL` · `STELLAR_OPERATOR_SECRET` (fee payer, receipt appends, splitter auth) · `STELLAR_PAY_TO` (defaults to the operator account) · `RECEIPT_LOG_CONTRACT_ID` · `SPLITTER_CONTRACT_ID` · `FACILITATOR_URL`.

### 4.4 Data layer

- `lib/data/horizon.ts` — Horizon REST client (mirror.ts's role): typed, fetch-cached with revalidate hints.
- `lib/data/coingecko.ts` — market data.
- `lib/data/providers.ts` — product resolvers:
  - **`xlm-spot`** — CoinGecko: price, 24h change, 24h volume, market cap.
  - **`network-pulse`** — Horizon `/ledgers?order=desc&limit=20`: average close time, transaction throughput, success rate, fee stats; XLM supply/market from CoinGecko.
  - **`asset-snapshot?asset=CODE:ISSUER`** — Horizon `/assets`: supply, `num_accounts` (presented as holders), auth-required/clawback flags, TOML link; params validated.
  - **`whale-watch?account=G…&min=`** — Horizon `/accounts/{id}/payments?order=desc&limit=50`, filtered ≥ min, ranked.
- `lib/stats.ts` — landing band derived from receipt-log reads (count, per-product totals, latest tx + seq), cached with revalidate.

### 4.5 UI (elevate + expand)

- **Rebrand everywhere:** nav `stellar⁴⁰²`; layout metadata; footer (network, contract ids, facilitator, source); `ScanLink` becomes a Stellar tx link (stellar.expert testnet); the source URL is centralised in one config constant (default `https://github.com/OkeyAmy/stellar402`, flipped when the repo exists).
- **Landing:** hero and 20-line promise; live status band (testnet pip, receipt count, latest receipt); the Stellar 402 flow diagram (request → 402 → X-PAYMENT → facilitator settles → receipt-log append → 200 + PAYMENT-RESPONSE); catalog cards with USDC+XLM prices, params and curl; a proof section (contract id + `stellar contract invoke` verify command).
- **Receipts (the centerpiece):** live explorer — server actions read `page()`; a **seq audit rail** (each seq a tick; gaps visible at a glance); auto-refresh every ~10 s (no sockets); product filter; mono payer/tx rows linking to stellar.expert; a "verify yourself" panel with the exact invoke command.
- **Docs:** 20-line quickstart (wrapFetch snippet), product reference (params + prices), receipt schema and verification walkthrough, self-host env reference.
- **Craft:** keep Space Grotesk + IBM Plex Mono on the ink/violet system; expand the type scale and spacing, add subtle motion (reduced-motion respected), responsive pass, empty/error states for live data.

### 4.6 Error handling

- Facilitator unreachable at init → memoised server promise cleared (prototype behaviour kept).
- Receipt append fails post-settlement → structured log + backfill script (§4.3).
- Horizon/CoinGecko failure during a paid request → typed provider error → 502 JSON (the payment already settled and the receipt is already written; documented).
- Missing/invalid env → `assertServerConfig()` fails fast at boot.
- Contract reads failing in the UI → empty-state with the RPC URL and a retry hint; never a crash.

### 4.7 Testing

- **Rust:** unit suites for both contracts (§4.2); a CI job runs `cargo test` inside `stellar/`.
- **TS:** `pnpm typecheck`, `lint`, `build` in existing CI; `pnpm spike` is the E2E (buys every product via the facilitator against a running server).
- **Manual gates:** receipts page shows the spike's receipts with working links; responsive walk.

### 4.8 Deployment and key handling

- Setup: install `stellar-cli` + the `wasm32-unknown-unknown` target (Phase 0).
- `scripts/stellar/setup-testnet.ts` — fresh keypair, friendbot funding, USDC trustline setup.
- `scripts/stellar/deploy.ts` — build and deploy both contracts with the operator key; prints contract ids to paste into `.env.local` (gitignored).
- Keys live only in `.env.local`; SECURITY.md gains a testnet-key note; nothing secret is committed or shared.

## 5. Implementation plan

| Phase | Work | Verified by |
|---|---|---|
| 0 · Setup | install stellar-cli + wasm32; add/remove dependencies | `stellar contract build` compiles; `pnpm typecheck` |
| 1 · Contracts | workspace → receipt-log (+tests) → splitter (+tests) → deploy script | `cargo test` green; deployed to testnet, ids recorded |
| 2 · Chain adapter | `lib/stellar/*` (config, server-account, receipt-client, splitter-client) | manual append+read script against testnet |
| 3 · x402 swap | `lib/x402/server.ts` + `client.ts` + env; XLM-settle spike | dev server + `pnpm spike` buys all four products |
| 4 · Data layer | horizon, coingecko, providers, catalog rework, stats | each product returns a valid payload |
| 5 · UI | rebrand, landing, receipts explorer, docs | live data renders; responsive walk |
| 6 · Finish | backfill script, CI rust job, README status flip, final gate | full gate: cargo test + spike + lint/typecheck/build + UI walk |

## 6. Success criteria

- `cargo test` green for both contracts; CI includes the Rust job.
- Contracts live on testnet; `.env.local` wired.
- `pnpm spike` settles all four products through the x402.org facilitator; receipts are appended with real settlement tx hashes.
- The receipts page lists them live from the contract; the seq rail shows continuity; stellar.expert links resolve.
- lint/typecheck/build green; README status flips to "live on Stellar testnet".
- No Hedera dependency, code path, or UI branding remains anywhere in the repo — `docs/PROTOTYPE.md` stays as the intentional archive of the prototype write-up.

## 7. Out of scope (v1)

Mainnet deployment · browser-wallet purchases · the publisher-credits token (replaced conceptually by the splitter) · any Hedera compatibility layer · live FX for XLM pricing.
