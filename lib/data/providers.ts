/**
 * Product resolvers — the data behind each catalog entry.
 *
 * Every product returns the same envelope: `{ data, meta }`, where meta
 * always carries the ledger the answer was anchored to, so a buyer can see
 * exactly which Horizon state paid for their call.
 */

import {
  formatAssetSpec,
  MAX_ORDERBOOK_LIMIT,
  parseAssetSpec,
  parseOrderbookLimit,
} from "../catalog";
import { NETWORK } from "../config";
import { horizonUrl, rpcUrl } from "../stellar/config";
import {
  assetDetails,
  orderBook,
  recentLedgers,
  recentPayments,
  type OrderBookLevelRecord,
  type OrderBookPriceR,
  type OrderBookRecord,
  type PaymentRecord,
} from "./horizon";
import { stellarMarket } from "./coingecko";

export type ProductResult = {
  data: Record<string, unknown>;
  meta: Record<string, unknown>;
};

export class MissingParam extends Error {
  constructor(
    public param: string,
    hint: string,
  ) {
    super(`missing param ${param} — ${hint}`);
  }
}

export class UnknownProduct extends Error {
  constructor(public product: string) {
    super(`unknown product ${product}`);
  }
}

type ChainAnchor = { ledger: number; ledgerClosedAt: string };

function meta(anchor: ChainAnchor) {
  return {
    generatedAt: new Date().toISOString(),
    network: NETWORK,
    chain: {
      horizonUrl: horizonUrl(),
      rpcUrl: rpcUrl(),
      ledger: anchor.ledger,
      ledgerClosedAt: anchor.ledgerClosedAt,
    },
  };
}

function anchorOf(latest: { sequence: number; close_time: string }): ChainAnchor {
  return { ledger: latest.sequence, ledgerClosedAt: latest.close_time };
}

export async function resolveProduct(
  product: string,
  params: URLSearchParams,
): Promise<ProductResult> {
  switch (product) {
    case "xlm-spot": {
      const [market, ledgers] = await Promise.all([stellarMarket(), recentLedgers(1)]);
      return {
        data: {
          xlm: {
            usd: market.usd,
            change24hPct: market.change24hPct,
            vol24hUsd: market.volumeUsd24h,
            marketCapUsd: market.marketCapUsd,
            asOf: new Date().toISOString(),
          },
        },
        meta: meta(anchorOf(ledgers[0])),
      };
    }

    case "network-pulse": {
      const ledgers = await recentLedgers(20);
      const totalTx = ledgers.reduce((sum, l) => sum + l.tx_count, 0);
      const successRate =
        totalTx === 0 ? 1 : ledgers.reduce((sum, l) => sum + l.successful_tx_count, 0) / totalTx;
      const gaps = ledgers
        .map((l, i) => (i === 0 ? 0 : ledgers[i - 1].sequence - l.sequence))
        .slice(1);
      return {
        data: {
          latest: ledgers[0].sequence,
          window: ledgers.length,
          totalTx,
          avgTxPerLedger: totalTx / ledgers.length,
          successRate,
          medianFeePool: median(ledgers.map((l) => Number(l.fee_pool))),
          maxGap: Math.max(...gaps, 0),
          meanLedgerCloseSeconds: meanCloseSeconds(ledgers),
        },
        meta: meta(anchorOf(ledgers[0])),
      };
    }

    case "asset-snapshot": {
      const raw = params.get("asset");
      if (!raw || !raw.includes(":")) {
        throw new MissingParam("asset", "expected CODE:ISSUER");
      }
      const [code, issuer] = raw.split(":");
      const [asset, ledgers] = await Promise.all([
        assetDetails(code, issuer),
        recentLedgers(1),
      ]);
      return {
        data: {
          code,
          issuer,
          amount: asset.amount,
          accounts: asset.num_accounts,
          authRequired: asset.auth_required,
          authRevocable: asset.auth_revocable,
          clawbackEnabled: asset.auth_clawback_enabled,
          homeDomain: asset.home_domain ?? null,
        },
        meta: meta(anchorOf(ledgers[0])),
      };
    }

    case "whale-watch": {
      const account = params.get("account");
      const min = params.get("min");
      if (!account) throw new MissingParam("account", "expected G… address");
      const threshold = min ? Number(min) : 100;
      if (!Number.isFinite(threshold) || threshold <= 0) {
        throw new MissingParam("min", "expected positive XLM threshold");
      }
      const [payments, ledgers] = await Promise.all([
        recentPayments(account, 50),
        recentLedgers(1),
      ]);
      const whales = payments.filter(
        (p) => p.asset_type === "native" && Number(p.amount) >= threshold,
      );
      return {
        data: {
          account,
          thresholdXlm: threshold,
          scanned: payments.length,
          whales: whales.map(whaleRow),
        },
        meta: meta(anchorOf(ledgers[0])),
      };
    }

    case "orderbook-depth": {
      const selling = parseAssetSpec(params.get("selling"));
      if (!selling) {
        throw new MissingParam("selling", "expected native or CODE:ISSUER");
      }
      const buying = parseAssetSpec(params.get("buying"));
      if (!buying) {
        throw new MissingParam("buying", "expected native or CODE:ISSUER");
      }
      if (formatAssetSpec(selling) === formatAssetSpec(buying)) {
        throw new MissingParam("buying", "selling and buying must be distinct assets");
      }
      const limit = parseOrderbookLimit(params.get("limit"));
      if (limit === null) {
        throw new MissingParam("limit", `expected integer 1..${MAX_ORDERBOOK_LIMIT}`);
      }
      const [book, ledgers] = await Promise.all([
        orderBook(selling, buying, limit),
        recentLedgers(1),
      ]);
      const depth = computeOrderbookDepth(book, limit);
      return {
        data: {
          selling: formatAssetSpec(selling),
          buying: formatAssetSpec(buying),
          limit,
          ...depth,
        },
        meta: meta(anchorOf(ledgers[0])),
      };
    }

    default:
      throw new UnknownProduct(product);
  }
}

