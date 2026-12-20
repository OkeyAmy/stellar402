import { explorerContract } from "@/lib/explorer";
import { usdSymbol } from "@/lib/stellar/config";

/**
 * One line under the shell: network identity + a direct link to the
 * receipt-log contract on the explorer. The contract id is read server-side
 * from env; when it is not configured the badge still tells the truth.
 */
export default function Footer() {
  const contractId = process.env.RECEIPT_LOG_CONTRACT_ID;

  return (
    <footer className="border-t border-rule">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-xs text-muted-soft">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 border border-border px-2 py-1">
            <span className="pip pip-live" aria-hidden />
            stellar testnet
          </span>
          <span>
            receipt log{" "}
            {contractId ? (
              <a
                href={explorerContract(contractId)}
                target="_blank"
                rel="noreferrer"
                className="link hashish"
              >
                {contractId}
              </a>
            ) : (
              <span className="text-muted-soft">(not configured)</span>
            )}
          </span>
        </div>
        <span>x402 · settles in XLM or {usdSymbol()} · no accounts, no subscriptions</span>
      </div>
    </footer>
  );
}
