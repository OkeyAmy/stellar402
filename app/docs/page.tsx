import Nav from "@/components/nav";
import Footer from "@/components/footer";
import { Code, Panel, Section } from "@/components/ui";
import { PRODUCTS, usdcPrice, xlmPrice } from "@/lib/catalog";
import { usdcContractId, usdSymbol, xlmContractId } from "@/lib/stellar/config";

export const dynamic = "force-dynamic";

const CLIENT_SNIPPET = `// Any funded testnet secret is a buyer. No accounts, no API keys.
import { createPayingFetch, buy } from "./lib/x402/client";

// ── one-shot: buy() hands you data + a verifiable receipt ──────────────
const { data, receipt } = await buy("http://localhost:3000/api/v1/xlm-spot", {
  privateKey: process.env.BUYER_PRIVATE_KEY!, // "S…"
  prefer: "xlm",                              // or "usdc", or a token contract id
});
console.log(data.xlm.usd, receipt?.transactionId);

// ── or: a fetch that pays transparently on 402 ─────────────────────────
const paidFetch = createPayingFetch({ privateKey: "S…", prefer: "usdc" });
const res = await paidFetch(
  "http://localhost:3000/api/v1/orderbook-depth?selling=native&buying=USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
);
console.log(await res.json());`;

function curl402(): string {
  return `$ curl -i http://localhost:3000/api/v1/xlm-spot

HTTP/1.1 402 Payment Required
content-type: application/json

{
  "x402": { "accepts": [
    { "scheme": "exact", "network": "stellar:testnet",
      "asset": "${xlmContractId()}",   // SEP-41 token contract (SAC)
      "maxAmountRequired": "4000",                  // 7-decimal base units
      "payTo": "G…" },
    { "scheme": "exact", "network": "stellar:testnet",
      "asset": "${usdcContractId()}",
      "maxAmountRequired": "10000", "payTo": "G…" }
  ] },
  "pricing": { "xlm-spot": … },
  "hint": "…"
}`;
}

const OPERATOR_SNIPPET = `# 1. operator account: friendbot + trustlines + test USD (prints S… once)
pnpm stellar:setup

# 2. contracts: 15 tests, then wasm artifacts
pnpm contracts:test
pnpm contracts:build

# 3. deploy both + initialize; paste the printed .env.local block
pnpm stellar:deploy

# 4. run the loop
pnpm dev            # serve the 402 surface
pnpm spike          # 5 settled calls -> watch /receipts fill up
pnpm customer       # 10 calls, alternating XLM/USDC, same wallet

# if the settle hook ever fails to append (logged JSON line):
pnpm stellar:backfill '{"product":…,"tx_hash":…}'`;

