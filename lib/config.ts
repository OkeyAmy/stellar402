/**
 * App-level configuration. Chain-shaped values live in `lib/stellar/config.ts`.
 *
 * Everything the route, the resource server and the scripts need to agree on —
 * network, facilitator, pay-to address — is read through here.
 */

import { STELLAR_TESTNET_CAIP2 } from "@x402/stellar";
import { usdcContractId, xlmContractId } from "./stellar/config";

/** CAIP-2 network this deployment settles on. */
export const NETWORK = STELLAR_TESTNET_CAIP2; // "stellar:testnet"

/**
 * Facilitator that verifies and settles payments.
 *
 * x402.org advertises `exact` on `stellar:testnet` with fees sponsored
 * (`areFeesSponsored: true`), so buyers pay the full amount and the
 * facilitator absorbs the network fee.
 */
export const FACILITATOR_URL = process.env.FACILITATOR_URL ?? "https://x402.org/facilitator";

/** Account (G-address) that receives x402 settlements. */
export const PAY_TO = process.env.PAY_TO_ADDRESS ?? "";

/** Display label for the public receipt log. */
export const RECEIPTS_TOPIC = process.env.RECEIPTS_TOPIC ?? "stellar402-receipts";

/** Native XLM as a SEP-41 token contract (SAC). */
export function xlmAsset(): string {
  return xlmContractId();
}

/** Circle USDC as a SEP-41 token contract (SAC) on this network. */
export function usdcAsset(): string {
  return usdcContractId();
}

/** Public base URL, used to build absolute `resource` URLs in 402 responses. */
export function baseUrl(): string {
  if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/** Throws if the server is missing the config it needs to accept payments. */
export function assertServerConfig(): void {
  if (!PAY_TO) {
    throw new Error("PAY_TO_ADDRESS must be set to receive x402 payments");
  }
  // Fail at handler-build time rather than mid-settle:
  xlmAsset();
  usdcAsset();
}
