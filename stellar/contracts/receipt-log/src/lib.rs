#![no_std]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, String, Vec,
};

pub const RECEIPT_VERSION: u32 = 1;
pub const MAX_BATCH: u32 = 20;
const MAX_PAGE: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    NotAdmin = 3,
    EmptyBatch = 4,
    BatchTooLarge = 5,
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

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct ReceiptInput {
    pub product: String,
    pub asset: String,
    pub amount: i128,
    pub payer: String,
    pub pay_to: String,
    pub tx_hash: String,
}

#[contracttype]
pub enum DataKey {
    Admin,
    Count,
    Entry(u64),
}

/// One receipt appended. The topics stay `("receipt", seq)` and the data vector
/// keeps the original field order, so the event is shape-compatible with the
/// pre-`#[contractevent]` form — it additionally appears in the contract's
/// interface spec, where tooling and generated clients can see it.
#[contractevent(topics = ["receipt"], data_format = "vec")]
pub struct ReceiptAppended {
    #[topic]
    pub seq: u64,
    pub product: String,
    pub amount: i128,
    pub asset: String,
    pub payer: String,
    pub tx_hash: String,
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

    /// Appends one receipt and returns its gapless 1-based sequence number.
    /// Emits a `("receipt", seq)` event with the receipt's core fields.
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

