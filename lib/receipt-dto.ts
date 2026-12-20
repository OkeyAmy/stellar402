/**
 * Flight-safe receipt rows + window summaries. Pure — used by the server
 * action (which cannot export anything but async functions) and by the
 * receipts page. All BigInt values are decimal strings on the wire.
 */

import type { ReceiptRow } from "@/lib/stellar/receipt-client";

export type ReceiptDto = {
  seq: number;
  product: string;
  asset: string;
  /** base units (7 decimals) as a decimal string */
  amount: string;
  payer: string;
  txHash: string;
  timestamp: number;
};

export type FetchResult =
  | { ok: true; count: number; rows: ReceiptDto[] }
  | { ok: false; error: string };

export function toReceiptDto(r: ReceiptRow): ReceiptDto {
  return {
    seq: r.seq,
    product: r.product,
    asset: r.asset,
    amount: r.amount.toString(),
    payer: r.payer,
    txHash: r.tx_hash,
    timestamp: r.timestamp,
  };
}

export type WindowSummary = {
  /** rows examined (the newest ≤ window cap) */
  window: number;
  distinctPayers: number;
  /** settled totals per asset, base units as strings */
  xlmTotal: string;
  usdcTotal: string;
  /** [productId, count], most-served first */
  byProduct: Array<[string, number]>;
};

export function summarize(rows: ReceiptRow[]): WindowSummary {
  const payers = new Set<string>();
  const perProduct = new Map<string, number>();
  let xlm = 0n;
  let usdc = 0n;

  for (const r of rows) {
    payers.add(r.payer);
    perProduct.set(r.product, (perProduct.get(r.product) ?? 0) + 1);
    if (r.asset === "USDC") usdc += r.amount;
    else xlm += r.amount;
  }

  return {
    window: rows.length,
    distinctPayers: payers.size,
    xlmTotal: xlm.toString(),
    usdcTotal: usdc.toString(),
    byProduct: [...perProduct.entries()].sort((a, b) => b[1] - a[1]),
  };
}
