/**
 * Bootstrap every Stellar testnet account the demo needs:
 *
 *   OPERATOR — deployer + payTo; friendbot, Circle USDC + USDX trustlines
 *   BUYER    — reference buyer for scripts/buy | spike | customer
 *   ISSUER   — admin of USDX, a self-issued 1:1 test-USD SAC
 *
 * Why a self-issued token? Circle's testnet USDC faucet is manual and
 * rate-limited, which would leave `pnpm customer` (alternating assets)
 * broken out of the box for anyone re-running this demo. USDX is a
 * normal SEP-41 token with 7 decimals — structurally identical to USDC
 * as far as x402 is concerned. To use real Circle USDC instead, point
 * USDC_CONTRACT_ID at Circle's SAC (printed at the end).
 *
 * Secrets are printed ONCE — paste them into .env.local.
 *
 * Usage: pnpm stellar:setup
 */
import { execSync } from "node:child_process";
import {
  Asset,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc as StellarRpc,
} from "@stellar/stellar-sdk";

// Circle's testnet USDC issuer (SEP-11 home: circle.com/stellar-testnet)
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const HORIZON_URL = process.env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org";
const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const USD_CODE = "USDX";
const USD_MINT_TO_BUYER = 100_0000000n; // 100 USDX
const USD_MINT_TO_OPERATOR = 10_0000000n; // 10 USDX

const horizon = new Horizon.Server(HORIZON_URL);
const rpc = new StellarRpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith("http://") });

async function friendbot(kp: Keypair, label: string): Promise<void> {
  // Friendbot 500s intermittently and its own error body suggests retrying.
  let lastDetail = "";
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = await fetch(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(kp.publicKey())}`,
    );
    if (res.ok) {
      console.log(`${label}: funded ${kp.publicKey()}`);
      return;
    }
    lastDetail = `${res.status} ${await res.text()}`;
    if (attempt < 4) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
  }
  throw new Error(`friendbot failed for ${label}: ${lastDetail}`);
}

/** Submits a single signed horizon transaction built over `pub`. */
async function submitHorizon(
  kp: Keypair,
  build: (b: TransactionBuilder) => TransactionBuilder,
): Promise<void> {
  const account = await horizon.loadAccount(kp.publicKey());
  const tx = build(
    new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    }),
  ).setTimeout(60).build();
  tx.sign(kp);
  const res = await horizon.submitTransaction(tx);
  if (!res.successful) throw new Error(`transaction failed: ${JSON.stringify(res)}`);
}

/** Friendbot + Circle USDC trustline; returns env lines for the keypair. */
async function provision(kp: Keypair, label: string): Promise<string> {
  await friendbot(kp, label);
  await submitHorizon(kp, (b) =>
    b.addOperation(Operation.changeTrust({ asset: new Asset("USDC", USDC_ISSUER) })),
  );
  console.log(`${label}: Circle USDC trustline established`);
  return `${label}_PUBLIC_KEY=${kp.publicKey()}\n${label}_SECRET=${kp.secret()}`;
}

/** Mints USDX from the issuer via the Stellar Asset Contract. */
async function mintUsd(issuerKp: Keypair, sacId: string, to: string, amount: bigint): Promise<void> {
  const account = await rpc.getAccount(issuerKp.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      new Contract(sacId).call(
        "mint",
        nativeToScVal(to, { type: "address" }),
        nativeToScVal(amount, { type: "i128" }),
      ),
    )
    .setTimeout(120)
    .build();
  const prepared = await rpc.prepareTransaction(tx);
  prepared.sign(issuerKp);
  const sent = await rpc.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`mint send failed: ${JSON.stringify(sent.errorResult)}`);
  }
  for (let i = 0; i < 30; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const status = await rpc.getTransaction(sent.hash);
    if (status.status === "SUCCESS") return;
    if (status.status === "FAILED") throw new Error(`mint tx failed: ${sent.hash}`);
  }
  throw new Error(`mint timeout: ${sent.hash}`);
}

/** Registers (deploys) the SAC for an issued asset; returns its contract id. */
function deploySac(asset: string, issuer: Keypair): string {
  const candidates = ["stellar", `${process.env.HOME}/.local/bin/stellar`];
  let lastError: unknown;
  for (const bin of candidates) {
    try {
      return execSync(
        `${bin} contract asset deploy --asset ${asset} ` +
          `--source-account ${issuer.secret()} --network testnet`,
        { encoding: "utf8" },
      ).trim();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function main() {
  // 1. operator + buyer: friendbot + Circle USDC trustline
  const operator = Keypair.random();
  const buyer = Keypair.random();
  const operatorLines = await provision(operator, "OPERATOR");
  const buyerLines = await provision(buyer, "BUYER");

  // 2. issuer: friendbot only — issuers hold no trustlines
  const issuer = Keypair.random();
  await friendbot(issuer, "ISSUER");

  // 3. USDX trustlines, then mint
  await submitHorizon(operator, (b) =>
    b.addOperation(Operation.changeTrust({ asset: new Asset(USD_CODE, issuer.publicKey()) })),
  );
  await submitHorizon(buyer, (b) =>
    b.addOperation(Operation.changeTrust({ asset: new Asset(USD_CODE, issuer.publicKey()) })),
  );
  console.log("USDX trustlines: established (operator, buyer)");

  const sacId = deploySac(`${USD_CODE}:${issuer.publicKey()}`, issuer);
  console.log(`USDX SAC deployed: ${sacId}`);

  await mintUsd(issuer, sacId, buyer.publicKey(), USD_MINT_TO_BUYER);
  console.log("USDX minted: 100 → buyer");
  await mintUsd(issuer, sacId, operator.publicKey(), USD_MINT_TO_OPERATOR);
  console.log("USDX minted: 10 → operator");

  console.log("\nAdd to .env.local (never commit):");
  console.log(operatorLines);
  console.log(buyerLines);
  console.log("\n# settlement asset: self-issued test USD (works out of the box)");
  console.log(`USDC_CONTRACT_ID=${sacId}`);
  console.log(`USD_ASSET_SYMBOL=${USD_CODE}`);
  console.log("\n# …or real Circle USDC (obtain testnet USDC via faucet.circle.com):");
  console.log("USDC_CONTRACT_ID=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  console.log("USD_ASSET_SYMBOL=USDC");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
