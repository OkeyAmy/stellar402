/**
 * Backfill a receipt whose settle-hook append failed.
 *
 * When the server logs an `append` failure it prints one structured JSON line
 * carrying the full receipt payload — pass that line here:
 *
 *   pnpm stellar:backfill '{"product":"xlm-spot","asset":"XLM","amountBaseUnits":"4000","payer":"G…","pay_to":"G…","tx_hash":"abc…"}'
 *
 * The gap in seqs is the audit trail this script closes: it stays visible in
 * the log until the operator replays it.
 */
import { appendReceipt, receiptCount } from "../../lib/stellar/receipt-client";

type Payload = {
  product: string;
  asset: string;
  amountBaseUnits: string;
  payer: string;
  pay_to: string;
  tx_hash: string;
};

function parsePayload(raw: string | undefined): Payload {
  if (!raw) {
    throw new Error(
      'pass the failure-log line as JSON, e.g. pnpm stellar:backfill \'{"product":…,"tx_hash":…}\'',
    );
  }
  const parsed = JSON.parse(raw) as Partial<Payload>;
  const missing = (
    ["product", "asset", "amountBaseUnits", "payer", "pay_to", "tx_hash"] as const
  ).filter((k) => !parsed[k]);
  if (missing.length > 0) throw new Error(`payload missing fields: ${missing.join(", ")}`);
  return parsed as Payload;
}

async function main() {
  const payload = parsePayload(process.argv[2]);
  const before = await receiptCount();
  const { seq } = await appendReceipt({
    product: payload.product,
    asset: payload.asset,
    amount: BigInt(payload.amountBaseUnits),
    payer: payload.payer,
    payTo: payload.pay_to,
    txHash: payload.tx_hash,
  });
  const after = await receiptCount();
  console.log(`backfilled: seq ${seq} (${before} -> ${after})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
