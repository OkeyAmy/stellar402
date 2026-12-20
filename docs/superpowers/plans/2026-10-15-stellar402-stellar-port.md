# stellar402 Stellar Port Implementation Plan

> **STATUS: ✅ COMPLETE (2026-10-16).** All 22 tasks executed against Stellar testnet. Contracts live — receipt-log `CBEXVFIKTEKSYCVAVTUIZSIZVCX3EWBAFP7MZ54OWDATCDBXSE3U4GWC`, revenue-splitter `CDZEL5F23X5JZKEPANJSWF4PE5L4EGMDQEDYMUF7QVMTU2CSAMQB2EUA` — 16/16 tests green, `pnpm spike` 5/5 and `pnpm customer` 10/10 settled over the public x402.org facilitator, UIs rewritten and polished. Checkboxes below are left as-authored (the plan is the artifact; execution state lives in each repo's docs and the live chain). Deviations made during execution, all documented in code: setup issues a self-issued **USDX** (Circle's testnet faucet isn't scriptable) as the default dollar asset; `buy()` retries twice through intermittent facilitator settle-504s; the Soroban invoke path retries transport failures pre-submit; the receipt event uses `#[contractevent]` with identical topics/data shape.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port stellar402 (x402 pay-per-query data API with public on-chain receipts) from Hedera to Stellar — Soroban receipt-log + revenue-splitter contracts, x402 settlement via `@x402/stellar` against the x402.org facilitator, Horizon/CoinGecko data products, everything live on testnet, plus the UI rework.

**Architecture:** Keep the prototype's app shape (Next.js + `@x402/next` `withX402` + shared resource server + `onAfterSettle` receipt hook) and reorganize chain-shaped modules into `lib/stellar/`, `lib/x402/`, `lib/data/`, `scripts/stellar/`, with a `stellar/` Rust workspace holding the two contracts. Spec: `../specs/2026-10-15-stellar402-design.md` — read it first; this plan implements it.

**Tech Stack:** Next.js 16 · React 19 · Tailwind 4 · TypeScript on pnpm 11 · Rust (soroban-sdk 23) + stellar-cli · `@x402/stellar` + `@x402/core` `@x402/fetch` `@x402/next` (v2) · `@stellar/stellar-sdk`.

**Workspace notes (deliberate deviations — read before executing):**

- **No git in this staging copy.** The skill's per-task "commit" steps are replaced by **Checkpoint** steps (verification gates). Git history starts when the GitHub repo is created.
- **TS verification** = `pnpm typecheck` + targeted smoke scripts + the `spike` E2E. The app has no unit-test framework; the Rust contracts carry the TDD weight, so contract tasks follow strict red→green.
- **`@x402/stellar` API** — code below matches the package README as of 2026-10-15 (v2, CAIP-2 `stellar:testnet`, `createEd25519Signer`, `ExactStellarScheme` per subpath, `USDC_TESTNET_ADDRESS` export). Where installed types differ, adapt to the types; the prototype files named in each task are the structural mirrors.
- **USDC on Stellar = 7 decimals** (SEP-41 default). All USDC amounts are 7-decimal base units (e.g. $0.001 = `10_000`).
- **XLM SAC address** is verified live in Task 1 rather than hardcoded from memory.
- **UI tasks (17–21)** embed working, wired code. Task 21 is the deliberate design-skill polish pass — that is where visual craft iterates; tasks before it prioritize correct live wiring.

**Task map:** 1 setup · 2 Rust skeleton · 3–4 receipt-log (red→green) · 5–6 revenue-splitter (red→green) · 7 testnet bootstrap · 8 deploy · 9 stellar config/account · 10 receipt client + smoke · 11 splitter client · 12 x402 server · 13 x402 client + buyer scripts · 14 route/catalog/env · 15 data layer · 16 live spike gate · 17–20 UI (rebrand, landing, receipts explorer, docs) · 21 design polish · 22 CI + backfill + README flip + final gate.

**File structure:**

| Action | Path | Responsibility |
|---|---|---|
| Create | `stellar/Cargo.toml` | Rust workspace |
| Create | `stellar/contracts/receipt-log/{Cargo.toml, src/lib.rs}` | append-only public receipt log |
| Create | `stellar/contracts/revenue-splitter/{Cargo.toml, src/lib.rs}` | per-shareholder fan-out |
| Create | `lib/stellar/config.ts` | chain env: network, RPC, Horizon, contract ids, SAC assets, payTo |
| Create | `lib/stellar/server-account.ts` | operator keypair + address (was `lib/hedera-operator.ts`) |
| Create | `lib/stellar/receipt-client.ts` | receipt-log reads/writes (was `lib/hcs.ts`) |
| Create | `lib/stellar/splitter-client.ts` | revenue-splitter calls |
| Create | `lib/x402/server.ts` | resource server + ExactStellarScheme (was `lib/x402-server.ts`) |
| Create | `lib/x402/client.ts` | reference buyer (was `lib/x402-hedera-client.ts`) |
| Create | `lib/data/horizon.ts` | Horizon REST client (was `lib/mirror.ts`) |
| Create | `lib/data/coingecko.ts` | market data |
| Create | `lib/data/providers.ts` | product resolvers (was `lib/providers.ts`) |
| Create | `scripts/stellar/{setup-testnet, deploy, backfill-receipt}.ts` | testnet lifecycle |
| Modify | `lib/catalog.ts` | Stellar products + 7-decimal prices |
| Modify | `lib/config.ts` | app-level config only (`BASE_URL`, `FACILITATOR_URL`, `SOURCE_REPO`) |
| Modify | `lib/stats.ts` | stats from receipt-log reads |
| Modify | `scripts/{buy, spike-pay, reference-customer}.ts` | Stellar buyers |
| Modify | `app/api/v1/[product]/route.ts` | Stellar scheme + settle hook wiring |
| Modify | `app/{layout,page}.tsx`, `app/receipts/page.tsx`, `app/docs/page.tsx`, `app/globals.css`, `components/{nav,ui}.tsx`, new `components/footer.tsx` | UI rebrand + rework |
| Modify | `.env.example`, `package.json`, `.github/workflows/ci.yml` | env, scripts, CI |
| Delete | `lib/{hcs, hedera-operator, mirror, x402-hedera-client}.ts` | superseded |
| Delete | `scripts/{create-hcs-topic, create-credits-token, fund-credits, create-revenue-account}.ts` | superseded |

---

### Task 1: Phase 0 — toolchain + dependency swap

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Modify: `.env.example` (SAC addresses recorded in comments)

- [ ] **Step 1: Install rustup (system Rust has no wasm target management)**

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable --target wasm32-unknown-unknown
source "$HOME/.cargo/env"
rustup target list --installed
```

Expected: the list prints `wasm32-unknown-unknown`.

- [ ] **Step 2: Install stellar-cli**

```bash
cargo install stellar-cli --locked
stellar --version
```

Expected: a version line (v3.x). This is a long first build (~10 min). If it fails on this machine, fall back to the release binary from `https://github.com/stellar/stellar-cli/releases` and re-run `stellar --version`.

- [ ] **Step 3: Swap dependencies**

```bash
cd /home/okey/Desktop/Projects/stellar-drips/stellar402
pnpm add @x402/stellar @stellar/stellar-sdk
pnpm remove @hiero-ledger/sdk @x402/hedera
pnpm typecheck
```

Expected: lockfile updates; `pnpm typecheck` **fails** listing removed Hedera imports (`@x402/hedera`, `@hiero-ledger/sdk`) across `lib/` and `scripts/` — that red state is fixed by Tasks 9–14, not here. Record the failing file list; it is the port punch-list.

- [ ] **Step 4: Verify the SEP-41 token addresses (never hardcode from memory)**

```bash
stellar contract id asset --asset native --network testnet
node -e "import('@x402/stellar').then(m => console.log('USDC:', m.USDC_TESTNET_ADDRESS))"
```

Expected: a `C…` contract id for the native (XLM) SAC — typically `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` — and the USDC testnet SAC (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`). Append both to `.env.example` as commented constants:

```
# SEP-41 token contracts on testnet (verified 2026-10-15)
# XLM SAC:  CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
# USDC SAC: CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA (also exported as USDC_TESTNET_ADDRESS)
```

- [ ] **Checkpoint:** `stellar --version` ✓ · wasm target ✓ · deps swapped ✓ · SAC addresses recorded ✓

---

### Task 2: Rust workspace skeleton

**Files:**
- Create: `stellar/Cargo.toml`
- Create: `stellar/contracts/receipt-log/Cargo.toml`
- Create: `stellar/contracts/receipt-log/src/lib.rs`
- Create: `stellar/contracts/revenue-splitter/Cargo.toml`
- Create: `stellar/contracts/revenue-splitter/src/lib.rs`

- [ ] **Step 1: Create the workspace manifest**

```toml
# stellar/Cargo.toml
[workspace]
resolver = "2"
members = ["contracts/receipt-log", "contracts/revenue-splitter"]

[profile.release]
opt-level = "z"
overflow-checks = true
```

- [ ] **Step 2: Create both contract crates (compile-only skeletons — no stubbed behaviour)**

```toml
# stellar/contracts/receipt-log/Cargo.toml
[package]
name = "receipt-log"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib", "rlib"]

[dependencies]
soroban-sdk = "23"

[dev-dependencies]
soroban-sdk = { version = "23", features = ["testutils"] }
```

```rust
// stellar/contracts/receipt-log/src/lib.rs
#![no_std]
use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct ReceiptLog;

#[contractimpl]
impl ReceiptLog {}
```

The `revenue-splitter` crate mirrors this exactly (package name `revenue-splitter`, struct `RevenueSplitter`).

- [ ] **Step 3: Verify the workspace compiles**

```bash
cargo build --manifest-path stellar/Cargo.toml
cargo test --manifest-path stellar/Cargo.toml
```

Expected: builds clean; `0 tests` pass. Soroban deps download on first run.

- [ ] **Checkpoint:** workspace compiles · both crates register in the workspace

---

### Task 3: receipt-log — failing tests (red)

**Files:**
- Modify: `stellar/contracts/receipt-log/src/lib.rs` (append the test module; contract fns don't exist yet)

- [ ] **Step 1: Append the full test suite to `lib.rs`** (references not-yet-implemented fns — this is the intended red)

```rust
#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::{Address, Env, String};

    fn setup(env: &Env) -> (ReceiptLogClient<'_>, Address) {
        let admin = Address::generate(env);
        let contract_id = env.register(ReceiptLog, ());
        let client = ReceiptLogClient::new(env, &contract_id);
        client.initialize(&admin);
        (client, admin)
    }

    fn sample(env: &Env, product: &str, amount: i128) -> (String, String, String, String) {
        // returns (product, asset, payer, tx_hash)
        let _ = amount;
        (
            String::from_str(env, product),
            String::from_str(env, "XLM"),
            String::from_str(env, "GDNTESTBUYER"),
            String::from_str(env, "abcdef123456"),
        )
    }

    #[test]
    fn count_starts_at_zero() {
        let env = Env::default();
        let (client, _) = setup(&env);
        assert_eq!(client.count(), 0);
        assert!(client.get(&1).is_none());
    }

    #[test]
    fn initialize_twice_fails() {
        let env = Env::default();
        let (client, admin) = setup(&env);
        assert!(client.try_initialize(&admin).is_err());
    }

    #[test]
    fn append_requires_admin_auth() {
        let env = Env::default(); // no auth mocks -> require_auth must fail
        let (client, _) = setup(&env);
        let (p, a, py, t) = sample(&env, "xlm-spot", 4_000);
        assert!(client.try_append(&p, &a, &4_000, &py, &py, &t).is_err());
    }

    #[test]
    fn append_then_reads() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.timestamp = 1_700_000_000);
        let (client, _) = setup(&env);

        let (p1, a1, payer, t1) = sample(&env, "xlm-spot", 4_000);
        let (p2, _, _, t2) = sample(&env, "whale-watch", 20_000);
        assert_eq!(client.append(&p1, &a1, &4_000, &payer, &payer, &t1), 1);
        assert_eq!(client.append(&p2, &a1, &20_000, &payer, &payer, &t2), 2);
        assert_eq!(client.count(), 2);

        let r = client.get(&1).unwrap();
        assert_eq!(r.seq, 1);
        assert_eq!(r.version, 1);
        assert_eq!(r.product, p1);
        assert_eq!(r.amount, 4_000);
        assert_eq!(r.tx_hash, t1);
        assert_eq!(r.timestamp, 1_700_000_000);
        assert!(client.get(&99).is_none());
    }

    #[test]
    fn seq_is_gapless() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let (p, a, payer, t) = sample(&env, "network-pulse", 8_000);
        for expected in 1..=5u64 {
            assert_eq!(client.append(&p, &a, &8_000, &payer, &payer, &t), expected);
        }
        assert_eq!(client.count(), 5);
    }

    #[test]
    fn page_clamps_limit_and_walks_forward() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let (p, a, payer, t) = sample(&env, "asset-snapshot", 12_000);
        for _ in 0..3 {
            client.append(&p, &a, &12_000, &payer, &payer, &t);
        }
        assert_eq!(client.page(&1, &50).len(), 3);
        assert_eq!(client.page(&2, &1).get(0).unwrap().seq, 2);
        assert_eq!(client.page(&1, &0).len(), 1); // 0 clamps to 1
        assert_eq!(client.page(&1, &5_000).len(), 3); // huge limit clamps to 50, only 3 exist
        assert_eq!(client.page(&4, &10).len(), 0); // past the end
    }

    #[test]
    fn set_admin_transfers_control() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let new_admin = Address::generate(&env);
        client.set_admin(&new_admin);

        // now the NEW admin is the authorizer; mock_all_auths grants any,
        // so also assert the auth requirement shape holds without mocks:
        let (p, a, payer, t) = sample(&env, "xlm-spot", 4_000);
        assert_eq!(client.append(&p, &a, &4_000, &payer, &payer, &t), 1);

        env.set_auths(&[]);
        let (p2, a2, payer2, t2) = sample(&env, "xlm-spot", 4_000);
        assert!(client.try_append(&p2, &a2, &4_000, &payer2, &payer2, &t2).is_err());
    }

    #[test]
    fn append_emits_event() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let (p, a, payer, t) = sample(&env, "whale-watch", 20_000);
        client.append(&p, &a, &20_000, &payer, &payer, &t);
        assert_eq!(env.events().all().len(), 1);
    }
}
```

- [ ] **Step 2: Run — expect red**

```bash
cargo test --manifest-path stellar/Cargo.toml -p receipt-log
```

Expected: **compile error** — `no method named 'initialize' found for struct 'ReceiptLogClient'` (and friends: `append`, `get`, `page`, `set_admin`). Correct red.

- [ ] **Checkpoint:** red confirmed with missing-method errors (not typos in the tests)

---

### Task 4: receipt-log — implementation (green)

**Files:**
- Modify: `stellar/contracts/receipt-log/src/lib.rs` (contract code above the test module)

- [ ] **Step 1: Replace the skeleton with the full contract** (test module stays)

```rust
#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, panic_with_error, symbol_short, Address, Env, String,
    Vec,
};

