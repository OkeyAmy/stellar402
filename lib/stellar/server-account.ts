/**
 * The operator account: the key that authorizes receipt-log appends and
 * splitter transfers, and the address that receives x402 settlements.
 *
 * Server-only. The secret is read from env and never leaves this module.
 */

import { Keypair } from "@stellar/stellar-sdk";

export function operatorKeypair(): Keypair {
  const secret = process.env.OPERATOR_SECRET;
  if (!secret) throw new Error("[stellar402] OPERATOR_SECRET missing (settle path needs it)");
  return Keypair.fromSecret(secret);
}

export function operatorPublicKey(): string {
  const pub = process.env.OPERATOR_PUBLIC_KEY;
  if (pub) return pub;
  return operatorKeypair().publicKey();
}
