import Nav from "@/components/nav";
import Footer from "@/components/footer";
import ReceiptsBoard from "@/components/receipts-board";
import { Metric, Panel, Pip, Section } from "@/components/ui";
import {
  receiptCount,
  receiptPage,
  receiptPageLatest,
  type ReceiptRow,
} from "@/lib/stellar/receipt-client";
import { toReceiptDto, summarize } from "@/lib/receipt-dto";
import { fmtBase } from "@/lib/format";
import { explorerContract } from "@/lib/explorer";
import { usdSymbol } from "@/lib/stellar/config";
import { RECEIPTS_TOPIC } from "@/lib/config";

export const dynamic = "force-dynamic";

/** Window over which the summary metrics are computed (newest ≤ WINDOW rows). */
const WINDOW = 250;
const PAGE = 50; // contract max page size

/**
 * Fetches the newest WINDOW rows. Pages are requested in parallel — each is a
 * single Soroban simulation, so wall-clock stays at one round trip.
 */
async function loadWindow(count: number): Promise<ReceiptRow[]> {
  const from = Math.max(1, count - WINDOW + 1);
  const starts: number[] = [];
  for (let s = from; s <= Math.min(count, from + WINDOW - 1); s += PAGE) starts.push(s);
  const pages = await Promise.all(
    starts.map((s) => receiptPage(s, Math.min(PAGE, count - s + 1))),
  );
  return pages.flat().sort((a, b) => a.seq - b.seq);
}

export default async function ReceiptsPage() {
  let count = 0;
  let rows: ReceiptRow[] = [];
  let latestRows: ReceiptRow[] = [];
  let failure: string | null = null;

  try {
    [count, latestRows] = await Promise.all([receiptCount(), receiptPageLatest(PAGE)]);
    rows = count <= PAGE ? [...latestRows].reverse() : await loadWindow(count);
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
  }

  const summary = summarize(rows);
  const newest = latestRows.map(toReceiptDto);
  const contractId = process.env.RECEIPT_LOG_CONTRACT_ID;
  const maxProduct = Math.max(1, ...summary.byProduct.map(([, n]) => n));

  return (
    <>
      <Nav current="/receipts" />

      <main className="mx-auto max-w-5xl px-6 pb-24">
        <section className="py-12">
          <div className="flex items-center gap-2">
            <Pip live={!failure} />
            <p className="label">
              chain-of-record · {RECEIPTS_TOPIC}
              {contractId ? (
                <>
                  {" · "}
                  <a
                    href={explorerContract(contractId)}
                    target="_blank"
                    rel="noreferrer"
                    className="link"
                  >
                    contract
                  </a>
                </>
              ) : null}
            </p>
          </div>

          <h1 className="display mt-4 text-2xl text-fg">every settlement, on the ledger</h1>
          <p className="mt-3 max-w-2xl text-sm text-muted">
            Each paid call appends a receipt to the <span className="text-violet">receipt-log</span>{" "}
            Soroban contract: gapless sequence, settlement tx hash, payer, amount. Nothing is
            aggregated away — this page reads the chain directly, newest first.
          </p>

          {failure ? (
            <Panel className="mt-8 border-danger/40">
              <p className="text-danger">receipt log unreachable</p>
              <p className="mt-2 text-xs text-muted-soft">{failure}</p>
              <p className="mt-2 text-xs text-muted-soft">
                check RECEIPT_LOG_CONTRACT_ID + STELLAR_RPC_URL in .env.local, then reload.
              </p>
            </Panel>
          ) : (
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Metric value={String(count)} caption="receipts on chain (all time)" tone="violet" />
              <Metric
                value={String(summary.distinctPayers)}
                caption={`distinct payers · newest ${summary.window}`}
              />
              <Metric
                value={fmtBase(summary.xlmTotal)}
                caption={`XLM settled · newest ${summary.window}`}
                tone="teal"
              />
              <Metric
                value={`$${fmtBase(summary.usdcTotal)}`}
                caption={`${usdSymbol()} settled · newest ${summary.window}`}
                tone="teal"
              />
            </div>
          )}
        </section>

        {!failure && summary.byProduct.length > 0 ? (
          <Section label={`distribution · newest ${summary.window} receipts`} title="what sold">
            <Panel>
              <ul className="space-y-3">
                {summary.byProduct.map(([product, n]) => (
                  <li key={product} className="grid grid-cols-[9rem_1fr_3rem] items-center gap-3">
                    <span className="truncate text-xs text-muted">{product}</span>
                    <span className="hair h-2 overflow-hidden">
                      <span
                        className="block h-full bg-violet-dim"
                        style={{ width: `${(n / maxProduct) * 100}%` }}
                      />
                    </span>
                    <span className="text-right text-xs text-muted-soft tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </Section>
        ) : null}

        {!failure ? (
          <Section label="ledger" title="settlement log">
            <ReceiptsBoard initialRows={newest} initialCount={count} />
            <p className="mt-4 text-xs text-muted-soft">
              Every row links to its settlement on stellar.expert. The contract enforces the
              sequence — a missing hash means a failed append, recoverable with{" "}
              <code className="text-muted">pnpm stellar:backfill</code>.
            </p>
          </Section>
        ) : null}
      </main>

      <Footer />
    </>
  );
}
