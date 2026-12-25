/**
 * Backfill one or more receipts whose settle-hook append failed.
 *
 * Accepts a single JSON line, a JSON array, multiple JSON arguments, or
 * `--file <path>` containing newline-delimited JSON / a JSON array, and submits
 * bounded `append_many` batches (up to 20 receipts per transaction).
 */
import { readFileSync } from "node:fs";
import {
  appendReceiptsBatch,
  MAX_RECEIPT_BATCH,
  receiptCount,
  type AppendInput,
} from "../../lib/stellar/receipt-client";

type Payload = {
  product: string;
  asset: string;
  amountBaseUnits: string;
  payer: string;
  pay_to: string;
  tx_hash: string;
};

function validatePayload(parsed: Partial<Payload>): AppendInput {
  const missing = (
    ["product", "asset", "amountBaseUnits", "payer", "pay_to", "tx_hash"] as const
  ).filter((k) => !parsed[k]);
  if (missing.length > 0) throw new Error(`payload missing fields: ${missing.join(", ")}`);
  return {
    product: parsed.product!,
    asset: parsed.asset!,
    amount: BigInt(parsed.amountBaseUnits!),
    payer: parsed.payer!,
    payTo: parsed.pay_to!,
    txHash: parsed.tx_hash!,
  };
}

function parseRawChunk(raw: string): AppendInput[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    const arr = JSON.parse(trimmed) as Array<Partial<Payload>>;
    return arr.map(validatePayload);
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => validatePayload(JSON.parse(line) as Partial<Payload>));
}

function parseArgs(argv: string[]): AppendInput[] {
  if (argv.length === 0) {
    throw new Error(
      'pass failure-log JSON(s) or --file <path>, e.g. pnpm stellar:backfill \'{"product":…,"tx_hash":…}\'',
    );
  }
  if ((argv[0] === "--file" || argv[0] === "-f") && argv[1]) {
    return parseRawChunk(readFileSync(argv[1], "utf8"));
  }
  return argv.flatMap(parseRawChunk);
}

async function main() {
  const items = parseArgs(process.argv.slice(2));
  if (items.length === 0) throw new Error("no receipts found to backfill");
  const before = await receiptCount();
  const allSeqs: number[] = [];
  for (let i = 0; i < items.length; i += MAX_RECEIPT_BATCH) {
    const chunk = items.slice(i, i + MAX_RECEIPT_BATCH);
    const { seqs } = await appendReceiptsBatch(chunk);
    allSeqs.push(...seqs);
  }
  const after = await receiptCount();
  console.log(`backfilled ${allSeqs.length} receipt(s): seq ${allSeqs.join(", ")} (${before} -> ${after})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
