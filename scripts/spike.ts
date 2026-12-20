/**
 * The spike: 5 consecutive paid calls against a running dev server.
 *
 * Proves the whole loop end to end — 402 → auth-entry signing → facilitator
 * settlement on Stellar testnet → settle-hook receipt append → data returned.
 * Afterwards the receipts page must show all five rows.
 *
 * Usage: pnpm dev & pnpm spike
 */
import { buy } from "../lib/x402/client";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

async function main() {
  const privateKey = process.env.BUYER_PRIVATE_KEY;
  if (!privateKey) throw new Error("set BUYER_PRIVATE_KEY");

  for (let i = 1; i <= 5; i += 1) {
    if (i > 1) {
      // One testnet ledger closes every ~5-6s. The public facilitator
      // intermittently 402s a payment whose predecessor settled less than a
      // ledger ago (sequence/auth-nonce reuse on its side), so pace the buys.
      await new Promise((resolve) => setTimeout(resolve, 6_500));
    }
    const t0 = Date.now();
    const result = await buy<{ data?: { xlm?: { usd?: number }; latest?: number } }>(
      `${BASE}/api/v1/xlm-spot?limit=5`,
      { privateKey, prefer: "xlm", retries: 2 },
    );
    if (result.status !== 200) {
      console.error(`call ${i}: HTTP ${result.status} — ${result.error?.slice(0, 300)}`);
      process.exit(1);
    }
    console.log(
      `call ${i}: HTTP 200 in ${Date.now() - t0}ms — xlm=$${result.data?.data?.xlm?.usd} ` +
        `ledger=${result.data?.data?.latest ?? "-"}`,
    );
  }
  console.log("\nNow check the receipts page — all five rows must be there.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
