import Link from "next/link";
import Nav from "@/components/nav";
import Footer from "@/components/footer";
import { Panel, Pip, ScanLink, Section } from "@/components/ui";
import { PRODUCTS, xlmPrice, usdcPrice } from "@/lib/catalog";
import { amountWithUnit, relativeAge } from "@/lib/format";
import { explorerTx, shortHash } from "@/lib/explorer";
import { receiptCount, receiptPage } from "@/lib/stellar/receipt-client";
import { usdSymbol } from "@/lib/stellar/config";
import { toReceiptDto } from "@/lib/receipt-dto";
import { stellarMarket } from "@/lib/data/coingecko";

export const dynamic = "force-dynamic";

/** Newest N receipts shown in the landing band. */
const RECENT = 5;

const SETTLE_STEPS = [
  {
    n: "01",
    title: "request",
    body: "an agent GETs a product endpoint. No key, no account, no session.",
  },
  {
    n: "02",
    title: "402 + requirements",
    body: "the server answers with exact prices in XLM and USDC — SAC contract ids, base units.",
  },
  {
    n: "03",
    title: "facilitator settles",
    body: "the buyer signs auth entries; x402.org settles the transfer on Stellar testnet, fees sponsored.",
  },
  {
    n: "04",
    title: "receipt appended",
    body: "the settle hook writes the tx hash to the receipt-log contract, then fans out the revenue split.",
  },
];

async function recentReceipts(): Promise<
  { ok: true; count: number; rows: ReturnType<typeof toReceiptDto>[] } | { ok: false }
> {
  try {
    const count = await receiptCount();
    if (count === 0) return { ok: true, count, rows: [] };
    const from = Math.max(1, count - RECENT + 1);
    const rows = await receiptPage(from, RECENT);
    return { ok: true, count, rows: rows.reverse().map(toReceiptDto) };
  } catch {
    return { ok: false };
  }
}

export default async function Home() {
  const [market, receipts] = await Promise.all([
    stellarMarket().catch(() => null),
    recentReceipts(),
  ]);
  const usd = usdSymbol();

  return (
    <>
      <Nav current="/" />

      <main className="mx-auto max-w-5xl px-6 pb-24">
        {/* ── hero ─────────────────────────────────────────────── */}
        <section className="py-14">
          <div className="rise rise-1 flex items-center gap-2">
            <Pip live />
            <p className="label">x402 · stellar testnet · pay-per-query</p>
          </div>

          <h1 className="display rise rise-2 mt-5 max-w-3xl text-3xl leading-[1.15] text-fg sm:text-4xl lg:text-[2.75rem]">
            Stellar data, priced by the call.
            <span className="text-violet"> Settled on-chain,</span> receipted in public.
          </h1>

          <p className="rise rise-3 mt-5 max-w-2xl text-sm leading-relaxed text-muted">
            Five live data endpoints — spot price, network throughput, asset supply, SDEX orderbook
            depth, whale movements — sold over HTTP 402. Fractions of a cent per call, settled in
            XLM or {usd}, no subscription. Every payment appends to a gapless receipt log you can
            audit right now.
          </p>

          <div className="rise rise-4 mt-8 flex flex-wrap items-stretch gap-3">
            <Panel className="min-w-[13rem]">
              <p className="label">xlm / usd</p>
              <p className="readout mt-2 text-violet tabular-nums">
                {market ? `$${market.usd.toFixed(4)}` : "—"}
              </p>
              <p className="mt-1 text-xs text-muted-soft tabular-nums">
                {market?.change24hPct != null
                  ? `${market.change24hPct >= 0 ? "+" : ""}${market.change24hPct.toFixed(2)}% 24h`
                  : "live via coingecko"}
              </p>
            </Panel>

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-stretch">
              <Link href="/docs" className="link flex items-center px-1 text-sm">
                read the docs →
              </Link>
              <Link href="/receipts" className="link flex items-center px-1 text-sm">
                audit the receipts →
              </Link>
            </div>
          </div>
        </section>

        {/* ── catalog ──────────────────────────────────────────── */}
        <Section label="catalog" title={`${PRODUCTS.length} endpoints, two assets, one 402`}>
          <div className="grid gap-4 sm:grid-cols-2">
            {PRODUCTS.map((product) => (
              <Panel key={product.id} className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-fg">
                    <span className="pip pip-live" aria-hidden />
                    <span className="text-sm font-medium">{product.title}</span>
                  </span>
                  <span className="label !text-[0.625rem]">{product.id}</span>
                </div>

                <p className="text-xs leading-relaxed text-muted">{product.description}</p>

                <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-rule pt-3 text-xs tabular-nums">
                  <span className="text-violet">{xlmPrice(product)}</span>
                  <span className="text-teal">
                    {usdcPrice(product)} {usd}
                  </span>
                  <span className="text-muted-soft">
                    {product.priceXlmBaseUnits.toLocaleString()} /{" "}
                    {product.priceUsdcBaseUnits.toLocaleString()} base units
                  </span>
                </div>

                <code className="block truncate text-[0.7rem] text-muted-soft">
                  GET {product.endpoint}
                </code>
              </Panel>
            ))}
          </div>
        </Section>

        {/* ── settlement flow ──────────────────────────────────── */}
        <Section label="settlement" title="how a paid call works">
          <ol className="grid gap-px overflow-hidden border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {SETTLE_STEPS.map((step) => (
              <li key={step.n} className="bg-surface p-5">
                <p className="label !text-violet">{step.n}</p>
                <p className="mt-2 text-sm font-medium text-fg">{step.title}</p>
                <p className="mt-2 text-xs leading-relaxed text-muted-soft">
                  {step.body.replace("USDC", usd)}
                </p>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-muted-soft">
            Settlements land on Stellar testnet via the x402.org facilitator (fees sponsored);
            the receipt contract id is printed by <code className="text-muted">pnpm stellar:deploy</code>{" "}
            and linked in the footer.
          </p>
        </Section>

        {/* ── recent receipts ──────────────────────────────────── */}
        <Section label={`chain-of-record · ${receipts.ok ? receipts.count : "—"} on chain`} title="latest receipts">
          {receipts.ok && receipts.rows.length > 0 ? (
            <Panel className="p-0">
              <ul className="divide-y divide-[color:var(--color-rule)]">
                {receipts.rows.map((row) => (
                  <li
                    key={row.seq}
                    className="receipt-row flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <span className="flex items-center gap-3">
                      <span className="font-medium text-violet tabular-nums">
                        {String(row.seq).padStart(4, "0")}
                      </span>
                      <span className="text-fg">{row.product}</span>
                    </span>
                    <span className="flex items-center gap-4 text-muted-soft">
                      <span className="tabular-nums text-muted">
                        {amountWithUnit(row.amount, row.asset)}
                      </span>
                      <ScanLink href={explorerTx(row.txHash)}>
                        {shortHash(row.txHash, 6, 4)}
                      </ScanLink>
                      <span className="tabular-nums">{relativeAge(row.timestamp)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="border-t border-border px-4 py-3">
                <Link href="/receipts" className="link text-xs">
                  open the full log →
                </Link>
              </div>
            </Panel>
          ) : (
            <Panel>
              <p className="text-muted">no receipts yet</p>
              <p className="mt-2 text-xs text-muted-soft">
                run <code className="text-muted">pnpm buy xlm-spot</code> — the first settled call
                lands here.
              </p>
            </Panel>
          )}
        </Section>
      </main>

      <Footer />
    </>
  );
}
