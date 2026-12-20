/**
 * Reference client. This is the file to copy if you want to buy from
 * stellar402.
 *
 * The whole integration is: build an Ed25519 signer from a Stellar secret,
 * register the Stellar exact scheme, and wrap fetch. After that, a paid
 * endpoint is just an ordinary `fetch` call — the 402 handshake, the
 * auth-entry signing and the retry all happen underneath.
 */

import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { createEd25519Signer, STELLAR_TESTNET_CAIP2 } from "@x402/stellar";
import type { PaymentRequirements } from "@x402/core/types";
import { Keypair } from "@stellar/stellar-sdk";
import { explorerTx } from "../explorer";

/** Which settlement asset the buyer would rather spend. */
export type AssetPreference = "xlm" | "usdc";

/**
 * Chooses which of the server's offered payment options to pay.
 *
 * Both assets are SEP-41 token contract ids, matched structurally — no
 * "which one is USDC" ambiguity like the HTS world had. An explicit contract
 * id pins the choice exactly. If the preferred asset is not on offer we fall
 * back to the first option rather than failing — a buyer that can pay
 * something should not be blocked by a preference.
 */
export function assetSelector(prefer: AssetPreference | string, xlmAsset: string, usdcAsset: string) {
  return (_version: number, requirements: PaymentRequirements[]): PaymentRequirements => {
    const matches = (r: PaymentRequirements): boolean => {
      switch (prefer) {
        case "xlm":
          return r.asset === xlmAsset;
        case "usdc":
          return r.asset === usdcAsset;
        default:
          // An explicit SEP-41 token contract id.
          return r.asset === prefer;
      }
    };
    return requirements.find(matches) ?? requirements[0];
  };
}

export type BuyerConfig = {
  /** Stellar secret key (S…). The payer address derives from it. */
  privateKey: string;
  /** CAIP-2 network, defaults to testnet. */
  network?: `${string}:${string}`;
  /** "xlm" | "usdc", or an explicit SEP-41 token contract id. */
  prefer?: AssetPreference | string;
  /** Token contract ids used to distinguish the offered assets. */
  xlmAsset?: string;
  usdcAsset?: string;
};

/** Builds a `fetch` that transparently pays for 402 responses. */
export function createPayingFetch(config: BuyerConfig) {
  const network = config.network ?? STELLAR_TESTNET_CAIP2;
  const signer = createEd25519Signer(config.privateKey, network);
  const xlmAsset = config.xlmAsset ?? requireAsset("XLM_CONTRACT_ID");
  const usdcAsset = config.usdcAsset ?? process.env.USDC_CONTRACT_ID ?? "";

  return wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network, client: new ExactStellarScheme(signer) }],
    // x402's spend controls allow only the scheme's default asset (USDC on
    // Stellar) and drop everything else BEFORE the selector runs — XLM is a
    // non-default asset, so it must be opted in here or every `prefer: "xlm"`
    // silently falls back to the USDC entry. The cap is 1 XLM per payment
    // (prices top out at 0.002 XLM); USDC keeps the default $1 cap.
    spendControls: {
      allowedAssets: [{ network, asset: xlmAsset, maxAmountPerPayment: "10000000" }],
    },
    paymentRequirementsSelector: assetSelector(config.prefer ?? "xlm", xlmAsset, usdcAsset),
  });
}

function requireAsset(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`[stellar402] ${name} missing for asset selection`);
  return value;
}

export type Receipt = {
  transactionId: string | null;
  explorer: string | null;
  payer: string | null;
  success: boolean;
};

export type PurchaseResult<T = unknown> = {
  status: number;
  data: T | null;
  receipt: Receipt | null;
  error?: string;
};

export function buyerAddress(config: BuyerConfig): string {
  return Keypair.fromSecret(config.privateKey).publicKey();
}

export type BuyOptions = BuyerConfig & {
  /**
   * Extra attempts when the paid request comes back non-200 — the public
   * facilitator intermittently answers 504 at its edge (Cloudflare origin
   * timeout) and the buyer sees a bare 402. Each retry is a FRESH payment
   * (new quote, new auth nonce); a settle that truly failed charges nothing.
   * Note the documented ambiguity: a 504 whose origin actually completed the
   * settle is indistinguishable from one that did not — for micropayments the
   * retry beats the audit, but know the trade-off exists.
   */
  retries?: number;
};

/**
 * One-shot purchase helper: calls a paid URL, pays for it, and returns the
 * data alongside a verifiable receipt.
 */
export async function buy<T = unknown>(
  url: string,
  config: BuyOptions,
): Promise<PurchaseResult<T>> {
  const { retries = 0, ...buyer } = config;
  let result: PurchaseResult<T> | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      // Back off past a ledger close so the fresh payload lands on a fresh
      // sequence — same reason the spike paces its calls.
      await new Promise((resolve) => setTimeout(resolve, 12_000));
      console.error(`[stellar402] retrying purchase (attempt ${attempt + 1}/${retries + 1})`);
    }
    result = await buyOnce<T>(url, buyer);
    if (result.status === 200) return result;
  }
  return result!;
}

async function buyOnce<T>(url: string, config: BuyerConfig): Promise<PurchaseResult<T>> {
  const payingFetch = createPayingFetch(config);

  const res = await payingFetch(url, { headers: { accept: "application/json" } });
  // x402 v2 dropped the `x-` prefix: the settlement receipt comes back on
  // `PAYMENT-RESPONSE`, matching the `PAYMENT-REQUIRED` header on the 402.
  const header = res.headers.get("payment-response") ?? res.headers.get("x-payment-response");

  let receipt: Receipt | null = null;
  if (header) {
    try {
      const settled = decodePaymentResponseHeader(header);
      // The generic SettleResponse field is `transaction`; on Stellar it is
      // the settlement transaction hash (7-char base32 …).
      const txId = settled.transaction || null;
      receipt = {
        transactionId: txId,
        explorer: txId ? explorerTx(txId, "testnet") : null,
        payer: settled.payer ?? null,
        success: settled.success ?? false,
      };
    } catch {
      receipt = null;
    }
  }

  if (!res.ok) {
    return {
      status: res.status,
      data: null,
      receipt,
      error: await res.text().catch(() => "request failed"),
    };
  }

  return { status: res.status, data: (await res.json()) as T, receipt };
}
