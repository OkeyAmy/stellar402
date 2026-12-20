/**
 * One wallet, ten calls, across all four products — the "customer" story.
 *
 * Generates receipts that read like a real user's history: repeating products,
 * both settlement assets alternating, all landing in the public log with the
 * same payer address.
 *
 * Usage: pnpm reference-customer
 */
import { buy } from "../lib/x402/client";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

const PRODUCTS = ["xlm-spot", "network-pulse", "asset-snapshot", "whale-watch"] as const;
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

function urlFor(product: string): string {
  if (product === "asset-snapshot") {
    return `${BASE}/api/v1/asset-snapshot?asset=${encodeURIComponent(`USDC:${USDC_ISSUER}`)}`;
  }
  if (product === "whale-watch") {
    return `${BASE}/api/v1/whale-watch?account=${process.env.OPERATOR_PUBLIC_KEY ?? ""}&min=0.01`;
  }
  return `${BASE}/api/v1/${product}`;
}

async function main() {
  const privateKey = process.env.BUYER_PRIVATE_KEY;
  if (!privateKey) throw new Error("set BUYER_PRIVATE_KEY");

  console.log("customer wallet:", (await import("../lib/x402/client")).buyerAddress({ privateKey }));

  for (let i = 0; i < 10; i += 1) {
    if (i > 0) {
      // One testnet ledger closes every ~5-6s; see scripts/spike.ts for why
      // rapid consecutive settlements trip the public facilitator.
      await new Promise((resolve) => setTimeout(resolve, 6_500));
    }
    const product = PRODUCTS[i % PRODUCTS.length];
    const prefer = i % 2 === 0 ? "xlm" : "usdc"; // alternate assets like a real wallet
    const result = await buy(urlFor(product), { privateKey, prefer, retries: 2 });
    console.log(
      `call ${i + 1}/10 ${product.padEnd(16)} ${prefer.padEnd(4)} ` +
        `HTTP ${result.status} tx=${result.receipt?.transactionId ?? "-"}`,
    );
    if (result.status !== 200) {
      console.error(result.error?.slice(0, 300));
      process.exit(1);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
