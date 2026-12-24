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

import { StrKey } from "@stellar/stellar-sdk";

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
  {
    id: "orderbook-depth",
    title: "Orderbook depth",
    description:
      "Live Stellar DEX orderbook liquidity for any asset pair: top bid and ask levels, best prices, mid-price and spread in basis points, anchored to the latest Horizon ledger.",
    priceXlmBaseUnits: 16_000, // 0.0016 XLM
    priceUsdcBaseUnits: 40_000, // $0.004
    endpoint: "/api/v1/orderbook-depth?selling=native&buying=CODE:ISSUER",
    params: [
      {
        name: "selling",
        required: true,
        description: "Asset offered for sale, as native or CODE:ISSUER",
        example: "native",
      },
      {
        name: "buying",
        required: true,
        description: "Asset sought to buy, as native or CODE:ISSUER",
        example: "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      },
      {
        name: "limit",
        required: false,
        description: "Top bid/ask levels per side (1-200, default 20)",
        example: "20",
      },
    ],
    returns:
      "selling, buying, limit, bids[] { price, amount, priceR }, asks[] { price, amount, priceR }, bestBid, bestAsk, midPrice, spread, spreadBps",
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

export type StellarAssetSpec =
  | { type: "native" }
  | {
      type: "credit_alphanum4" | "credit_alphanum12";
      code: string;
      issuer: string;
    };

const ASSET_CODE_RE = /^[A-Za-z0-9]{1,12}$/;
export const DEFAULT_ORDERBOOK_LIMIT = 20;
export const MAX_ORDERBOOK_LIMIT = 200;

/** Parses `native` or `CODE:ISSUER` into a validated Stellar asset descriptor. */
export function parseAssetSpec(raw: string | null | undefined): StellarAssetSpec | null {
  if (!raw || raw.trim() !== raw) return null;
  if (raw === "native") return { type: "native" };
  const parts = raw.split(":");
  if (parts.length !== 2) return null;
  const [code, issuer] = parts;
  if (!ASSET_CODE_RE.test(code) || !StrKey.isValidEd25519PublicKey(issuer)) {
    return null;
  }
  return {
    type: code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12",
    code,
    issuer,
  };
}

export function formatAssetSpec(spec: StellarAssetSpec): string {
  return spec.type === "native" ? "native" : `${spec.code}:${spec.issuer}`;
}

export function parseOrderbookLimit(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_ORDERBOOK_LIMIT;
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_ORDERBOOK_LIMIT) return null;
  return n;
}

/** Validates query params against the product spec. Returns an error message or null. */
export function validateParams(product: Product, params: URLSearchParams): string | null {
  for (const spec of product.params) {
    if (spec.required && !params.get(spec.name)) {
      return `Missing required parameter: ${spec.name}`;
    }
  }
  if (product.id === "asset-snapshot") {
    const asset = parseAssetSpec(params.get("asset"));
    if (!asset || asset.type === "native") {
      return "Invalid parameter asset: expected issued asset as CODE:ISSUER with a valid Stellar G-address";
    }
  }
  if (product.id === "orderbook-depth") {
    const selling = parseAssetSpec(params.get("selling"));
    if (!selling) {
      return "Invalid parameter selling: expected native or CODE:ISSUER with a valid Stellar G-address";
    }
    const buying = parseAssetSpec(params.get("buying"));
    if (!buying) {
      return "Invalid parameter buying: expected native or CODE:ISSUER with a valid Stellar G-address";
    }
    if (formatAssetSpec(selling) === formatAssetSpec(buying)) {
      return "Invalid orderbook pair: selling and buying must refer to different assets";
    }
    if (parseOrderbookLimit(params.get("limit")) === null) {
      return `Invalid parameter limit: expected an integer between 1 and ${MAX_ORDERBOOK_LIMIT}`;
    }
  }
  return null;
}
