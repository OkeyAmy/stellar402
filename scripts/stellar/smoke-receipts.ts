/**
 * Appends one signed smoke receipt to the testnet receipt-log, then reads
 * count + the first page. The first genuinely-live proof that we can write
 * our own contract.
 *
 * Usage: pnpm stellar:smoke
 */
import { appendReceipt, receiptCount, receiptPage } from "../../lib/stellar/receipt-client";

async function main() {
  const txHash = "smoke-" + Date.now(); // placeholder hash for the smoke row itself
  const before = await receiptCount();
  console.log("count before:", before);

  const { seq, txHash: settleHash } = await appendReceipt({
    product: "smoke-test",
    asset: "XLM",
    amount: 4_000n,
    payer: process.env.OPERATOR_PUBLIC_KEY!,
    payTo: process.env.PAY_TO_ADDRESS!,
    txHash,
  });
  console.log("appended seq", seq, "receipt tx", settleHash);

  const after = await receiptCount();
  console.log("count after:", after);
  const page = await receiptPage(1, 5);
  console.log("page[0]:", page[0]);
  if (after !== before + 1) throw new Error("count did not advance by exactly 1");
  console.log("SMOKE OK");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
