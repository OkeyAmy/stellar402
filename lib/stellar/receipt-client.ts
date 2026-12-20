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
