/**
 * Receipt-log contract client.
 *
 * `appendReceipt` is admin-authenticated (the settle path signs as the
 * operator); reads are unauthenticated simulations. Amounts are 7-decimal
 * base units for both XLM and USDC, as integers.
 */

import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { receiptLogAddress } from "./config";
import { invokeContract, readContract } from "./soroban";

export type ReceiptRow = {
  seq: number;
  version: number;
  product: string;
  asset: string;
  amount: bigint;
  payer: string;
  pay_to: string;
  tx_hash: string;
  timestamp: number;
};

type RawReceipt = {
  seq: bigint | number;
  version: bigint | number;
  product: string;
  asset: string;
  amount: bigint;
  payer: string;
  pay_to: string;
  tx_hash: string;
  timestamp: bigint | number;
};

function toRow(r: RawReceipt): ReceiptRow {
  return {
    seq: Number(r.seq),
    version: Number(r.version),
    product: r.product,
    asset: r.asset,
    amount: BigInt(r.amount),
    payer: r.payer,
    pay_to: r.pay_to,
    tx_hash: r.tx_hash,
    timestamp: Number(r.timestamp),
  };
}

const str = (s: string): xdr.ScVal => nativeToScVal(s, { type: "string" });
const i128 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "i128" });
const u64 = (n: number): xdr.ScVal => nativeToScVal(n, { type: "u64" });
const u32 = (n: number): xdr.ScVal => nativeToScVal(n, { type: "u32" });

export const MAX_RECEIPT_BATCH = 20;

function toReceiptInputScVal(input: AppendInput): xdr.ScVal {
  const fields: Array<[string, xdr.ScVal]> = [
    ["amount", i128(input.amount)],
    ["asset", str(input.asset)],
    ["pay_to", str(input.payTo)],
    ["payer", str(input.payer)],
    ["product", str(input.product)],
    ["tx_hash", str(input.txHash)],
  ];
  fields.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return xdr.ScVal.scvMap(
    fields.map(([k, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val })),
  );
}

export type AppendInput = {
  product: string;
  asset: string;
  amount: bigint;
  payer: string;
  payTo: string;
  txHash: string;
};

/**
 * Appends one receipt under operator auth.
 *
 * The returned seq is read back via `count` — exact in the settle path (one
 * server, serialized by the request); the authoritative seq is also emitted in
 * the contract event. Do not trust it under concurrent writers.
 */
export async function appendReceipt(
  input: AppendInput,
): Promise<{ seq: number; txHash: string }> {
  const txHash = await invokeContract(receiptLogAddress(), "append", [
    str(input.product),
    str(input.asset),
    i128(input.amount),
    str(input.payer),
    str(input.payTo),
    str(input.txHash),
  ]);
  const seq = await receiptCount();
  return { seq, txHash };
}

export async function receiptCount(): Promise<number> {
  const n = await readContract<bigint | number>(receiptLogAddress(), "count");
  return Number(n);
}

/** Receipts with `seq >= from`, ascending, at most `limit` (contract clamps to 50). */
export async function receiptPage(from: number, limit: number): Promise<ReceiptRow[]> {
  const raw = await readContract<RawReceipt[]>(receiptLogAddress(), "page", [
    u64(Math.max(1, Math.floor(from))),
    u32(Math.min(50, Math.max(1, Math.floor(limit)))),
  ]);
  return raw.map(toRow);
}

/** Newest receipts in descending `seq` order, at most `limit` (contract clamps to 50). */
export async function receiptPageLatest(limit: number): Promise<ReceiptRow[]> {
  const raw = await readContract<RawReceipt[]>(receiptLogAddress(), "page_latest", [
    u32(Math.min(50, Math.max(1, Math.floor(limit)))),
  ]);
  return raw.map(toRow);
}

/** Appends a batch of 1..=MAX_RECEIPT_BATCH receipts in a single transaction. */
export async function appendReceiptsBatch(
  inputs: AppendInput[],
): Promise<{ seqs: number[]; txHash: string }> {
  if (inputs.length === 0) throw new Error("appendReceiptsBatch requires at least 1 receipt");
  if (inputs.length > MAX_RECEIPT_BATCH) {
    throw new Error(`appendReceiptsBatch exceeds max batch size (${MAX_RECEIPT_BATCH})`);
  }
  const vecVal = xdr.ScVal.scvVec(inputs.map(toReceiptInputScVal));
  const txHash = await invokeContract(receiptLogAddress(), "append_many", [vecVal]);
  const endSeq = await receiptCount();
  const startSeq = Math.max(1, endSeq - inputs.length + 1);
  const seqs = inputs.map((_, idx) => startSeq + idx);
  return { seqs, txHash };
}