pub const RECEIPT_VERSION: u32 = 1;
const MAX_PAGE: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    NotAdmin = 3,
}

#[contract]
pub struct ReceiptLog;

#[derive(Clone)]
#[contracttype]
pub struct Receipt {
    pub seq: u64,
    pub version: u32,
    pub product: String,
    pub asset: String,
    pub amount: i128,
    pub payer: String,
    pub pay_to: String,
    pub tx_hash: String,
    pub timestamp: u64,
}

#[contracttype]
pub enum DataKey {
    Admin = 1,
    Count = 2,
    Entry(u64) = 3,
}

#[contractimpl]
impl ReceiptLog {
    pub fn initialize(env: Env, admin: Address) {
        if env.storage().instance().has(&DataKey::Admin) {
            panic_with_error!(&env, Error::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Count, &0u64);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn append(
        env: Env,
        product: String,
        asset: String,
        amount: i128,
        payer: String,
        pay_to: String,
        tx_hash: String,
    ) -> u64 {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotInitialized));
        admin.require_auth();

        let seq: u64 = env
            .storage()
            .instance()
            .get(&DataKey::Count)
            .unwrap_or(0)
            + 1;
        let receipt = Receipt {
            seq,
            version: RECEIPT_VERSION,
            product: product.clone(),
            asset: asset.clone(),
            amount,
            payer: payer.clone(),
            pay_to,
            tx_hash: tx_hash.clone(),
            timestamp: env.ledger().timestamp(),
        };
        env.storage()
            .persistent()
            .set(&DataKey::Entry(seq), &receipt);
        env.storage().instance().set(&DataKey::Count, &seq);

        env.events().publish(
            (symbol_short!("receipt"), seq),
            (product, amount, asset, payer, tx_hash),
        );
        seq
    }

    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::Count).unwrap_or(0)
    }

    pub fn get(env: Env, seq: u64) -> Option<Receipt> {
        env.storage().persistent().get(&DataKey::Entry(seq))
    }

    /// Returns receipts with `seq >= from`, ascending, at most `limit` (clamped to 1..=50).
    pub fn page(env: Env, from: u64, limit: u32) -> Vec<Receipt> {
        let limit = limit.clamp(1, MAX_PAGE);
        let total = Self::count(env.clone());
        let mut out = Vec::new(&env);
        let mut seq = from.max(1);
        while seq <= total && out.len() < limit {
            if let Some(r) = Self::get(env.clone(), seq) {
                out.push_back(r);
            }
            seq += 1;
        }
        out
    }

    pub fn set_admin(env: Env, new_admin: Address) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotInitialized));
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
    }
}
```

Notes for the executor:
- `NotAdmin` variant is intentionally unused in v1 (`require_auth` handles it) — do not "fix" by removing; the error list is reserved for future view paths.
- Persistent entries default to Soroban's TTL; on testnet they live ~30 days without extension. TTL extension is a deliberate post-MVP follow-up, not this plan's scope.

- [ ] **Step 2: Run — expect green**

```bash
cargo test --manifest-path stellar/Cargo.toml -p receipt-log
```

Expected: `test result: ok` with **8 passed**.

- [ ] **Step 3: Build the wasm target**

```bash
cd stellar && stellar contract build && cd ..
```

Expected: `target/wasm32-unknown-unknown/release/receipt_log.wasm` exists (size in tens of KB).

- [ ] **Checkpoint:** 8/8 green · wasm produced

---

### Task 5: revenue-splitter — failing tests (red)

**Files:**
- Modify: `stellar/contracts/revenue-splitter/src/lib.rs` (append test module)

- [ ] **Step 1: Append the test suite** (calls `set_shares`, `split`, `shares` — not yet implemented)

```rust
#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::token::{StellarAssetClient, TokenClient};
    use soroban_sdk::{vec, Address, Asset, Env};

    fn setup(env: &Env) -> (RevenueSplitterClient<'_>, Address) {
        let admin = Address::generate(env);
        let contract_id = env.register(RevenueSplitter, ());
        let client = RevenueSplitterClient::new(env, &contract_id);
        client.initialize(&admin);
        (client, admin)
    }

    fn token_pair(env: &Env) -> (Address, TokenClient<'_>) {
        let sac = env.register_stellar_asset_contract_v2(Asset::native());
        let token = TokenClient::new(env, &sac.address());
        (sac.address(), token)
    }

    #[test]
    fn initialize_twice_fails() {
        let env = Env::default();
        let (client, admin) = setup(&env);
        assert!(client.try_initialize(&admin).is_err());
    }

    #[test]
    fn set_shares_rejects_bad_tables() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        let b = Address::generate(&env);

        // empty table
        assert!(client
            .try_set_shares(&vec![&env])
            .is_err());
        // sum != 10_000
        assert!(client
            .try_set_shares(&vec![(&a, 9_999u32)])
            .is_err());
        assert!(client
            .try_set_shares(&vec![(&a, 6_000u32), (&b, 6_000u32)])
            .is_err());
    }

    #[test]
    fn set_shares_requires_auth() {
        let env = Env::default(); // no auth mocks
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        assert!(client.try_set_shares(&vec![(&a, 10_000u32)]).is_err());
    }

    #[test]
    fn split_fails_before_shares_set() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let from = Address::generate(&env);
        let (_, token) = token_pair(&env);
        assert!(client.try_split(&from, &token.address(), &1_000).is_err());
    }

    #[test]
    fn split_pays_proportional_and_dust_to_last() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        let b = Address::generate(&env);
        let from = Address::generate(&env);
        client.set_shares(&vec![(&a, 5_000u32), (&b, 5_000u32)]);

        let (token_addr, token) = token_pair(&env);
        StellarAssetClient::new(&env, &token_addr).mint(&from, &1_000);
        assert_eq!(token.balance(&from), 1_000);

        // 1001 * 5000 / 10000 = 500 floor; last gets 1001 - 500 = 501 (dust)
        let paid = client.split(&from, &token_addr, &1_001);
        assert_eq!(paid, vec![&env, 500i128, 501i128]);
        assert_eq!(token.balance(&a), 500);
        assert_eq!(token.balance(&b), 501);
        assert_eq!(token.balance(&from), 0);
    }

    #[test]
    fn split_requires_from_auth() {
        let env = Env::default(); // no auth mocks
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        let from = Address::generate(&env);
        env.mock_all_auths();
        client.set_shares(&vec![(&a, 10_000u32)]);
        env.set_auths(&[]);
        let (token_addr, _) = token_pair(&env);
        assert!(client.try_split(&from, &token_addr, &100).is_err());
    }

    #[test]
    fn shares_getter_returns_table() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        let b = Address::generate(&env);
        client.set_shares(&vec![(&a, 2_500u32), (&b, 7_500u32)]);
        let shares = client.shares();
        assert_eq!(shares.len(), 2);
        assert_eq!(shares.get(0).unwrap().1, 2_500);
        assert_eq!(shares.get(1).unwrap().1, 7_500);
    }
}
```

- [ ] **Step 2: Run — expect red**

```bash
cargo test --manifest-path stellar/Cargo.toml -p revenue-splitter
```

Expected: **compile error** — `no method named 'set_shares' / 'split' / 'shares'`. Correct red.

- [ ] **Checkpoint:** red confirmed

---

### Task 6: revenue-splitter — implementation (green)

**Files:**
- Modify: `stellar/contracts/revenue-splitter/src/lib.rs` (contract above the tests)

- [ ] **Step 1: Replace the skeleton with the full contract**

```rust
#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, panic_with_error, token, Address, Env, Vec,
};

