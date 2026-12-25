"use server";

/**
 * Server actions for the receipts explorer. The client polls `fetchReceipts`
 * every 10s while the tab is visible; everything chain-facing stays on the
 * server (reads need no secrets, but they never cross the boundary either).
 */

import { receiptCount, receiptPageLatest } from "@/lib/stellar/receipt-client";
import { toReceiptDto, type FetchResult } from "@/lib/receipt-dto";

export async function fetchReceipts(limit: number): Promise<FetchResult> {
  try {
    const [count, rows] = await Promise.all([receiptCount(), receiptPageLatest(limit)]);
    return { ok: true, count, rows: rows.map(toReceiptDto) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
