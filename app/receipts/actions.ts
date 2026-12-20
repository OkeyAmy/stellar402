"use server";

/**
 * Server actions for the receipts explorer. The client polls `fetchReceipts`
 * every 10s while the tab is visible; everything chain-facing stays on the
 * server (reads need no secrets, but they never cross the boundary either).
 */

import { receiptCount, receiptPage } from "@/lib/stellar/receipt-client";
import { toReceiptDto, type FetchResult } from "@/lib/receipt-dto";

export async function fetchReceipts(from: number, limit: number): Promise<FetchResult> {
  try {
    const count = await receiptCount();
    const rows = await receiptPage(from, limit);
    return { ok: true, count, rows: rows.map(toReceiptDto) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