pub const BPS_TOTAL: u32 = 10_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    NoShareholders = 3,
    BadShareTable = 4,
}

#[contract]
pub struct RevenueSplitter;

#[contracttype]
pub enum DataKey {
    Admin = 1,
    Shares = 2,
}

#[contractimpl]
impl RevenueSplitter {
    pub fn initialize(env: Env, admin: Address) {
        if env.storage().instance().has(&DataKey::Admin) {
            panic_with_error!(&env, Error::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::Shares, &Vec::<(Address, u32)>::new(&env));
    }

    pub fn set_shares(env: Env, shares: Vec<(Address, u32)>) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotInitialized));
        admin.require_auth();

        if shares.is_empty() {
            panic_with_error!(&env, Error::NoShareholders);
        }
        let total: u32 = shares.iter().map(|entry| entry.1).sum();
        if total != BPS_TOTAL {
            panic_with_error!(&env, Error::BadShareTable);
        }
        env.storage().instance().set(&DataKey::Shares, &shares);
    }

    /// Fans `total` out across shareholders (same asset, transferred now).
    /// Floor division per share; dust goes to the LAST shareholder so the
    /// sum always equals `total` exactly. Returns amounts paid, in order.
    pub fn split(env: Env, from: Address, token: Address, total: i128) -> Vec<i128> {
        from.require_auth();
        let shares: Vec<(Address, u32)> = env
            .storage()
            .instance()
            .get(&DataKey::Shares)
            .unwrap_or_else(|| panic_with_error!(&env, Error::NoShareholders));

        let token_client = token::Client::new(&env, &token);
        let mut paid = Vec::new(&env);
        let mut distributed: i128 = 0;
        let len = shares.len();
        let mut i: u32 = 0;
        while i < len {
            let entry = shares.get(i).unwrap();
            let share = if i == len - 1 {
                total - distributed
            } else {
                total * entry.1 as i128 / BPS_TOTAL as i128
            };
            distributed += share;
            token_client.transfer(&from, &entry.0, &share);
            paid.push_back(share);
            i += 1;
        }
        paid
    }

    pub fn shares(env: Env) -> Vec<(Address, u32)> {
        env.storage()
            .instance()
            .get(&DataKey::Shares)
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotInitialized))
    }
}
```

Notes for the executor:
- The splitter holds **no funds** — each `split` is an atomic `transfer` from `from`; the caller (settle hook) is the payer.
- `entry.1 as i128` arithmetic is safe under `overflow-checks = true`.

- [ ] **Step 2: Run — expect green**

```bash
cargo test --manifest-path stellar/Cargo.toml -p revenue-splitter
```

Expected: `test result: ok` with **7 passed**.

- [ ] **Step 3: Both crates together + wasm build**

```bash
cargo test --manifest-path stellar/Cargo.toml
cd stellar && stellar contract build && cd ..
```

Expected: `receipt-log: 8 passed`, `revenue-splitter: 7 passed`; both `.wasm` files in `stellar/target/wasm32-unknown-unknown/release/`.

- [ ] **Checkpoint:** 15/15 green · both wasm artifacts built

---

### Task 7: Testnet bootstrap script

**Files:**
- Create: `scripts/stellar/setup-testnet.ts`

- [ ] **Step 1: Write the bootstrap script**

```ts
/**
 * Bootstrap a testnet operator account:
 *   1. generate a keypair (printed ONCE — paste the secret into .env.local)
 *   2. fund it via friendbot
 *   3. establish the USDC trustline
 * Usage: pnpm stellar:setup
 */
import {
  Asset,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"; // Circle testnet issuer
const HORIZON_URL = process.env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org";

const horizon = new Horizon.Server(HORIZON_URL);

async function main() {
  const kp = Keypair.random();
  const pub = kp.publicKey();

  const fb = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(pub)}`);
  if (!fb.ok) throw new Error(`friendbot failed: ${fb.status} ${await fb.text()}`);
  console.log("friendbot: funded", pub);

  const account = await horizon.loadAccount(pub);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.changeTrust({ asset: new Asset("USDC", USDC_ISSUER) }))
    .setTimeout(60)
    .complete();
  tx.sign(kp);
  const res = await horizon.submitTransaction(tx);
  if (!res.success) throw new Error(`trustline failed: ${JSON.stringify(res)}`);
  console.log("USDC trustline: established");

  console.log("\nAdd to .env.local (never commit):");
  console.log(`OPERATOR_PUBLIC_KEY=${pub}`);
  console.log(`OPERATOR_SECRET=${kp.secret()}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

- [ ] **Step 2: Run it**

```bash
cd /home/okey/Desktop/Projects/stellar-drips/stellar402
pnpm stellar:setup
```

Expected: `friendbot: funded G…`, `USDC trustline: established`, then the two `OPERATOR_*` lines. Paste them into `.env.local`.

- [ ] **Checkpoint:** funded operator + USDC trustline + secret in `.env.local` (not in the repo)

---

### Task 8: Deploy script + live deployment

**Files:**
- Create: `scripts/stellar/deploy.ts`
- Create: `stellar/deployments.testnet.json` (ids — safe to commit; contains no secrets)

- [ ] **Step 1: Write the deploy script** (shells out to the stellar CLI — the CLI owns upload/instantiate)

```ts
/**
 * Build + deploy both contracts to testnet and initialize them.
 * Writes ids to stellar/deployments.testnet.json and prints .env lines.
 * Usage: OPERATOR_SECRET=S... pnpm stellar:deploy
 *        (or with .env.local already exporting it: pnpm stellar:deploy)
 */
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { Keypair, Networks } from "@stellar/stellar-sdk";

const SECRET = process.env.OPERATOR_SECRET;
if (!SECRET) throw new Error("OPERATOR_SECRET missing (source .env.local)");
const PUB = Keypair.fromSecret(SECRET).publicKey();
const ROOT = path.resolve(__dirname, "../..");
const STELLAR_DIR = path.join(ROOT, "stellar");

function sh(cmd: string): string {
  return execSync(cmd, { cwd: STELLAR_DIR, encoding: "utf8" }).trim();
}

function deploy(wasm: string): string {
  console.log(`deploying ${wasm} …`);
  const id = sh(
    `stellar contract deploy --wasm target/wasm32-unknown-unknown/release/${wasm} ` +
      `--source-key ${SECRET} --network testnet`
  );
  console.log("  ->", id);
  return id;
}

function init(id: string): void {
  sh(
    `stellar contract invoke --id ${id} --source-key ${SECRET} --network testnet ` +
      `-- initialize --admin ${PUB}`
  );
  console.log("  initialized");
}

function main() {
  console.log("building …");
  sh("stellar contract build");

  const receiptLog = deploy("receipt_log.wasm");
  init(receiptLog);
  const splitter = deploy("revenue_splitter.wasm");
  init(splitter);

  const out = {
    network: "testnet" as const,
    deployedAt: new Date().toISOString(),
    operator: PUB,
    receiptLog,
    splitter,
  };
  writeFileSync(path.join(STELLAR_DIR, "deployments.testnet.json"), JSON.stringify(out, null, 2));
  console.log("\nAdd to .env.local:");
  console.log(`STELLAR_NETWORK=testnet`);
  console.log(`STELLAR_RPC_URL=https://soroban-testnet.stellar.org`);
  console.log(`STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org`);
  console.log(`RECEIPT_LOG_CONTRACT_ID=${receiptLog}`);
  console.log(`SPLITTER_CONTRACT_ID=${splitter}`);
  console.log(`PAY_TO_ADDRESS=${PUB}`);
  console.log(`OPERATOR_PUBLIC_KEY=${PUB}`);
}

