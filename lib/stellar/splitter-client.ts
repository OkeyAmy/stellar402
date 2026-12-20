/**
 * Revenue-splitter contract client.
 *
 * `fanOut` is called from the settle hook after a receipt append: it fans
 * `SPLITTER_SHARE_BPS` (default 20%) of the settlement amount out to the
 * configured shareholders in the same asset. No-ops when the splitter is
 * unconfigured or the cut rounds to zero. The operator is the payer, so it
 * must actually hold a `cut` of the asset — which it does, because the
 * settlement landed on it moments earlier.
 */

import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { operatorPublicKey } from "./server-account";
import { invokeContract, readContract } from "./soroban";

const addr = (s: string): xdr.ScVal => nativeToScVal(s, { type: "address" });
const i128 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "i128" });

/** Returns the splitter tx hash, or null when nothing happened. */
export async function fanOut(amount: bigint, assetContractId: string): Promise<string | null> {
  const splitterId = process.env.SPLITTER_CONTRACT_ID;
  if (!splitterId) return null;
  if (amount <= 0n) return null;

  const bps = BigInt(process.env.SPLITTER_SHARE_BPS ?? "2000");
  const cut = (amount * bps) / 10_000n;
  if (cut <= 0n) return null;

  // `split` takes (from: Address, token: Address, total: i128) — Address
  // ScVals, NOT strings. A string ScVal compiles fine and only traps at
  // simulation with "VM call trapped: UnreachableCodeReached", which is a
  // miserable thing to debug from a diagnostic event log.
  return invokeContract(splitterId, "split", [
    addr(operatorPublicKey()),
    addr(assetContractId),
    i128(cut),
  ]);
}

export async function currentShares(): Promise<Array<[string, number]>> {
  const splitterId = process.env.SPLITTER_CONTRACT_ID;
  if (!splitterId) return [];
  const raw = await readContract<Array<[string, bigint | number]>>(splitterId, "shares");
  return raw.map(([addr, bps]) => [addr, Number(bps)]);
}
