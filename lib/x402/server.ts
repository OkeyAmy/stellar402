/**
 * x402 resource server, Stellar flavour.
 *
 * Registers the Stellar `exact` scheme against a facilitator that advertises
 * `stellar:testnet` (x402.org, fees sponsored). On Stellar the payment is a
 * SEP-41 token transfer inside a Soroban transaction: the client signs auth
 * entries, the facilitator rebuilds, submits, and reports the settlement
 * transaction hash back to us.
 *
 * The scheme constructor takes no config — the built-in money parser already
 * treats USDC (7 decimals) as the default asset, and our route always states
 * the asset + amount explicitly anyway.
 */

import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { FACILITATOR_URL, NETWORK } from "../config";
import { productIdFromPath } from "../catalog";
import { appendReceipt } from "../stellar/receipt-client";
import { fanOut } from "../stellar/splitter-client";
import { usdcContractId, usdSymbol, xlmContractId } from "../stellar/config";

export type SettleDetails = {
  product: string;
  assetLabel: string; // "XLM" | "USDC" | raw contract id fallback
  assetContract: string; // SEP-41 token contract the payment moved
  amountBaseUnits: bigint;
  payer: string;
  payTo: string;
  txHash: string;
};

/**
 * Append/fan-out failures are logged as one structured line carrying the
 * complete receipt payload, so `pnpm stellar:backfill` can replay it later.
 * The gap in seqs stays visible until then — that is the audit trail.
 */
function logSettleFailure(details: SettleDetails, phase: "append" | "fanout", error: unknown): void {
  console.error(
    JSON.stringify({
      level: "error",
      phase,
      product: details.product,
      asset: details.assetLabel,
      assetContract: details.assetContract,
      amountBaseUnits: details.amountBaseUnits.toString(),
      payer: details.payer,
      pay_to: details.payTo,
      tx_hash: details.txHash,
      error: error instanceof Error ? error.message : String(error),
      recoverWith: "pnpm stellar:backfill",
    }),
  );
}

function productFromResource(resourceUrl: string): string {
  try {
    return productIdFromPath(new URL(resourceUrl).pathname) || "unknown";
  } catch {
    return productIdFromPath(resourceUrl) || "unknown";
  }
}

let serverPromise: Promise<x402ResourceServer> | null = null;

/**
 * Returns the shared resource server, initialising it on first use.
 *
 * The memoised value is deliberately cleared if initialisation fails —
 * `initialize()` fetches supported payment kinds over the network, so a
 * transient facilitator hiccup must not poison every subsequent request
 * until process restart. Dropping the promise on failure means the next
 * request simply retries.
 */
export function getResourceServer(): Promise<x402ResourceServer> {
  if (serverPromise) return serverPromise;

  serverPromise = (async () => {
    const facilitatorClient = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
    const server = new x402ResourceServer(facilitatorClient).register(
      NETWORK,
      new ExactStellarScheme(),
    );

    // Fires only after the facilitator confirms settlement, so a receipt can
    // never exist for a payment that did not land.
    server.onAfterSettle(async (ctx) => {
      if (!ctx.result.success) return;

      const assetContract = ctx.requirements.asset;
      const usdc = usdcContractId();
      const xlm = xlmContractId();
      const usd = usdSymbol();
      const assetLabel =
        assetContract === usdc ? usd : assetContract === xlm ? "XLM" : assetContract;

      let amountBaseUnits = 0n;
      try {
        amountBaseUnits = BigInt(ctx.requirements.amount);
      } catch {
        // Unparseable amount: still append (proof of payment), amount logs as 0
        // and the failure line below on fan-out will name the problem.
      }

      const details: SettleDetails = {
        product: productFromResource(ctx.paymentPayload.resource?.url ?? ""),
        assetLabel,
        assetContract,
        amountBaseUnits,
        payer: ctx.result.payer ?? "unknown",
        payTo: ctx.requirements.payTo,
        txHash: ctx.result.transaction,
      };

      try {
        await appendReceipt({
          product: details.product,
          asset: details.assetLabel,
          amount: details.amountBaseUnits,
          payer: details.payer,
          payTo: details.payTo,
          txHash: details.txHash,
        });
      } catch (error) {
        logSettleFailure(details, "append", error);
        return; // the receipt is the priority; skip fan-out when it failed
      }

      try {
        await fanOut(details.amountBaseUnits, details.assetContract);
      } catch (error) {
        logSettleFailure(details, "fanout", error);
      }
    });

    // Facilitator-side failures were previously invisible: the wrapper turns
    // them into a bare 402/5xx and the buyer sees nothing. Log the real error
    // so an operator can tell a bad payload from a sick facilitator.
    server.onVerifyFailure(async (ctx) => {
      console.error(
        JSON.stringify({
          level: "error",
          phase: "verify",
          product: productFromResource(ctx.paymentPayload.resource?.url ?? ""),
          asset: ctx.requirements.asset,
          amount: ctx.requirements.amount,
          error: ctx.error instanceof Error ? ctx.error.message : String(ctx.error),
        }),
      );
    });

    server.onSettleFailure(async (ctx) => {
      console.error(
        JSON.stringify({
          level: "error",
          phase: `settle:${ctx.phase}`,
          product: productFromResource(ctx.paymentPayload.resource?.url ?? ""),
          asset: ctx.requirements.asset,
          amount: ctx.requirements.amount,
          error: ctx.error instanceof Error ? ctx.error.message : String(ctx.error),
        }),
      );
    });

    // `initialize()` fetches supported payment kinds over the network and the
    // public facilitator is intermittently slow. A couple of quick retries turn
    // a visible 500 into a slightly slower first request.
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await server.initialize();
        return server;
      } catch (err) {
        lastError = err;
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, attempt * 400));
        }
      }
    }
    throw lastError;
  })();

  serverPromise.catch(() => {
    serverPromise = null;
  });

  return serverPromise;
}