main();
```

- [ ] **Step 2: Deploy**

```bash
pnpm stellar:deploy
```

Expected: two `-> C…` ids, `initialized` twice, `stellar/deployments.testnet.json` written, env block printed. Paste the env block into `.env.local`.

Note: split the wasm build across the earlier Task 4/6 builds if you are re-running — `stellar contract build` is incremental.

- [ ] **Checkpoint:** both contracts live on testnet · ids committed in `deployments.testnet.json` · no secret in any file that gets committed

---

### Task 9: `lib/stellar/config.ts` + `server-account.ts` + `.env.example`

**Files:**
- Create: `lib/stellar/config.ts`
- Create: `lib/stellar/server-account.ts`
- Modify: `.env.example` (full rewrite below)

- [ ] **Step 1: config.ts** — light accessors for reads, strict config for the settle path

```ts
import { Networks } from "@stellar/stellar-sdk";

export type Network = "testnet" | "mainnet";

function req(name: string, value: string | undefined): string {
  if (!value) throw new Error(`[stellar402] missing env ${name}`);
  return value;
}

export function network(): Network {
  return (process.env.STELLAR_NETWORK ?? "testnet") as Network;
}

export function networkPassphrase(): string {
  return network() === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
}

export function rpcUrl(): string {
  return req(
    "STELLAR_RPC_URL",
    process.env.STELLAR_RPC_URL ?? (network() === "mainnet" ? undefined : "https://soroban-testnet.stellar.org"),
  );
}

/** Read-side: the receipt log only needs id + rpc. Keeps the public UI free of secrets. */
export function receiptLogAddress(): string {
  return req("RECEIPT_LOG_CONTRACT_ID", process.env.RECEIPT_LOG_CONTRACT_ID);
}

/** Settle-side: everything the x402 hook needs. Throws fast when misconfigured. */
export function stellarSettleConfig() {
  const splitter = process.env.SPLITTER_CONTRACT_ID;
  return {
    network: network(),
    rpcUrl: rpcUrl(),
    receiptLog: receiptLogAddress(),
    splitter: splitter && splitter.length > 0 ? splitter : undefined,
    splitBps: BigInt(process.env.SPLITTER_SHARE_BPS ?? "2000"),
    usdc: req("USDC_CONTRACT_ID", process.env.USDC_CONTRACT_ID),
    xlm: req("XLM_CONTRACT_ID", process.env.XLM_CONTRACT_ID),
    payTo: req("PAY_TO_ADDRESS", process.env.PAY_TO_ADDRESS),
    operator: req("OPERATOR_PUBLIC_KEY", process.env.OPERATOR_PUBLIC_KEY),
  };
}
```

- [ ] **Step 2: server-account.ts**

```ts
import { Keypair } from "@stellar/stellar-sdk";

export function operatorKeypair(): Keypair {
  const secret = process.env.OPERATOR_SECRET;
  if (!secret) throw new Error("[stellar402] OPERATOR_SECRET missing (settle path needs it)");
  return Keypair.fromSecret(secret);
}
```

- [ ] **Step 3: rewrite `.env.example`**

```env
# ── App ─────────────────────────────────────────────────────────────
BASE_URL=http://localhost:3000
SOURCE_REPO=https://github.com/OkeyAmy/hbar402   # flipped to stellar402 repo in Task 22
RECEIPTS_TOPIC=stellar402-receipts               # display label for the public log

# ── x402 ────────────────────────────────────────────────────────────
FACILITATOR_URL=https://x402.org/facilitator     # advertises exact on stellar:testnet (fee-sponsored)
BUYER_PRIVATE_KEY=S...                           # reference buyer + spike (testnet secret)

# ── Stellar chain ───────────────────────────────────────────────────
STELLAR_NETWORK=testnet
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org

# generated by `pnpm stellar:setup` / `pnpm stellar:deploy`
OPERATOR_PUBLIC_KEY=G...
OPERATOR_SECRET=S...
PAY_TO_ADDRESS=G...                              # where settlements land (usually = operator)
RECEIPT_LOG_CONTRACT_ID=C...
SPLITTER_CONTRACT_ID=C...                        # optional — unset to skip fan-out
SPLITTER_SHARE_BPS=2000                          # 20% of each settlement, fanned to shareholders

# SEP-41 token contracts on testnet (verified 2026-10-15)
XLM_CONTRACT_ID=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
USDC_CONTRACT_ID=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA  # = USDC_TESTNET_ADDRESS
# shareholders of SPLITTER_CONTRACT_ID need USDC trustlines to GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
```

Note: `XLM_CONTRACT_ID` must equal the output of Task 1 Step 4 — re-verify there if deployment differs.

- [ ] **Checkpoint:** `pnpm typecheck` passes for `lib/stellar/*` · `.env.example` complete

---

### Task 10: Soroban invoke helpers + receipt client + smoke script (live red→green)

**Files:**
- Create: `lib/stellar/soroban.ts` (generic invoke/read)
- Create: `lib/stellar/receipt-client.ts`
- Create: `scripts/stellar/smoke-receipts.ts`

- [ ] **Step 1: `lib/stellar/soroban.ts`**

```ts
import {
  Account,
  Contract,
  rpc as StellarRpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { networkPassphrase, rpcUrl } from "./config";
import { operatorKeypair } from "./server-account";

export function rpc(): StellarRpc.Server {
  const url = rpcUrl();
  return new StellarRpc.Server(url, { allowHttp: url.startsWith("http://") });
}

function txBuilder(account: Account) {
  return new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: networkPassphrase(),
  });
}

async function waitFor(server: StellarRpc.Server, hash: string): Promise<void> {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const res = await server.getTransaction(hash);
    if (res.status === "SUCCESS") return;
    if (res.status === "FAILED") throw new Error(`tx ${hash} FAILED`);
  }
  throw new Error(`timeout waiting for tx ${hash}`);
}

/** Signed, submitted, awaited. Returns the transaction hash. */
export async function invokeContract(
  contractId: string,
  fn: string,
  args: xdr.ScVal[],
): Promise<string> {
  const server = rpc();
  const kp = operatorKeypair();
  const account = await server.getAccount(kp.publicKey());
  const tx = txBuilder(account)
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(60)
    .complete();

  const sim = await server.simulateTransaction(tx);
  if (StellarRpc.Api.isSimulationError(sim)) throw new Error(`simulate ${fn}: ${sim.error}`);

  const prepared = StellarRpc.assembleTransaction(tx, sim).build();
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`send ${fn}: ${JSON.stringify(sent.errorResult)}`);
  await waitFor(server, sent.hash);
  return sent.hash;
}

/** Read-only: simulate (never signed, never submitted). */
export async function readContract<T>(
  contractId: string,
  fn: string,
  args: xdr.ScVal[] = [],
): Promise<T> {
  const server = rpc();
  const kp = operatorKeypair();
  const account = await server.getAccount(kp.publicKey());
  const tx = txBuilder(account)
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(60)
    .complete();
  const sim = await server.simulateTransaction(tx);
  if (StellarRpc.Api.isSimulationError(sim)) throw new Error(`read ${fn}: ${sim.error}`);
  if (!sim.result) throw new Error(`read ${fn}: no result`);
  return scValToNativeT<T>(sim.result.retval);
}

function scValToNativeT<T>(v: xdr.ScVal): T {
  // local import keeps the module's public surface small
  const { scValToNative } = require("@stellar/stellar-sdk") as typeof import("@stellar/stellar-sdk");
  return scValToNative(v) as T;
}
```

> If `require` is unavailable under the repo's module settings, hoist `scValToNative` into the top-level imports instead — same behaviour. Also drop `Account` if only used as a type (it is: `txBuilder` parameter).

- [ ] **Step 2: `lib/stellar/receipt-client.ts`**

```ts
import { nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { receiptLogAddress } from "./config";
import { invokeContract, readContract } from "./soroban";

export type ReceiptRow = {
  seq: number;
  version: number;
  product: string;
  asset: string;
  amount: bigint;
  payer: string;
  pay_to: string;
  tx_hash: string;
  timestamp: number;
};

type RawReceipt = {
  seq: bigint | number;
  version: bigint | number;
  product: string;
  asset: string;
  amount: bigint;
  payer: string;
  pay_to: string;
  tx_hash: string;
  timestamp: bigint | number;
};

function toRow(r: RawReceipt): ReceiptRow {
  return {
    seq: Number(r.seq),
    version: Number(r.version),
    product: r.product,
    asset: r.asset,
    amount: BigInt(r.amount),
    payer: r.payer,
    pay_to: r.pay_to,
    tx_hash: r.tx_hash,
    timestamp: Number(r.timestamp),
  };
}

const str = (s: string) => nativeToScVal(s, { type: "string" });
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u64 = (n: number) => nativeToScVal(n, { type: "u64" });
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });

export type AppendInput = {
  product: string;
  asset: string;
  amount: bigint;
  payer: string;
  payTo: string;
  txHash: string;
};

