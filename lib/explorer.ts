/**
 * Explorer link helpers. Pure string interpolation — safe to import from
 * client components (no stellar-sdk, no env reads).
 */

export type ExplorerKind = "testnet" | "mainnet";

function base(kind: ExplorerKind): string {
  return `https://stellar.expert/explorer/${kind}`;
}

export function explorerTx(hash: string, kind: ExplorerKind = "testnet"): string {
  return `${base(kind)}/tx/${hash}`;
}

export function explorerAccount(address: string, kind: ExplorerKind = "testnet"): string {
  return `${base(kind)}/account/${address}`;
}

export function explorerContract(address: string, kind: ExplorerKind = "testnet"): string {
  return `${base(kind)}/contract/${address}`;
}

export function shortHash(hash: string, lead = 8, tail = 6): string {
  if (hash.length <= lead + tail + 1) return hash;
  return `${hash.slice(0, lead)}…${hash.slice(-tail)}`;
}