        ReceiptAppended {
            seq,
            product,
            amount,
            asset,
            payer,
            tx_hash,
        }
        .publish(&env);
        seq
    }

    /// Appends a bounded batch of receipts (1..=MAX_BATCH), preserving gapless
    /// sequence numbers and emitting `ReceiptAppended` per item.
    pub fn append_many(env: Env, items: Vec<ReceiptInput>) -> Vec<u64> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotInitialized));
        admin.require_auth();
        if items.is_empty() {
            panic_with_error!(&env, Error::EmptyBatch);
        }
        if items.len() > MAX_BATCH {
            panic_with_error!(&env, Error::BatchTooLarge);
        }
        let timestamp = env.ledger().timestamp();
        let mut seq: u64 = env.storage().instance().get(&DataKey::Count).unwrap_or(0);
        let mut seqs = Vec::new(&env);
        for item in items.iter() {
            seq += 1;
            let receipt = Receipt {
                seq,
                version: RECEIPT_VERSION,
                product: item.product.clone(),
                asset: item.asset.clone(),
                amount: item.amount,
                payer: item.payer.clone(),
                pay_to: item.pay_to,
                tx_hash: item.tx_hash.clone(),
                timestamp,
            };
            env.storage().persistent().set(&DataKey::Entry(seq), &receipt);
            ReceiptAppended {
                seq,
                product: item.product,
                amount: item.amount,
                asset: item.asset,
                payer: item.payer,
                tx_hash: item.tx_hash,
            }
            .publish(&env);
            seqs.push_back(seq);
        }
        env.storage().instance().set(&DataKey::Count, &seq);
        seqs
    }

    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::Count).unwrap_or(0)
    }

    pub fn get(env: Env, seq: u64) -> Option<Receipt> {
        env.storage().persistent().get(&DataKey::Entry(seq))
    }

    /// Receipts with `seq >= from`, ascending, at most `limit` (clamped to 1..=50).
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

    /// Newest receipts in descending `seq` order, at most `limit` (clamped to 1..=50).
    pub fn page_latest(env: Env, limit: u32) -> Vec<Receipt> {
        let limit = limit.clamp(1, MAX_PAGE);
        let mut seq = Self::count(env.clone());
        let mut out = Vec::new(&env);
        while seq >= 1 && out.len() < limit {
            if let Some(r) = Self::get(env.clone(), seq) {
                out.push_back(r);
            }
            seq -= 1;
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

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events as _, Ledger};
    use soroban_sdk::{symbol_short, vec, Address, Env, IntoVal, String, Val};

    fn setup(env: &Env) -> (ReceiptLogClient<'_>, Address) {
        let admin = Address::generate(env);
        let contract_id = env.register(ReceiptLog, ());
        let client = ReceiptLogClient::new(env, &contract_id);
        client.initialize(&admin);
        (client, admin)
    }

    fn sample(env: &Env, product: &str) -> (String, String, String, String) {
        // returns (product, asset, payer, tx_hash)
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
        let (p, a, py, t) = sample(&env, "xlm-spot");
        assert!(client.try_append(&p, &a, &4_000, &py, &py, &t).is_err());
    }

    #[test]
    fn append_then_reads() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.timestamp = 1_700_000_000);
        let (client, _) = setup(&env);

        let (p1, a1, payer, t1) = sample(&env, "xlm-spot");
        let (p2, _, _, t2) = sample(&env, "whale-watch");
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
        let (p, a, payer, t) = sample(&env, "network-pulse");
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
        let (p, a, payer, t) = sample(&env, "asset-snapshot");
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

        // with all auths mocked, appends still succeed under the new admin
        let (p, a, payer, t) = sample(&env, "xlm-spot");
        assert_eq!(client.append(&p, &a, &4_000, &payer, &payer, &t), 1);

        // and with auths cleared, appends fail again
        env.set_auths(&[]);
        let (p2, a2, payer2, t2) = sample(&env, "xlm-spot");
        assert!(client.try_append(&p2, &a2, &4_000, &payer2, &payer2, &t2).is_err());
    }

    #[test]
    fn append_emits_event() {
        let env = Env::default();
        env.mock_all_auths();

        // Inline setup: this assertion needs the contract id, which the
        // shared `setup` helper does not return.
        let admin = Address::generate(&env);
        let contract_id = env.register(ReceiptLog, ());
        let client = ReceiptLogClient::new(&env, &contract_id);
        client.initialize(&admin);

        let (p, a, payer, t) = sample(&env, "whale-watch");
        client.append(&p, &a, &20_000, &payer, &payer, &t);

        // Exactly one event: topics ("receipt", seq) and the core fields as a
        // vec in (product, amount, asset, payer, tx_hash) order — the exact
        // shape `append` documents, now emitted via #[contractevent].
        let data: Vec<Val> = vec![
            &env,
            String::from_str(&env, "whale-watch").into_val(&env),
            20_000i128.into_val(&env),
            a.into_val(&env),
            payer.into_val(&env),
            t.into_val(&env),
        ];
        assert_eq!(
            env.events().all(),
            vec![
                &env,
                (
                    contract_id,
                    (symbol_short!("receipt"), 1u64).into_val(&env),
                    data.into_val(&env),
                ),
            ]
        );
    }

    fn sample_input(env: &Env, product: &str, amount: i128, tx: &str) -> ReceiptInput {
        ReceiptInput {
            product: String::from_str(env, product),
            asset: String::from_str(env, "XLM"),
            amount,
            payer: String::from_str(env, "GDNTESTBUYER"),
            pay_to: String::from_str(env, "GDNTESTSELLER"),
            tx_hash: String::from_str(env, tx),
        }
    }

    #[test]
    fn append_many_preserves_gapless_seq_and_emits_events() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.timestamp = 1_700_000_500);
        let admin = Address::generate(&env);
        let contract_id = env.register(ReceiptLog, ());
        let client = ReceiptLogClient::new(&env, &contract_id);
        client.initialize(&admin);

        let (p0, a0, py0, t0) = sample(&env, "xlm-spot");
        assert_eq!(client.append(&p0, &a0, &4_000, &py0, &py0, &t0), 1);

        let batch = vec![
            &env,
            sample_input(&env, "whale-watch", 20_000, "tx-2"),
            sample_input(&env, "network-pulse", 8_000, "tx-3"),
        ];
        let seqs = client.append_many(&batch);
        assert_eq!(env.events().all().len(), 2);
        assert_eq!(seqs, vec![&env, 2u64, 3u64]);
        assert_eq!(client.count(), 3);
        assert_eq!(client.get(&2).unwrap().tx_hash, String::from_str(&env, "tx-2"));
        assert_eq!(client.get(&3).unwrap().tx_hash, String::from_str(&env, "tx-3"));
    }

    #[test]
    fn append_many_enforces_auth_and_batch_bounds() {
        let env = Env::default();
        let (client, _) = setup(&env);
        let one = vec![&env, sample_input(&env, "xlm-spot", 4_000, "tx-1")];
        assert!(client.try_append_many(&one).is_err());

        env.mock_all_auths();
        let empty: Vec<ReceiptInput> = Vec::new(&env);
        assert!(client.try_append_many(&empty).is_err());

        let mut oversized: Vec<ReceiptInput> = Vec::new(&env);
        for _ in 0..=MAX_BATCH {
            oversized.push_back(sample_input(&env, "xlm-spot", 4_000, "tx-over"));
        }
        assert!(client.try_append_many(&oversized).is_err());

        let mut max_ok: Vec<ReceiptInput> = Vec::new(&env);
        for _ in 0..MAX_BATCH {
            max_ok.push_back(sample_input(&env, "xlm-spot", 4_000, "tx-ok"));
        }
        assert_eq!(client.append_many(&max_ok).len(), MAX_BATCH);
        assert_eq!(client.count(), u64::from(MAX_BATCH));
    }

    #[test]
    fn page_latest_returns_descending_and_clamps_limit() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        assert_eq!(client.page_latest(&10).len(), 0);

        let batch = vec![
            &env,
            sample_input(&env, "p1", 1_000, "tx-1"),
            sample_input(&env, "p2", 2_000, "tx-2"),
            sample_input(&env, "p3", 3_000, "tx-3"),
            sample_input(&env, "p4", 4_000, "tx-4"),
        ];
        client.append_many(&batch);

        let top2 = client.page_latest(&2);
        assert_eq!(top2.len(), 2);
        assert_eq!(top2.get(0).unwrap().seq, 4);
        assert_eq!(top2.get(1).unwrap().seq, 3);
        assert_eq!(client.page_latest(&0).get(0).unwrap().seq, 4);
        assert_eq!(client.page_latest(&5_000).len(), 4);
    }
}