/** Admin append. Returns the settlement-independent seq (1-based, gapless). */
export async function appendReceipt(input: AppendInput): Promise<{ seq: number; txHash: string }> {
  const txHash = await invokeContract(receiptLogAddress(), "append", [
    str(input.product),
    str(input.asset),
    i128(input.amount),
    str(input.payer),
    str(input.payTo),
    str(input.txHash),
  ]);
  // seq = count after append (cheap, read-only)
  const seq = await receiptCount();
  return { seq, txHash };
}

export async function receiptCount(): Promise<number> {
  const n = await readContract<bigint | number>(receiptLogAddress(), "count");
  return Number(n);
}

export async function receiptPage(from: number, limit: number): Promise<ReceiptRow[]> {
  const raw = await readContract<RawReceipt[]>(receiptLogAddress(), "page", [u64(from), u32(limit)]);
  return raw.map(toRow);
}
```

Note: `appendReceipt` derives its returned seq via `count` — in the single-writer settle path (one server, serialized by the request) that is exact; the authoritative seq is also emitted in the contract event. Do not "optimise" by trusting it under concurrency.

- [ ] **Step 3: smoke script (live verification against the deployed contract)**

```ts
/**
 * Appends one signed smoke receipt to the testnet receipt-log, then reads
 * count + first page. Usage: pnpm --filter . stellar:smoke  →  add script:
 *   "stellar:smoke": "tsx --env-file=.env.local scripts/stellar/smoke-receipts.ts"
 */
import { appendReceipt, receiptCount, receiptPage } from "../../lib/stellar/receipt-client";

async function main() {
  const before = await receiptCount();
  console.log("count before:", before);

  const { seq, txHash } = await appendReceipt({
    product: "smoke-test",
    asset: "XLM",
    amount: 4_000n,
    payer: process.env.OPERATOR_PUBLIC_KEY!,
    payTo: process.env.PAY_TO_ADDRESS!,
    txHash,
  });
  console.log("appended seq", seq, "receipt tx", txHash);

  const after = await receiptCount();
  console.log("count after:", after);
  const page = await receiptPage(1, 5);
  console.log("page[0]:", page[0]);
  if (after !== before + 1) throw new Error("count did not advance by exactly 1");
  console.log("SMOKE OK");
}

const txHash = "smoke-" + Date.now(); // placeholder hash for the smoke row itself
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

Wait — `txHash` is referenced before its declaration in the object literal; hoisting makes this a TDZ bug. Fix by declaring `const txHash = ...` as the first line of `main()`:

```ts
async function main() {
  const txHash = "smoke-" + Date.now();
  const before = await receiptCount();
  // ... rest identical, using local txHash
}
```

- [ ] **Step 4: run it**

```bash
pnpm stellar:smoke
```

Expected: `count before: 0` (or prior n) → `appended seq …` → `count after: n+1` → `page[0]` with the full struct → `SMOKE OK`. **This is the first genuinely-live proof: a signed Soroban transaction we authored.** If simulate fails on token/env, re-check `.env.local` ids against `stellar/deployments.testnet.json`.

- [ ] **Checkpoint:** smoke receipt visible on-chain · `page` returns the struct

---

### Task 11: Splitter client

**Files:**
- Create: `lib/stellar/splitter-client.ts`

- [ ] **Step 1: write it**

```ts
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { invokeContract, readContract } from "./soroban";

const str = (s: string) => nativeToScVal(s, { type: "string" });
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });

/**
 * Fan out `cutBps` of `amount` (same asset) to shareholders via the
 * revenue-splitter contract. No-op when the splitter is unconfigured,
 * the cut rounds to zero, or the amount is not positive.
 * Returns the splitter tx hash, or null when nothing happened.
 */
export async function fanOut(
  amount: bigint,
  assetContractId: string,
): Promise<string | null> {
  const splitterId = process.env.SPLITTER_CONTRACT_ID;
  if (!splitterId) return null;
  if (amount <= 0n) return null;
  const bps = BigInt(process.env.SPLITTER_SHARE_BPS ?? "2000");
  const cut = (amount * bps) / 10_000n;
  if (cut <= 0n) return null;

  return invokeContract(splitterId, "split", [
    str(process.env.OPERATOR_PUBLIC_KEY!),
    str(assetContractId),
    i128(cut),
  ]);
}

export async function currentShares(): Promise<Array<[string, number]>> {
  const splitterId = process.env.SPLITTER_CONTRACT_ID;
  if (!splitterId) return [];
  const raw = await readContract<Array<[string, bigint | number]>>(splitterId, "shares");
  return raw.map(([addr, bps]) => [addr, Number(bps)]);
}
```

Note: `split`'s `from` is the operator, who is also the authorizer — the settlement lands in `payTo`; when `PAY_TO_ADDRESS != OPERATOR_PUBLIC_KEY`, the operator must actually hold a `cut` of the asset for the transfer to succeed. Default setup sets them equal (Task 8), which makes this always work. Documented, not defended.

- [ ] **Step 2: verify**

```bash
pnpm typecheck
```

Expected: clean.

- [ ] **Checkpoint:** splitter client type-checks · no-op semantics when unconfigured

---

### Task 12: `lib/x402/server.ts` — resource server + ExactStellarScheme + settle hook

**Files:**
- Create: `lib/x402/server.ts` (replaces `lib/x402-server.ts`)
- Delete (after wiring lands in Task 14): `lib/x402-server.ts`

- [ ] **Step 1: read the installed types first** (grounding step — the README can lag the tarball)

```bash
ls node_modules/@x402/stellar/dist/
grep -rn "ExactStellarScheme\|class.*ResourceServer\|onAfterSettle\|paymentRequirements" \
  node_modules/@x402/stellar/dist/*.d.ts node_modules/@x402/core/dist/*.d.ts | head -60
cat node_modules/@x402/stellar/README.md | sed -n '/Server/,/Facilitator/p'
```

Record: (a) the exact constructor/config shape of the server-side `ExactStellarScheme`, (b) how the resource server is constructed and `register`ed, (c) the settle-callback parameter name + payload shape, (d) how `paymentRequirements` with explicit `asset` + `amount` are passed. The prototype file `lib/x402-server.ts` is the structural mirror — same shape, different scheme class + chain config. If the installed API diverges from the code below, **adapt the code to the types** and note the delta in this task's checkboxes.

- [ ] **Step 2: write `lib/x402/server.ts`**

```ts
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { USDC_TESTNET_ADDRESS } from "@x402/stellar";
import { FACILITATOR_URL } from "../config";
import { networkPassphrase, rpcUrl, stellarSettleConfig } from "../stellar/config";
import { appendReceipt } from "../stellar/receipt-client";
import { fanOut } from "../stellar/splitter-client";
import { catalog } from "../catalog";

export type SettleDetails = {
  product: string;
  assetLabel: string;      // "XLM" | "USDC" — what we record, human-style
  amountBaseUnits: bigint; // 7-decimal base units
  payer: string;
  payTo: string;
  txHash: string;
};

function logSettleFailure(details: SettleDetails, phase: "append" | "fanout", error: unknown): void {
  console.error(
    JSON.stringify({
      level: "error",
      phase,
      product: details.product,
      seq: null,
      asset: details.assetLabel,
      amountBaseUnits: details.amountBaseUnits.toString(),
      payer: details.payer,
      pay_to: details.payTo,
      tx_hash: details.txHash,
      error: error instanceof Error ? error.message : String(error),
      recoverWith: "pnpm stellar:backfill",
    }),
  );
}

export function makeSettleHandler() {
  return async (settle: SettleDetails): Promise<void> => {
    try {
      await appendReceipt({
        product: settle.product,
        asset: settle.assetLabel,
        amount: settle.amountBaseUnits,
        payer: settle.payer,
        payTo: settle.payTo,
        txHash: settle.txHash,
      });
    } catch (error) {
      logSettleFailure(settle, "append", error);
      return; // receipt is the priority; skip fan-out when append failed
    }
    try {
      const cfg = stellarSettleConfig();
      const assetId =
        settle.assetLabel === "USDC" ? cfg.usdc : cfg.xlm;
      await fanOut(settle.amountBaseUnits, assetId);
    } catch (error) {
      logSettleFailure(settle, "fanout", error);
    }
  };
}

const facilitator = new HTTPFacilitatorClient(FACILITATOR_URL);

let resourceServer: ReturnType<typeof x402ResourceServer> | undefined;

export function getResourceServer() {
  if (resourceServer) return resourceServer;

  const cfg = stellarSettleConfig();
  const settleHandler = makeSettleHandler();

  const server = x402ResourceServer(facilitator);
  server.register("stellar:*", new ExactStellarScheme({
    rpcUrl: cfg.rpcUrl,
    networkPassphrase: networkPassphrase(),
    payTo: cfg.payTo,
    // accepted assets: USDC via money-string (package default parser, 7 dec)
    // + explicit XLM entries built per-request in the route (Task 14).
    usdcContractAddress: USDC_TESTNET_ADDRESS ?? cfg.usdc,
    onAfterSettle: (details: unknown) => settleHandler(normalize(details)),
  }));

  resourceServer = server;
  return server;
}

/** Map the scheme's settle payload onto our receipt shape; tolerate field renames. */
function normalize(raw: unknown): SettleDetails {
  const d = raw as Record<string, unknown>;
  return {
    product: String(d.product ?? d.resource ?? "unknown"),
    assetLabel: String(d.assetLabel ?? d.asset ?? "XLM"),
    amountBaseUnits: BigInt(d.amountBaseUnits ?? d.amount ?? 0),
    payer: String(d.payer ?? ""),
    payTo: String(d.payTo ?? ""),
    txHash: String(d.txHash ?? d.transaction ?? ""),
  };
}
```

Note: the `normalize` shim exists because the exact settle-payload shape is verified in Step 1 against installed types — once verified, **pin the real shape and delete the shim** (do not ship defensive parsing forever). Update the checkbox with the actual type name you found.

