/**
 * Product catalog.
 *
 * Each product is a real Stellar data endpoint priced in both settlement
 * assets. The route advertises every option in a single 402 and the buyer
 * picks whichever it holds:
 *
 *   XLM    native asset, sub-cent pricing that can drift with the market
 *   USDC   stable unit of account, Circle-issued SAC token
 *
 * Amounts are atomic: 7-decimal base units for BOTH assets (SEP-41 default
 * decimals on Stellar — XLM stroops and USDC base units are both 1e7).
 */

export type ParamSpec = {
  name: string;
  required: boolean;
  description: string;
  example: string;
};

export type Product = {
  id: string;
  title: string;
  description: string;
  /** Price in XLM base units (stroops) when settling in XLM. 1 XLM = 1e7. */
  priceXlmBaseUnits: number;
  /** Price in USDC base units when settling in USDC. 1 USDC = 1e7. */
  priceUsdcBaseUnits: number;
  /** Public path, including query-string placeholder. */
  endpoint: string;
  params: ParamSpec[];
  /** What the buyer gets back, for the docs page. */
  returns: string;
};

export const PRODUCTS: Product[] = [
  {
    id: "xlm-spot",
    title: "XLM spot",
    description:
      "Live XLM/USD spot price with 24h change and volume, anchored to the latest Horizon ledger. The cheapest product in the catalog — priced so an agent polling every minute spends under a cent an hour.",
    priceXlmBaseUnits: 4_000, // 0.0004 XLM
    priceUsdcBaseUnits: 10_000, // $0.001
    endpoint: "/api/v1/xlm-spot",
    params: [],
    returns: "usd, change24hPct, vol24hUsd, marketCapUsd, asOf",
  },
  {
    id: "network-pulse",
    title: "Network pulse",
    description:
      "Live Stellar network throughput measured off Horizon: ledger cadence, transaction counts, success rate and fee totals over the most recent 20 ledgers.",
    priceXlmBaseUnits: 8_000, // 0.0008 XLM
    priceUsdcBaseUnits: 20_000, // $0.002
    endpoint: "/api/v1/network-pulse",
    params: [],
    returns: "latest, window, totalTx, avgTxPerLedger, successRate, medianFeePool, maxGap, meanLedgerCloseSeconds",
  },
  {
    id: "asset-snapshot",
    title: "Asset snapshot",
    description:
      "Supply and distribution snapshot for any issued asset: circulating amount, holder count, auth flags and home domain, straight off Horizon's asset endpoint.",
    priceXlmBaseUnits: 12_000, // 0.0012 XLM
    priceUsdcBaseUnits: 30_000, // $0.003
    endpoint: "/api/v1/asset-snapshot?asset=CODE:ISSUER",
    params: [
      {
        name: "asset",
        required: true,
        description: "issued asset to inspect, as CODE:ISSUER",
        example: "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      },
    ],
    returns: "code, issuer, amount, accounts, authRequired, authRevocable, clawbackEnabled, homeDomain",
  },
  {
    id: "whale-watch",
    title: "Whale watch",
    description:
      "Recent large payments touching an account, ranked by size. Useful for agents that need to react to treasury movements without running their own indexer.",
    priceXlmBaseUnits: 20_000, // 0.002 XLM
    priceUsdcBaseUnits: 50_000, // $0.005
    endpoint: "/api/v1/whale-watch?account=G…&min=100",
    params: [
      {
        name: "account",
        required: true,
        description: "G-address to watch",
        example: "GDN...56 chars",
      },
      {
        name: "min",
        required: false,
        description: "Minimum XLM movement to report (default 100)",
        example: "100",
      },
    ],
    returns: "account, thresholdXlm, whales[] { hash, from, to, amountXlm, at }",
  },
];

export function findProduct(id: string): Product | undefined {
  return PRODUCTS.find((p) => p.id === id);
}

/** Extracts the product id from an /api/v1/<product> style path. */
export function productIdFromPath(path: string): string {
  const segments = path.split("?")[0].split("/").filter(Boolean);
  return segments[segments.length - 1] ?? "";
}

/** Human-readable XLM price, for docs and the catalog UI. */
export function xlmPrice(p: Product): string {
  const value = p.priceXlmBaseUnits / 10_000_000;
  return `${value} XLM`;
}

/** Human-readable USDC price, for docs and the catalog UI. */
export function usdcPrice(p: Product): string {
  const value = (p.priceUsdcBaseUnits / 10_000_000)
    .toFixed(6)
    .replace(/0+$/, "")
    .replace(/\.$/, "");
  return `$${value}`;
}

/** Validates query params against the product spec. Returns an error message or null. */
export function validateParams(product: Product, params: URLSearchParams): string | null {
  for (const spec of product.params) {
    if (spec.required && !params.get(spec.name)) {
      return `Missing required parameter: ${spec.name}`;
    }
  }
  return null;
}
