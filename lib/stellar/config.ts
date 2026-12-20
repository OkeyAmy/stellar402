/**
 * Stellar chain configuration.
 *
 * Chain-shaped values (network, RPC, Horizon, contract ids, token contracts)
 * live here; app-level values (base URL, facilitator, repo link) stay in
 * `lib/config.ts`. Read-side helpers (`rpcUrl`, `receiptLogAddress`, …) are
 * separate from `stellarSettleConfig()` so the public UI can read the receipt
 * log without any secrets configured.
 */

import {
  DEFAULT_TESTNET_HORIZON_URL,
  DEFAULT_TESTNET_RPC_URL,
  STELLAR_TESTNET_CAIP2,
  USDC_TESTNET_ADDRESS,
} from "@x402/stellar";
import { Networks } from "@stellar/stellar-sdk";

export type Network = "testnet" | "mainnet";

/** CAIP-2 id this deployment settles on. The facilitator advertises it. */
export const NETWORK = STELLAR_TESTNET_CAIP2; // "stellar:testnet"

/** USDC on Stellar has 7 decimals (SEP-41 default). */
export const TOKEN_DECIMALS = 7;

export function network(): Network {
  return (process.env.STELLAR_NETWORK ?? "testnet") as Network;
}

export function networkPassphrase(): string {
  return network() === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
}

export function rpcUrl(): string {
  const url =
    process.env.STELLAR_RPC_URL ??
    (network() === "testnet" ? DEFAULT_TESTNET_RPC_URL : undefined);
  if (!url) throw new Error("[stellar402] STELLAR_RPC_URL missing (required on mainnet)");
  return url;
}

export function horizonUrl(): string {
  const url =
    process.env.STELLAR_HORIZON_URL ??
    (network() === "testnet" ? DEFAULT_TESTNET_HORIZON_URL : undefined);
  if (!url) throw new Error("[stellar402] STELLAR_HORIZON_URL missing (required on mainnet)");
  return url;
}

/** Receipt-log contract. Read-side: the receipts UI + stats only need this. */
export function receiptLogAddress(): string {
  const id = process.env.RECEIPT_LOG_CONTRACT_ID;
  if (!id) throw new Error("[stellar402] RECEIPT_LOG_CONTRACT_ID missing");
  return id;
}

/** Native (XLM) SEP-41 token contract — the SAC address for this network. */
export function xlmContractId(): string {
  const id = process.env.XLM_CONTRACT_ID;
  if (!id) {
    throw new Error(
      "[stellar402] XLM_CONTRACT_ID missing (native SAC; verify with " +
        "`stellar contract id asset --asset native --network testnet`)",
    );
  }
  return id;
}

/** USDC SEP-41 token contract (SAC). Falls back to the package's testnet constant. */
export function usdcContractId(): string {
  return process.env.USDC_CONTRACT_ID ?? USDC_TESTNET_ADDRESS;
}

/**
 * Display label for the dollar-pegged settlement asset. Defaults to "USDC";
 * `pnpm stellar:setup` points USDC_CONTRACT_ID at a self-issued test USD
 * (USDX) so the demo runs without a manual faucet visit, and sets this to match.
 */
export function usdSymbol(): string {
  return process.env.USD_ASSET_SYMBOL ?? "USDC";
}

export type SettleConfig = {
  network: Network;
  rpcUrl: string;
  receiptLog: string;
  splitter?: string;
  splitBps: bigint;
  usdc: string;
  xlm: string;
  payTo: string;
  operator: string;
};

/** Everything the settle path needs. Throws fast when misconfigured. */
export function stellarSettleConfig(): SettleConfig {
  const req = (name: string, value: string | undefined): string => {
    if (!value) throw new Error(`[stellar402] missing env ${name}`);
    return value;
  };
  const splitter = process.env.SPLITTER_CONTRACT_ID;
  return {
    network: network(),
    rpcUrl: rpcUrl(),
    receiptLog: receiptLogAddress(),
    splitter: splitter && splitter.length > 0 ? splitter : undefined,
    splitBps: BigInt(process.env.SPLITTER_SHARE_BPS ?? "2000"),
    usdc: usdcContractId(),
    xlm: xlmContractId(),
    payTo: req("PAY_TO_ADDRESS", process.env.PAY_TO_ADDRESS),
    operator: req("OPERATOR_PUBLIC_KEY", process.env.OPERATOR_PUBLIC_KEY),
  };
}