- [ ] **Step 3: verify types**

```bash
pnpm typecheck
```

Expected: clean (or the single known delta you noted in Step 1, resolved here).

- [ ] **Checkpoint:** resource server wires ExactStellarScheme · settle hook appends + fans out · failure logs carry full recovery payload

---

### Task 13: `lib/x402/client.ts` + buyer scripts (buy / spike / reference-customer)

**Files:**
- Create: `lib/x402/client.ts` (replaces `lib/x402-hedera-client.ts`)
- Modify: `scripts/buy.ts`, `scripts/spike.ts` (rename of `spike-pay`), `scripts/reference-customer.ts`
- Delete after wiring: `lib/x402-hedera-client.ts`

- [ ] **Step 1: grounding** — same discipline as Task 12 Step 1, but client-side:

```bash
grep -rn "wrapFetchWithPayment\|createEd25519Signer\|x402Client" \
  node_modules/@x402/stellar/dist/*.d.ts node_modules/@x402/fetch/dist/*.d.ts node_modules/@x402/core/dist/*.d.ts | head -40
```

- [ ] **Step 2: write `lib/x402/client.ts`**

```ts
import { x402Client } from "@x402/core/client";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { createEd25519Signer } from "@x402/stellar";
import { wrapFetchWithPayment } from "@x402/fetch";
import { Keypair } from "@stellar/stellar-sdk";

/** Testnet buyer used by scripts; never called by the server. */
export function makePaidFetch(buyerSecret = process.env.BUYER_PRIVATE_KEY) {
  if (!buyerSecret) throw new Error("BUYER_PRIVATE_KEY missing");
  const signer = createEd25519Signer(buyerSecret, "stellar:testnet");
  const client = new x402Client();
  client.register("stellar:*", new ExactStellarScheme(signer));
  return wrapFetchWithPayment(fetch, client);
}

export function buyerPublicKey(buyerSecret = process.env.BUYER_PRIVATE_KEY): string {
  return Keypair.fromSecret(buyerSecret!).publicKey();
}
```

- [ ] **Step 3: rewrite the buyer scripts** to the four Stellar products

```ts
// scripts/buy.ts — one paid call for any product
import { makePaidFetch, buyerPublicKey } from "../lib/x402/client";
import { BASE_URL } from "../lib/config";

const product = process.argv[2] ?? "xlm-spot";
const extra = product === "asset-snapshot"
  ? "&asset=" + encodeURIComponent(process.argv[3] ?? "XLM:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")
  : product === "whale-watch"
    ? "&account=" + (process.argv[3] ?? "GDN...") + "&min=" + (process.argv[4] ?? "1000")
    : "";

async function main() {
  const paidFetch = makePaidFetch();
  const res = await paidFetch(`${BASE_URL}/api/v1/${product}?limit=2${extra}`);
  console.log("HTTP", res.status);
  console.log(JSON.stringify(await res.json(), null, 2));
  console.log("buyer:", buyerPublicKey());
}
main().catch((e) => { console.error(e); process.exit(1); });
```

```ts
// scripts/spike.ts — 5 consecutive paid calls (the burst proof from the spec)
import { makePaidFetch } from "../lib/x402/client";
import { BASE_URL } from "../lib/config";

async function main() {
  const paidFetch = makePaidFetch();
  for (let i = 1; i <= 5; i++) {
    const t0 = Date.now();
    const res = await paidFetch(`${BASE_URL}/api/v1/xlm-spot?limit=5`);
    const body = await res.json();
    console.log(`call ${i}: HTTP ${res.status} in ${Date.now() - t0}ms — xlm=${body.data?.xlm?.usd} ledgers=${body.data?.ledgers?.latest}`);
  }
  console.log("\nNow check the receipts page — all five rows must be there.");
}
main().catch((e) => { console.error(e); process.exit(1); });
```

```ts
// scripts/reference-customer.ts — one wallet, ten calls, the "customer" story
import { makePaidFetch, buyerPublicKey } from "../lib/x402/client";
import { BASE_URL } from "../lib/config";

const PRODUCTS = ["xlm-spot", "network-pulse", "asset-snapshot", "whale-watch"];

async function main() {
  const paidFetch = makePaidFetch();
  const wallet = buyerPublicKey();
  console.log("customer wallet:", wallet);
  for (let i = 0; i < 10; i++) {
    const product = PRODUCTS[i % PRODUCTS.length];
    const url =
      product === "asset-snapshot"
        ? `${BASE_URL}/api/v1/asset-snapshot?asset=XLM%3AGBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
        : `${BASE_URL}/api/v1/${product}`;
    const res = await paidFetch(url);
    const body = await res.json();
    console.log(`call ${i + 1}/10 ${product}: HTTP ${res.status} —`, body.meta?.settlement ?? body);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Checkpoint:** `pnpm typecheck` clean · scripts target the four products · no Hedera import left in `lib/`

---

### Task 14: Route, catalog, config swap

**Files:**
- Modify: `app/api/v1/[product]/route.ts` — Stellar scheme + settle wiring
- Modify: `lib/catalog.ts` — Stellar products, 7-decimal prices
- Modify: `lib/config.ts` — app-level config only (`BASE_URL`, `FACILITATOR_URL`, `SOURCE_REPO`)
- Modify: `package.json` — scripts

- [ ] **Step 1: rewrite `lib/catalog.ts`**

```ts
export type Product = {
  name: string;
  title: string;
  description: string;
  price: { usdcBaseUnits: number; xlmBaseUnits: number }; // 7 dec for both
  endpoint: string;
};

export const CATALOG: Product[] = [
  {
    name: "xlm-spot",
    title: "XLM Spot Price",
    description: "Current XLM/USD from CoinGecko, anchored to the latest Horizon ledger.",
    price: { usdcBaseUnits: 10_000, xlmBaseUnits: 4_000 },
    endpoint: "/api/v1/xlm-spot",
  },
  {
    name: "network-pulse",
    title: "Network Pulse",
    description: "Last 20 ledgers from Horizon — throughput, fees, success rate, cadence.",
    price: { usdcBaseUnits: 20_000, xlmBaseUnits: 8_000 },
    endpoint: "/api/v1/network-pulse",
  },
  {
    name: "asset-snapshot",
    title: "Asset Snapshot",
    description: "Supply, holder count, and flags for any issued asset (SEP-2/11 lookup).",
    price: { usdcBaseUnits: 30_000, xlmBaseUnits: 12_000 },
    endpoint: "/api/v1/asset-snapshot?asset=CODE:ISSUER",
  },
  {
    name: "whale-watch",
    title: "Whale Watch",
    description: "Recent payments at or above a threshold XLM amount, newest first.",
    price: { usdcBaseUnits: 50_000, xlmBaseUnits: 20_000 },
    endpoint: "/api/v1/whale-watch?account=G…&min=1000",
  },
];

export function getProduct(name: string): Product | undefined {
  return CATALOG.find((p) => p.name === name);
}
```

- [ ] **Step 2: rewrite the route** (same shape as prototype — new scheme + Stellar payment requirements)

```ts
import { NextRequest, NextResponse } from "next/server";
import { x402ResourceServer } from "@x402/core/server";
import { USDC_TESTNET_ADDRESS } from "@x402/stellar";
import { getResourceServer } from "../../../lib/x402/server";
import { resolveProduct } from "../../../lib/data/providers";
import { getProduct } from "../../../lib/catalog";

export const dynamic = "force-dynamic";

async function serve(req: NextRequest) {
  const url = new URL(req.url);
  const product = url.pathname.split("/").pop() ?? "";
  const result = await resolveProduct(product, url.searchParams);
  return NextResponse.json({
    ok: true,
    data: result.data,
    meta: result.meta,
    receipts: url.origin + "/receipts",
    docs: url.origin + "/docs",
  });
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const product = url.pathname.split("/").pop() ?? "";
  const entry = getProduct(product);
  if (!entry) return NextResponse.json({ ok: false, error: "unknown_product" }, { status: 404 });

  const server = getResourceServer();
  // XLM entries: static atomic amounts per product (7 dec).
  // USDC: money-string via the scheme's default parser.
  const requirements = server.requirements({
    accepts: [
      {
        scheme: "exact",
        network: "stellar:testnet",
        asset: USDC_TESTNET_ADDRESS,
        maxAmountRequired: String(entry.price.usdcBaseUnits),
        resource: req.url,
        description: entry.description,
        maxTimeoutSeconds: 60,
        extra: { product: entry.name },
      },
      {
        scheme: "exact",
        network: "stellar:testnet",
        asset: process.env.XLM_CONTRACT_ID!,
        maxAmountRequired: String(entry.price.xlmBaseUnits),
        resource: req.url,
        description: entry.description,
        maxTimeoutSeconds: 60,
        extra: { product: entry.name },
      },
    ],
    paysTo: process.env.PAY_TO_ADDRESS!,
  });

  const auth = req.headers.get("x-payment");
  if (!auth) {
    return NextResponse.json(
      { x402: { accepts: requirements }, pricing: entry, receipts: url.origin + "/receipts" },
      { status: 402 },
    );
  }

  const verified = await server.verify(auth, requirements[0]);
  if (!verified.ok) return NextResponse.json({ ok: false, error: "payment_declined", details: verified }, { status: 402 });

  const response = await serve(req);
  const settlement = await server.settle(auth, { ...verified.value, product: entry.name });
  if (!settlement.ok) {
    console.error("[stellar402] settle failed after delivery:", JSON.stringify(settlement));
    return NextResponse.json({ ok: false, error: "settle_failed" }, { status: 502 });
  }
  const withSettlement = await response.json();
  return NextResponse.json({ ...withSettlement, settlement: settlement.value });
}
```

