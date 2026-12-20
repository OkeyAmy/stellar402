/**
 * Build + deploy both contracts to testnet and initialize them.
 * Writes ids to stellar/deployments.testnet.json (no secrets) and prints
 * the .env.local block to paste.
 *
 * Usage: pnpm stellar:deploy   (OPERATOR_SECRET sourced from .env.local)
 */
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";

const SECRET = process.env.OPERATOR_SECRET;
if (!SECRET) throw new Error("OPERATOR_SECRET missing (run with --env-file=.env.local)");
const PUB = Keypair.fromSecret(SECRET).publicKey();
const STELLAR_DIR = path.resolve(__dirname, "../../stellar");

function sh(cmd: string): string {
  return execSync(cmd, { cwd: STELLAR_DIR, encoding: "utf8" }).trim();
}

function deploy(wasm: string): string {
  console.log(`deploying ${wasm} …`);
  const id = sh(
    `stellar contract deploy --wasm target/wasm32v1-none/release/${wasm} ` +
      `--source-account ${SECRET} --network testnet`,
  );
  console.log("  ->", id);
  return id;
}

function init(id: string): void {
  sh(
    `stellar contract invoke --id ${id} --source-account ${SECRET} --network testnet ` +
      `-- initialize --admin ${PUB}`,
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
  // seed the share table — split() rejects an empty table on-chain
  sh(
    `stellar contract invoke --id ${splitter} --source-account ${SECRET} --network testnet ` +
      `-- set_shares --shares '${JSON.stringify([[PUB, 10_000]])}'`,
  );
  console.log("  shares seeded (operator 10000 bps — edit on-chain for real splits)");

  const out = {
    network: "testnet" as const,
    deployedAt: new Date().toISOString(),
    operator: PUB,
    receiptLog,
    splitter,
  };
  writeFileSync(
    path.join(STELLAR_DIR, "deployments.testnet.json"),
    JSON.stringify(out, null, 2),
  );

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