export default function DocsPage() {
  const usd = usdSymbol();
  return (
    <>
      <Nav current="/docs" />

      <main className="mx-auto max-w-5xl px-6 pb-24">
        <section className="py-12">
          <p className="label">docs</p>
          <h1 className="display mt-4 text-2xl text-fg">one 402, two assets, zero accounts</h1>
          <p className="mt-3 max-w-2xl text-sm text-muted">
            Every endpoint answers an unpaid request with HTTP 402 and exact payment requirements
            on <span className="text-violet">stellar:testnet</span>. The client signs, the
            facilitator settles, the data comes back — and a receipt lands in the public log with
            the settlement tx hash. Amounts are 7-decimal base units for both assets (SEP-41).
          </p>
        </section>

        <Section label="client" title="buy in twenty lines">
          <Code>{CLIENT_SNIPPET}</Code>
          <Panel className="mt-4">
            <p className="text-xs text-muted">
              Both assets are SEP-41 token contracts:{" "}
              <span className="text-violet">XLM</span> ={" "}
              <code className="hashish">{xlmContractId()}</code>, <span className="text-teal">{usd}</span>{" "}
              = <code className="hashish">{usdcContractId()}</code>. <code>prefer</code> accepts{" "}
              <code>&quot;xlm&quot;</code>, <code>&quot;usdc&quot;</code>, or any explicit token contract id — matched
              structurally against what the server offered.
            </p>
          </Panel>
        </Section>

        <Section label="catalog" title="products, prices, params">
          <div className="panel overflow-x-auto p-0">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-soft">
                  <th className="label px-4 py-3 font-normal">product</th>
                  <th className="label px-4 py-3 font-normal">params</th>
                  <th className="label px-4 py-3 text-right font-normal">xlm</th>
                  <th className="label px-4 py-3 text-right font-normal">{usd.toLowerCase()}</th>
                  <th className="label px-4 py-3 font-normal">returns</th>
                </tr>
              </thead>
              <tbody>
                {PRODUCTS.map((p) => (
                  <tr key={p.id} className="receipt-row border-b border-rule last:border-0">
                    <td className="px-4 py-3 font-medium text-fg">{p.id}</td>
                    <td className="px-4 py-3 text-muted-soft">
                      {p.params.length === 0
                        ? "—"
                        : p.params.map((s) => (
                            <span key={s.name} className="mr-2">
                              <code className="text-muted">{s.name}</code>
                              {s.required ? <span className="text-violet">*</span> : null}
                            </span>
                          ))}
                    </td>
                    <td className="px-4 py-3 text-right text-violet tabular-nums">
                      {xlmPrice(p)}
                    </td>
                    <td className="px-4 py-3 text-right text-teal tabular-nums">
                      {usdcPrice(p)}
                    </td>
                    <td className="px-4 py-3 text-muted-soft">
                      <code>{p.returns}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-soft">
            * required param. Asset specs accept <code className="text-muted">native</code> or{" "}
            <code className="text-muted">CODE:ISSUER</code> (validated before x402 settlement).
            Full param descriptions are in each product&apos;s 402 body — an unpaid{" "}
            <code className="text-muted">curl</code> is self-documenting.
          </p>
        </Section>

        <Section label="wire" title="what the 402 looks like">
          <Code>{curl402()}</Code>
          <p className="mt-4 text-xs text-muted">
            Retry with an <code className="text-muted">x-payment</code> header carrying an exact
            scheme payload — the client builds it from the requirements above (auth-entry
            signature over the ledger, submitted by the facilitator). A successful paid response
            carries <code className="text-muted">payment-response</code> with the settlement tx
            hash; the same hash appears in the receipt log within seconds.
          </p>
        </Section>

        <Section label="chain-of-record" title="receipts, gaps, backfill">
          <div className="grid gap-4 sm:grid-cols-3">
            <Panel>
              <p className="label">seq</p>
              <p className="mt-2 text-xs text-muted">
                Gapless 1-based sequence enforced on-chain — <code className="text-violet">n+1</code>{" "}
                is written by the same append that increments the counter.
              </p>
            </Panel>
            <Panel>
              <p className="label">guarantee</p>
              <p className="mt-2 text-xs text-muted">
                Receipts are only written after the facilitator confirms settlement. No settlement,
                no receipt — the log cannot contain a payment that did not land.
              </p>
            </Panel>
            <Panel>
              <p className="label">backfill</p>
              <p className="mt-2 text-xs text-muted">
                If the append call itself fails (RPC hiccup), the hook logs one structured JSON
                line; replay it with <code className="text-muted">pnpm stellar:backfill</code> and
                the seq gap closes. The gap stays visible until you do — that&apos;s the audit
                trail.
              </p>
            </Panel>
          </div>
        </Section>

        <Section label="operators" title="run the whole loop">
          <Code>{OPERATOR_SNIPPET}</Code>
          <p className="mt-4 text-xs text-muted-soft">
            Everything above runs against Stellar testnet. Mainnet needs the same env block with{" "}
            <code className="text-muted">STELLAR_NETWORK=mainnet</code> and mainnet RPC/Horizon
            URLs — the code paths are network-keyed, not hardcoded.
          </p>
        </Section>
      </main>

      <Footer />
    </>
  );
}