Note: the `verify`/`settle` call shapes come from the Task 1 grounding — adapt if the installed core uses `x402ResourceServer(...)` differently. The important invariants that must survive any adaptation: (a) no `X-Payment` → 402 with per-asset requirements; (b) payment verified before data served; (c) `settle` result and its tx hash reach the response and the settle hook.

- [ ] **Step 3: update `package.json` scripts**

```json
{
  "stellar:setup": "tsx scripts/stellar/setup-testnet.ts",
  "stellar:deploy": "tsx --env-file=.env.local scripts/stellar/deploy.ts",
  "stellar:smoke": "tsx --env-file=.env.local scripts/stellar/smoke-receipts.ts",
  "stellar:backfill": "tsx --env-file=.env.local scripts/stellar/backfill-receipt.ts",
  "contracts:test": "cargo test --manifest-path stellar/Cargo.toml",
  "contracts:build": "cd stellar && stellar contract build",
  "buy": "tsx --env-file=.env.local scripts/buy.ts",
  "spike": "tsx --env-file=.env.local scripts/spike.ts",
  "reference-customer": "tsx --env-file=.env.local scripts/reference-customer.ts"
}
```

Remove the old Hedera script entries (`create-hcs-topic`, `create-credits-token`, `fund-credits`, `create-revenue-account`, `spike-pay`) and delete the scripts themselves.

- [ ] **Checkpoint:** `pnpm typecheck` clean · every old Hedera import and script gone · `pnpm dev` boots without env errors when `.env.local` is complete

---

### Task 15: Data layer — `lib/data/*`

**Files:**
- Create: `lib/data/horizon.ts` (was `lib/mirror.ts`)
- Create: `lib/data/coingecko.ts`
- Create: `lib/data/providers.ts` (was `lib/providers.ts`)
- Modify: `lib/stats.ts` — read counts from the receipt log
- Delete after wiring: `lib/mirror.ts`

