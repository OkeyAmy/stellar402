/**
 * Buyer CLI. This is the "any agent can use this" entry point.
 *
 *   pnpm buy xlm-spot
 *   pnpm buy asset-snapshot --asset "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
 *   pnpm buy whale-watch --account GDN… --min 1000 --asset usdc
 */

import { PRODUCTS, findProduct, usdcPrice, xlmPrice } from "../lib/catalog";
import { buy, buyerAddress, type AssetPreference } from "../lib/x402/client";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

function parseArgs(argv: string[]) {
  const [productId, ...rest] = argv;
  const params = new URLSearchParams();
  let asset: AssetPreference = "xlm";

  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i]?.replace(/^--/, "");
    const value = rest[i + 1];
    if (!key || value === undefined) continue;
    if (key === "asset") {
      asset = value as AssetPreference;
      continue;
    }
    params.set(key, value);
  }

  return { productId, params, asset };
}

async function main() {
  const { productId, params, asset } = parseArgs(process.argv.slice(2));

  if (!productId) {
    console.log("usage: pnpm buy <product> [--param value ...] [--asset xlm|usdc]\n");
    console.log("products:");
    for (const p of PRODUCTS) {
      console.log(
        `  ${p.id.padEnd(16)} ${xlmPrice(p).padEnd(11)} / ${usdcPrice(p).padEnd(9)} ${p.title}`,
      );
      for (const spec of p.params) {
        const flag = `--${spec.name}`;
        console.log(
          `    ${flag.padEnd(14)} ${spec.required ? "(required)" : "(optional)"} ${spec.description}`,
        );
      }
    }
    process.exit(1);
  }

  const product = findProduct(productId);
  if (!product) {
    console.error(`unknown product: ${productId}`);
    console.error(`available: ${PRODUCTS.map((p) => p.id).join(", ")}`);
    process.exit(1);
  }

  const privateKey = process.env.BUYER_PRIVATE_KEY;
  if (!privateKey) {
    console.error("set BUYER_PRIVATE_KEY (a funded testnet secret starting with S)");
    process.exit(1);
  }

  const query = params.toString();
  const url = `${BASE}/api/v1/${product.id}${query ? `?${query}` : ""}`;
  const price = asset === "usdc" ? usdcPrice(product) : xlmPrice(product);

  console.log(`GET   ${url}`);
  console.log(`price ${price} (${asset})`);
  console.log(`payer ${buyerAddress({ privateKey })}\n`);

  const result = await buy(url, { privateKey, prefer: asset });

  if (result.status !== 200) {
    console.error(`failed: HTTP ${result.status}`);
    if (result.error) console.error(result.error.slice(0, 600));
    process.exit(1);
  }

  console.log("--- data ---");
  console.log(JSON.stringify(result.data, null, 2));

  if (result.receipt) {
    console.log("\n--- receipt ---");
    console.log(`settled : ${result.receipt.success}`);
    console.log(`payer   : ${result.receipt.payer ?? "-"}`);
    console.log(`tx      : ${result.receipt.transactionId ?? "-"}`);
    console.log(`explorer: ${result.receipt.explorer ?? "-"}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