function whaleRow(p: PaymentRecord) {
  return { hash: p.id, from: p.from, to: p.to, amountXlm: Number(p.amount), at: p.created_at };
}

export type OrderbookLevel = {
  price: number;
  amount: number;
  priceR: OrderBookPriceR;
};

export type OrderbookDepthMetrics = {
  bids: OrderbookLevel[];
  asks: OrderbookLevel[];
  bestBid: number | null;
  bestAsk: number | null;
  midPrice: number | null;
  spread: number | null;
  spreadBps: number | null;
};

function mapLevel(level: OrderBookLevelRecord): OrderbookLevel {
  const rational = level.price_r.d !== 0 ? level.price_r.n / level.price_r.d : Number(level.price);
  const parsedPrice = Number(level.price);
  return {
    price: Number.isFinite(parsedPrice) ? parsedPrice : rational,
    amount: Number(level.amount),
    priceR: { n: level.price_r.n, d: level.price_r.d },
  };
}

export function computeOrderbookDepth(
  book: Pick<OrderBookRecord, "bids" | "asks">,
  limit: number,
): OrderbookDepthMetrics {
  const bids = book.bids.slice(0, limit).map(mapLevel);
  const asks = book.asks.slice(0, limit).map(mapLevel);
  const bestBid = bids.length > 0 ? bids[0].price : null;
  const bestAsk = asks.length > 0 ? asks[0].price : null;

  if (bestBid === null || bestAsk === null || bestBid <= 0 || bestAsk <= 0) {
    return {
      bids,
      asks,
      bestBid,
      bestAsk,
      midPrice: null,
      spread: null,
      spreadBps: null,
    };
  }

  const midRaw = (bestBid + bestAsk) / 2;
  const spreadRaw = bestAsk - bestBid;
  const spreadBpsRaw = midRaw > 0 ? (spreadRaw / midRaw) * 10_000 : null;

  return {
    bids,
    asks,
    bestBid,
    bestAsk,
    midPrice: Number(midRaw.toFixed(7)),
    spread: Number(spreadRaw.toFixed(7)),
    spreadBps: spreadBpsRaw !== null ? Number(spreadBpsRaw.toFixed(2)) : null,
  };
}

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function meanCloseSeconds(ledgers: { close_time: string }[]): number {
  if (ledgers.length < 2) return 0;
  const times = ledgers.map((l) => Date.parse(l.close_time)).sort((a, b) => a - b);
  const spanSec = Math.abs(times[0] - times[times.length - 1]) / 1000;
  return spanSec / (ledgers.length - 1);
}