- [ ] **Step 1: `lib/data/horizon.ts`** (thin REST wrapper; exact endpoints from Horizon's stable API)

```ts
const HORIZON = () => process.env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${HORIZON()}${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`horizon ${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

type Embedded<T> = { _embedded: { records: T[] } };

export type LedgerRecord = {
  sequence: number;
  close_time: string;
  tx_count: number;
  successful_tx_count: number;
  fee_pool: string;
  base_fee: number;
};

export type PaymentRecord = {
  id: string;               // transaction hash
  paging_token: string;
  source_account: string;
  from: string;
  to: string;
  amount: string;
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  created_at: string;
  type: string;
};

export type AssetRecord = {
  asset_code: string;
  asset_issuer: string;
  amount: string;
  num_accounts: number;
  auth_required: boolean;
  auth_revocable: boolean;
  auth_clawback_enabled: boolean;
  paging_token: string;
  home_domain?: string;
};

export async function recentLedgers(limit = 20): Promise<LedgerRecord[]> {
  const page = await get<Embedded<LedgerRecord>>(`/ledgers?order=desc&limit=${limit}`);
  return page._embedded.records;
}

export async function recentPayments(account: string, limit = 50): Promise<PaymentRecord[]> {
  const page = await get<Embedded<PaymentRecord>>(
    `/accounts/${account}/payments?order=desc&limit=${limit}`,
  );
  return page._embedded.records.filter((r) => r.type === "payment");
}

export async function assetDetails(code: string, issuer: string): Promise<AssetRecord> {
  const page = await get<Embedded<AssetRecord>>(
    `/assets?asset_code=${encodeURIComponent(code)}&asset_issuer=${encodeURIComponent(issuer)}`,
  );
  const record = page._embedded.records[0];
  if (!record) throw new Error(`asset ${code}:${issuer} not found`);
  return record;
}
```

- [ ] **Step 2: `lib/data/coingecko.ts`**

```ts
const CG = "https://api.coingecko.com/api/v3";

export type MarketSnapshot = {
  usd: number;
  change24hPct: number | null;
  volumeUsd24h: number | null;
  marketCapUsd: number | null;
};

export async function stellarMarket(): Promise<MarketSnapshot> {
  const res = await fetch(`${CG}/coins/markets?vs_currency=usd&ids=stellar`, { cache: "no-store" });
  if (!res.ok) throw new Error(`coingecko: HTTP ${res.status}`);
  const [coin] = (await res.json()) as Array<{
    current_price: number;
    price_change_percentage_24h: number | null;
    total_volume: number | null;
    market_cap: number | null;
  }>;
  if (!coin) throw new Error("coingecko: stellar not found");
  return {
    usd: coin.current_price,
    change24hPct: coin.price_change_percentage_24h,
    volumeUsd24h: coin.total_volume,
    marketCapUsd: coin.market_cap,
  };
}
```

- [ ] **Step 3: `lib/data/providers.ts`** — the four products

```ts
import { assetDetails, recentLedgers, recentPayments, PaymentRecord } from "./horizon";
import { stellarMarket } from "./coingecko";

export type ProductResult = { data: Record<string, unknown>; meta: Record<string, unknown> };

function meta(chain: { network: string; horizonUrl: string; rpcUrl: string; ledger: number; ledgerClosedAt: string }) {
  return {
    generatedAt: new Date().toISOString(),
    network: chain.network,
    chain: { horizonUrl: chain.horizonUrl, rpcUrl: chain.rpcUrl, ledger: chain.ledger, ledgerClosedAt: chain.ledgerClosedAt },
  };
}

const network = () => process.env.STELLAR_NETWORK ?? "testnet";

export async function resolveProduct(product: string, params: URLSearchParams): Promise<ProductResult> {
  switch (product) {
    case "xlm-spot": {
      const [market, ledgers] = await Promise.all([stellarMarket(), recentLedgers(1)]);
      const l = ledgers[0];
      return {
        data: { xlm: { usd: market.usd, change24hPct: market.change24hPct, volumeUsd24h: market.volumeUsd24h, marketCapUsd: market.marketCapUsd } },
        meta: meta({ network: network(), horizonUrl: process.env.STELLAR_HORIZON_URL!, rpcUrl: process.env.STELLAR_RPC_URL!, ledger: l.sequence, ledgerClosedAt: l.close_time }),
      };
    }
    case "network-pulse": {
      const ledgers = await recentLedgers(20);
      const totalTx = ledgers.reduce((s, l) => s + l.tx_count, 0);
      const successRate = totalTx === 0 ? 1 : ledgers.reduce((s, l) => s + l.successful_tx_count, 0) / totalTx;
      const gaps = ledgers.map((l, i) => (i === 0 ? 0 : ledgers[i - 1].sequence - l.sequence)).slice(1);
      const latest = ledgers[0];
      return {
        data: {
          ledgers: {
            latest: latest.sequence, window: ledgers.length, totalTx, avgTxPerLedger: totalTx / ledgers.length,
            successRate, medianFeePool: median(ledgers.map((l) => Number(l.fee_pool))),
            maxGap: Math.max(...gaps, 0), meanLedgerCloseSeconds: meanCloseSeconds(ledgers),
          },
        },
        meta: meta({ network: network(), horizonUrl: process.env.STELLAR_HORIZON_URL!, rpcUrl: process.env.STELLAR_RPC_URL!, ledger: latest.sequence, ledgerClosedAt: latest.close_time }),
      };
    }
    case "asset-snapshot": {
      const raw = params.get("asset");
      if (!raw || !raw.includes(":")) throw new MissingParam("asset", "expected CODE:ISSUER");
      const [code, issuer] = raw.split(":");
      const [asset, ledgers] = await Promise.all([assetDetails(code, issuer), recentLedgers(1)]);
      return {
        data: { asset: { code, issuer, amount: asset.amount, accounts: asset.num_accounts, authRequired: asset.auth_required, authRevocable: asset.auth_revocable, clawbackEnabled: asset.auth_clawback_enabled, homeDomain: asset.home_domain } },
        meta: meta({ network: network(), horizonUrl: process.env.STELLAR_HORIZON_URL!, rpcUrl: process.env.STELLAR_RPC_URL!, ledger: ledgers[0].sequence, ledgerClosedAt: ledgers[0].close_time }),
      };
    }
    case "whale-watch": {
      const account = params.get("account");
      const min = params.get("min");
      if (!account) throw new MissingParam("account", "expected G… address");
      if (!min || Number(min) <= 0) throw new MissingParam("min", "expected positive XLM threshold");
      const [payments, ledgers] = await Promise.all([recentPayments(account, 50), recentLedgers(1)]);
      const whales = payments.filter((p) => p.asset_type === "native" && Number(p.amount) >= Number(min));
      return {
        data: { whales: whales.map(whaleRow), thresholdXlm: Number(min), scanned: payments.length },
        meta: meta({ network: network(), horizonUrl: process.env.STELLAR_HORIZON_URL!, rpcUrl: process.env.STELLAR_RPC_URL!, ledger: ledgers[0].sequence, ledgerClosedAt: ledgers[0].close_time }),
      };
    }
    default:
      throw new UnknownProduct(product);
  }
}

export class MissingParam extends Error {
  constructor(public param: string, hint: string) { super(`missing param ${param} — ${hint}`); }
}
export class UnknownProduct extends Error {
  constructor(public product: string) { super(`unknown product ${product}`); }
}

function whaleRow(p: PaymentRecord) {
  return { hash: p.id, from: p.from, to: p.to, amountXlm: Number(p.amount), at: p.created_at };
}
function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
function meanCloseSeconds(ledgers: { close_time: string }[]): number {
  if (ledgers.length < 2) return 0;
  const times = ledgers.map((l) => Date.parse(l.close_time)).sort((a, b) => a - b);
  const span = (times[0] - times[times.length - 1]) / 1000;
  return Math.abs(span / (ledgers.length - 1));
}
```

- [ ] **Step 4: `lib/stats.ts`** — read-side only, no secrets

```ts
import { receiptCount, receiptPage, ReceiptRow } from "./stellar/receipt-client";

export async function stats() {
  try {
    const count = await receiptCount();
    const recent = count > 0 ? await receiptPage(Math.max(1, count - 2), 3) : [];
    return { ok: true as const, count, recent: recent.reverse() };
  } catch {
    return { ok: false as const, count: 0, recent: [] as ReceiptRow[] };
  }
}
```

- [ ] **Checkpoint:** `pnpm typecheck` clean · each product endpoint returns well-formed data without payment (see Step 5)

- [ ] **Step 5: hit the endpoints directly** (dev server + no payment header = 402, but data providers are unit-callable; verify them via a scratch script instead)

```bash
pnpm dev &
sleep 5
curl -s localhost:3000/api/v1/xlm-spot | head -c 400
```

Expected: a 402 JSON with `x402.accepts` (two entries: USDC + XLM) and the `pricing` block. To see the data layer itself, run `npx tsx -e "import('./lib/data/providers').then(m => m.resolveProduct('xlm-spot', new URLSearchParams())).then(console.log)"` with env sourced — expect a `data.xlm.usd` number and `meta.chain.ledger` number.

---

### Task 16: Live spike gate — the E2E proof

**Files:** none new; this is the acceptance gate for everything before the UI.

- [ ] **Step 1: fund the buyer + start the app**

```bash
# fund the reference buyer wallet (from .env.local BUYER_PRIVATE_KEY):
npx tsx --env-file=.env.local -e "
import { Keypair } from '@stellar/stellar-sdk';
const kp = Keypair.fromSecret(process.env.BUYER_PRIVATE_KEY!);
fetch('https://friendbot.stellar.org?addr=' + kp.publicKey()).then(r => console.log('friendbot', r.status));
"
pnpm dev
```

- [ ] **Step 2: the burst**

```bash
pnpm spike
```

Expected: five `HTTP 200` lines, each with live `xlm` price + ledger number. If any returns 402, read the body — the facilitator's decline message names the cause (usually buyer balance or trustline).

- [ ] **Step 3: the receipts landed**

```bash
pnpm stellar:smoke   # re-read; count should now be spike-receipts + 1
```

Expected: count = 6+ (5 spike + smoke), each with gapless seqs 1..N, correct `tx_hash` = the settlement hashes the facilitator returned. Cross-check one hash on the explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`.

- [ ] **Step 4: the customer story**

```bash
pnpm reference-customer
```

Expected: 10/10 `HTTP 200`. If the splitter is configured, also check the splitter tx (`stellar.expert` → the operator account → operations) for fan-out transfers.

- [ ] **Checkpoint (gate before UI):** five-call burst ✓ · gapless receipts with real tx hashes ✓ · customer story ✓ — if any fails, fix forward here; the UI is not allowed to hide a broken backend.

---

### Task 17: UI rebrand — layout, nav, footer, globals tokens

**Files:**
- Modify: `app/layout.tsx` (metadata: title/description → stellar402; purge `hbar402`/Hedera strings)
- Modify: `components/nav.tsx` (wordmark `stellar402`, links: Receipts, Docs, source)
- Create: `components/footer.tsx` (one line: network badge + receipts link)
- Modify: `app/globals.css` (keep ink/violet Space Grotesk + IBM Plex Mono system; add `--seq-rail` token for the receipts rail)

- [ ] **Step 1: grep for every Hedera trace and list it**

```bash
grep -rni "hedera\|hbar\|hbar402\|hashscan\|hiero\|mirror.chainlink" app components lib scripts public 2>/dev/null
```

Expected list (purge targets): nav wordmark `hbar402`, layout metadata, ScanLink→HashScan hrefs, source link → `OkeyAmy/hbar402`, any `HBAR` price labels. Work through every hit before Step 2.

- [ ] **Step 2: apply the rebrand** — `stellar402`, testnet badge, source → the Drips repo URL placeholder `https://github.com/OkeyAmy/stellar402`, explorer links → `https://stellar.expert/explorer/testnet/...`. No functional changes yet — this task only re-skins.

- [ ] **Checkpoint:** grep returns zero Hedera hits · `pnpm dev` renders the rebranded shell

---

### Task 18: Landing page rework

**Files:**
- Modify: `app/page.tsx`

- [ ] **Step 1: rebuild the page** in this order — (1) hero: one line, live XLM price pulled via the existing `stats()`-style server read, (2) four-product catalog cards from `lib/catalog.ts` with real 7-decimal prices rendered as `$0.001 / 4 000 stroops`, (3) "How settlement works" strip: four steps (request → 402 + requirements → facilitator settles on Stellar → receipt appended, hash returned) each with the real tx-hash field name shown, (4) recent-receipts band (first 5 from `receiptPage`), (5) footer.

- [ ] **Step 2: keep every product card's endpoint visible** (the docs UX that survived the port — users should be able to copy the curl).

- [ ] **Step 3:** `pnpm dev` → eyeball at 375px + 1280px; fix overflow.

- [ ] **Checkpoint:** landing renders from live catalog data (no hardcoded products) · prices match `lib/catalog.ts`

---

### Task 19: Receipts explorer page + server action

**Files:**
- Create: `app/receipts/actions.ts` (`"use server"` — page-size fetch via `receiptPage`)
- Create: `app/receipts/page.tsx`

- [ ] **Step 1: server action** — fetches a window (`from`, `limit ≤ 50`) through `receiptPage`; returns rows + count. Never accepts the contract id from the client — always `receiptLogAddress()`.

- [ ] **Step 2: page** — table of seq · product · asset · amount (formatted from base units) · payer (shortened, linked to `stellar.expert/explorer/testnet/account/…`) · tx hash (shortened, linked to `…/tx/…`) · time (relative). Poll every 10 s via the action; stop polling when the tab is hidden (`document.visibilityState`). Empty state: "No receipts yet — be the first to hit an endpoint." Error state: "Receipt log unreachable" + retry.

- [ ] **Step 3:** open `/receipts` with 0 receipts and with 6+ (post-spike); both states render.

- [ ] **Checkpoint:** live rows appear ≤10 s after a `pnpm buy` · links resolve on stellar.expert

---

### Task 20: Docs page rework

**Files:**
- Modify: `app/docs/page.tsx`

- [ ] **Step 1: rewrite** for the four products + both assets: for each product, the curl with a real 402-then-paid example, the exact `maxAmountRequired` in both assets, and the response shape. Add a "Receipts" section explaining seq, gapless guarantee, and the backfill story. Add an "Operators" section: setup → deploy → spike commands.

- [ ] **Checkpoint:** every command in the docs is runnable verbatim from a fresh clone with `.env.local` set

---

### Task 21: Design polish pass (frontend-design skill)

**Files:** `app/**`, `components/**` — visual only.

- [ ] **Step 1:** invoke the `frontend-design` skill; review the four surfaces (landing, receipts, docs, shell) against its bar: type scale, spacing rhythm, contrast, motion restraint, empty/error/loading states.

- [ ] **Step 2:** apply the skill's fixes without changing any wiring, data shape, or endpoint.

- [ ] **Step 3:** `pnpm lint && pnpm typecheck` · re-eyeball 375/768/1280.

- [ ] **Checkpoint:** polish applied · zero functional diff

---

### Task 22: Finish — backfill script, CI, README, final gate

**Files:**
- Create: `scripts/stellar/backfill-receipt.ts`
- Modify: `.github/workflows/ci.yml` (add `contracts` job: `cargo test --manifest-path stellar/Cargo.toml` + wasm build)
- Modify: `README.md` (title → live-on-Stellar; quickstart = setup → deploy → dev → spike; receipt-log contract id + explorer links; credits to prototype + x402.org facilitator)
- Delete: `lib/{hcs,hedera-operator,mirror,x402-hedera-client}.ts`, `scripts/{create-hcs-topic,create-credits-token,fund-credits,create-revenue-account}.ts`, old `spike-pay.ts`

- [ ] **Step 1: backfill script** — takes a structured JSON payload (same shape as the failure log), appends via `appendReceipt`, prints the seq. Docstring: "Run when the settle-hook log shows an `append` failure; the gap in seqs is the audit trail this script closes."

- [ ] **Step 2: CI** — Rust job added; `pnpm typecheck` still green in the existing job.

- [ ] **Step 3: README flip + deletions.**

- [ ] **Step 4: FINAL GATE** — from a clean shell:

```bash
pnpm contracts:test && pnpm typecheck
pnpm stellar:deploy      # re-deploy is fine on testnet; or verify existing ids
pnpm dev & pnpm spike && pnpm reference-customer
```

Expected: 15 Rust tests green · typecheck clean · 5 + 10 paid calls all 200 · receipts page shows the full gapless log with real settlement hashes.

- [ ] **Checkpoint:** every box in this plan checked · repo ready for `git init` + GitHub push + Drips Wave submission

---

## Self-review (plan)

- **Placeholder scan:** the only deferred-to-verification points are the two `@x402/stellar` API grounding steps (Tasks 12/13 Step 1) — deliberate, because they resolve against the *installed* tarball, and each names its structural mirror. The `normalize()` shim in Task 12 carries an explicit "pin and delete" instruction. No `TODO`, no `TBD`.
- **Spec coverage:** spec §5 phases 0–6 map to Tasks 1 · 2–8 · 9–11 · 12–14 · 15 · 16 · 17–22 respectively; success criteria (spec §7) map to Task 16's gate + Task 22's final gate.
- **Risks carried honestly:** the XLM SAC constant (Task 1 verification), the settle-payload shape (Task 12 normalize→pin), operator-asset-holds for fan-out when `PAY_TO_ADDRESS ≠ OPERATOR` (Task 11 note), Horizon/CoinGecko flakiness (smoke scripts retry nothing — failures are surfaced, not masked).
- **Out of scope (named):** TTL extension on receipt entries, mainnet config, splitter shareholder UI, vitest for TS.
