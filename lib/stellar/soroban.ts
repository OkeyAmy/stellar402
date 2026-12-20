/**
 * Low-level Soroban invoke/read helpers.
 *
 * `invokeContract` builds, simulates, assembles, signs (as the operator),
 * submits and awaits a contract call. `readContract` does the same up to
 * simulation and returns the result without ever signing or submitting —
 * reads work with no OPERATOR_SECRET configured.
 *
 * Everything up to and including assembly is retried on transport-level
 * failures (RPC 5xx / connection resets): testnet RPC blips are the commonest
 * failure in the settle path and, before submission, they cannot have moved
 * anything. Contract rejections are never retried, and nothing from
 * `sendTransaction` onward is retried — after that point success is ambiguous
 * and retrying could double-execute.
 */

import {
  Account,
  Contract,
  rpc as StellarRpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { networkPassphrase, rpcUrl } from "./config";
import { operatorKeypair } from "./server-account";

/** Valid G-address with account id all zeros — for read-only simulations. */
const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

let cachedServer: StellarRpc.Server | null = null;

export function rpc(): StellarRpc.Server {
  if (cachedServer) return cachedServer;
  const url = rpcUrl();
  cachedServer = new StellarRpc.Server(url, {
    allowHttp: url.startsWith("http://"),
  });
  return cachedServer;
}

function builderFor(account: Account): TransactionBuilder {
  return new TransactionBuilder(account, {
    fee: "100000", // max fee; the assembled tx carries the simulated total
    networkPassphrase: networkPassphrase(),
  });
}

/** Contract-level rejection: deterministic, retrying is pointless. */
class FatalError extends Error {}

/** Connection-level codes that mean the request never executed. */
const TRANSPORT_CODES = [
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_SOCKET",
];

function isTransportError(error: unknown): boolean {
  if (error instanceof FatalError) return false;
  const err = error as { response?: { status?: number }; code?: string; cause?: { code?: string } };
  const status = err?.response?.status;
  if (typeof status === "number") return status >= 500;
  const code = err?.code ?? err?.cause?.code;
  return code != null && TRANSPORT_CODES.includes(code);
}

/** Runs a pre-submit phase, retrying only transport failures (3 attempts). */
async function preSubmit<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (!isTransportError(error)) throw error;
      last = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw last;
}

async function waitForConfirmation(server: StellarRpc.Server, hash: string): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const res = await server.getTransaction(hash);
    if (res.status === "SUCCESS") return;
    if (res.status === "FAILED") throw new Error(`tx ${hash} FAILED on chain`);
  }
  throw new Error(`timeout waiting for tx ${hash}`);
}

/** Signed by the operator, submitted, awaited. Returns the transaction hash. */
export async function invokeContract(
  contractId: string,
  fn: string,
  args: xdr.ScVal[],
): Promise<string> {
  const server = rpc();
  const kp = operatorKeypair();
  const prepared = await preSubmit(async () => {
    const account = await server.getAccount(kp.publicKey());
    const tx = builderFor(account)
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(120)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (StellarRpc.Api.isSimulationError(sim)) {
      throw new FatalError(`simulate ${fn}: ${sim.error}`);
    }
    try {
      return StellarRpc.assembleTransaction(tx, sim).build();
    } catch (error) {
      throw new FatalError(
        `assemble ${fn}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });

  prepared.sign(kp);
  // No retry from here on: a transport failure around send/confirm is
  // ambiguous (the tx may have landed) and retrying could double-execute.
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`send ${fn}: ${JSON.stringify(sent.errorResult)}`);
  }
  await waitForConfirmation(server, sent.hash);
  return sent.hash;
}

/** Read-only: simulate (never signed, never submitted). */
export async function readContract<T>(
  contractId: string,
  fn: string,
  args: xdr.ScVal[] = [],
): Promise<T> {
  const server = rpc();
  // Nothing is ever submitted, so the whole body is retry-safe.
  return preSubmit(async () => {
    const account = new Account(
      process.env.OPERATOR_PUBLIC_KEY ?? NULL_ACCOUNT,
      "0",
    );
    const tx = builderFor(account)
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(120)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (StellarRpc.Api.isSimulationError(sim)) {
      throw new FatalError(`read ${fn}: ${sim.error}`);
    }
    if (!sim.result) throw new FatalError(`read ${fn}: no result in simulation`);
    return scValToNative(sim.result.retval) as T;
  });
}
