/**
 * Horizon REST client. Thin wrapper over Horizon's stable JSON API —
 * no SDK needed for reads.
 */

import type { StellarAssetSpec } from "../catalog";
import { horizonUrl } from "../stellar/config";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${horizonUrl()}${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`horizon ${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

type Embedded<T> = { _embedded: { records: T[] } };

export type LedgerRecord = {
  sequence: number;
  close_time: string;
  tx_count: number;
  successful_tx_count: number;
  fee_pool: string;
  base_fee: number;
};

export type PaymentRecord = {
  id: string; // transaction hash
  paging_token: string;
  source_account: string;
  from: string;
  to: string;
  amount: string;
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  created_at: string;
  type: string;
};

export type AssetRecord = {
  asset_code: string;
  asset_issuer: string;
  amount: string;
  num_accounts: number;
  auth_required: boolean;
  auth_revocable: boolean;
  auth_clawback_enabled: boolean;
  paging_token: string;
  home_domain?: string;
};

export async function recentLedgers(limit = 20): Promise<LedgerRecord[]> {
  const page = await get<Embedded<LedgerRecord>>(`/ledgers?order=desc&limit=${limit}`);
  return page._embedded.records;
}

export async function recentPayments(account: string, limit = 50): Promise<PaymentRecord[]> {
  const page = await get<Embedded<PaymentRecord>>(
    `/accounts/${encodeURIComponent(account)}/payments?order=desc&limit=${limit}`,
  );
  return page._embedded.records.filter((r) => r.type === "payment");
}

export async function assetDetails(code: string, issuer: string): Promise<AssetRecord> {
  const page = await get<Embedded<AssetRecord>>(
    `/assets?asset_code=${encodeURIComponent(code)}&asset_issuer=${encodeURIComponent(issuer)}`,
  );
  const record = page._embedded.records[0];
  if (!record) throw new Error(`asset ${code}:${issuer} not found`);
  return record;
}

export type OrderBookPriceR = {
  n: number;
  d: number;
};

export type OrderBookLevelRecord = {
  price_r: OrderBookPriceR;
  price: string;
  amount: string;
};

export type OrderBookAssetDescriptor = {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
};

export type OrderBookRecord = {
  bids: OrderBookLevelRecord[];
  asks: OrderBookLevelRecord[];
  base: OrderBookAssetDescriptor;
  counter: OrderBookAssetDescriptor;
};

function appendOrderBookAsset(
  qs: URLSearchParams,
  prefix: "selling" | "buying",
  spec: StellarAssetSpec,
): void {
  qs.set(`${prefix}_asset_type`, spec.type);
  if (spec.type !== "native") {
    qs.set(`${prefix}_asset_code`, spec.code);
    qs.set(`${prefix}_asset_issuer`, spec.issuer);
  }
}

export function buildOrderBookPath(
  selling: StellarAssetSpec,
  buying: StellarAssetSpec,
  limit = 20,
): string {
  const qs = new URLSearchParams();
  appendOrderBookAsset(qs, "selling", selling);
  appendOrderBookAsset(qs, "buying", buying);
  qs.set("limit", String(limit));
  return `/order_book?${qs.toString()}`;
}

export async function orderBook(
  selling: StellarAssetSpec,
  buying: StellarAssetSpec,
  limit = 20,
): Promise<OrderBookRecord> {
  return get<OrderBookRecord>(buildOrderBookPath(selling, buying, limit));
}
