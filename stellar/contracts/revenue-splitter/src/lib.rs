#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env,
    Vec,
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
    Admin,
    Shares,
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
        if shares.is_empty() {
            // initialize() defaults to an empty table; splitting into it would
            // silently move nothing, which reads like success to the caller.
            panic_with_error!(&env, Error::NoShareholders);
        }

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

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::token::{StellarAssetClient, TokenClient};
    use soroban_sdk::{vec, Address, Env};

    fn setup(env: &Env) -> (RevenueSplitterClient<'_>, Address) {
        let admin = Address::generate(env);
        let contract_id = env.register(RevenueSplitter, ());
        let client = RevenueSplitterClient::new(env, &contract_id);
        client.initialize(&admin);
        (client, admin)
    }

    // sdk 23: the SAC is registered with an admin address (any address works
    // here — all auths are mocked in these tests).
    fn token_pair(env: &Env) -> (Address, TokenClient<'_>) {
        let sac = env.register_stellar_asset_contract_v2(Address::generate(env));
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
        assert!(client.try_set_shares(&vec![&env]).is_err());
        // sum != 10_000
        assert!(client
            .try_set_shares(&vec![&env, (a.clone(), 9_999u32)])
            .is_err());
        assert!(client
            .try_set_shares(&vec![
                &env,
                (a.clone(), 6_000u32),
                (b.clone(), 6_000u32)
            ])
            .is_err());
    }

    #[test]
    fn set_shares_requires_auth() {
        let env = Env::default(); // no auth mocks
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        assert!(client
            .try_set_shares(&vec![&env, (a, 10_000u32)])
            .is_err());
    }

    #[test]
    fn split_fails_before_shares_set() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let from = Address::generate(&env);
        let (token_addr, _) = token_pair(&env);
        assert!(client.try_split(&from, &token_addr, &1_000).is_err());
    }

    #[test]
    fn split_pays_proportional_and_dust_to_last() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        let b = Address::generate(&env);
        let from = Address::generate(&env);
        client.set_shares(&vec![&env, (a.clone(), 5_000u32), (b.clone(), 5_000u32)]);

        let (token_addr, token) = token_pair(&env);
        StellarAssetClient::new(&env, &token_addr).mint(&from, &1_001);
        assert_eq!(token.balance(&from), 1_001);

        // 1001 * 5000 / 10000 = 500 floor; last gets 1001 - 500 = 501 (dust)
        let paid = client.split(&from, &token_addr, &1_001);
        assert_eq!(paid, vec![&env, 500i128, 501i128]);
        assert_eq!(token.balance(&a), 500);
        assert_eq!(token.balance(&b), 501);
        assert_eq!(token.balance(&from), 0);
    }

    #[test]
    fn split_from_equal_to_sole_shareholder() {
        // Live wiring: payTo is the sole shareholder, so split() transfers
        // from the operator to itself. Must be a no-op-looking success.
        let env = Env::default();
        env.mock_all_auths();
        let (client, _) = setup(&env);
        let from = Address::generate(&env);
        client.set_shares(&vec![&env, (from.clone(), 10_000u32)]);

        let (token_addr, token) = token_pair(&env);
        StellarAssetClient::new(&env, &token_addr).mint(&from, &800);

        let paid = client.split(&from, &token_addr, &800);
        assert_eq!(paid, vec![&env, 800i128]);
        assert_eq!(token.balance(&from), 800); // round-trip, balance unchanged
    }

    #[test]
    fn split_requires_from_auth() {
        let env = Env::default();
        let (client, _) = setup(&env);
        let a = Address::generate(&env);
        let from = Address::generate(&env);
        env.mock_all_auths();
        client.set_shares(&vec![&env, (a, 10_000u32)]);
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
        client.set_shares(&vec![&env, (a, 2_500u32), (b, 7_500u32)]);
        let shares = client.shares();
        assert_eq!(shares.len(), 2);
        assert_eq!(shares.get(0).unwrap().1, 2_500);
        assert_eq!(shares.get(1).unwrap().1, 7_500);
    }
}
