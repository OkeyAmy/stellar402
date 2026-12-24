import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { NextRequest } from "next/server";
import {
  findProduct,
  parseAssetSpec,
  usdcPrice,
  validateParams,
  xlmPrice,
} from "../lib/catalog";
import { buildOrderBookPath } from "../lib/data/horizon";
import { computeOrderbookDepth, resolveProduct } from "../lib/data/providers";
import { GET } from "../app/api/v1/[product]/route";

const ISSUER_A = Keypair.random().publicKey();
const ISSUER_B = Keypair.random().publicKey();

test("orderbook-depth is registered in catalog with atomic XLM and USDC pricing", () => {
  const product = findProduct("orderbook-depth");
  assert.ok(product, "orderbook-depth should exist in PRODUCTS");
  assert.ok(product.priceXlmBaseUnits > 0);
  assert.ok(product.priceUsdcBaseUnits > 0);
  assert.equal(xlmPrice(product), "0.0016 XLM");
  assert.equal(usdcPrice(product), "$0.004");
  const paramNames = product.params.map((p) => p.name);
  assert.deepEqual(paramNames, ["selling", "buying", "limit"]);
});

test("parseAssetSpec and validateParams support native, alphanum4, and alphanum12", () => {
  assert.deepEqual(parseAssetSpec("native"), { type: "native" });
  assert.deepEqual(parseAssetSpec(`USDC:${ISSUER_A}`), {
    type: "credit_alphanum4",
    code: "USDC",
    issuer: ISSUER_A,
  });
  assert.deepEqual(parseAssetSpec(`STELLARUSD:${ISSUER_B}`), {
    type: "credit_alphanum12",
    code: "STELLARUSD",
    issuer: ISSUER_B,
  });
  assert.equal(parseAssetSpec("USDC:not-a-g-address"), null);
  assert.equal(parseAssetSpec("TOO_LONG_ASSET_CODE:" + ISSUER_A), null);

  const product = findProduct("orderbook-depth")!;
  assert.equal(
    validateParams(
      product,
      new URLSearchParams({ selling: "native", buying: `USDC:${ISSUER_A}`, limit: "10" }),
    ),
    null,
  );
  assert.match(
    validateParams(product, new URLSearchParams({ selling: "native", buying: "native" })) ?? "",
    /different assets/,
  );
  assert.match(
    validateParams(product, new URLSearchParams({ selling: "bad", buying: "native" })) ?? "",
    /Invalid parameter selling/,
  );
  assert.match(
    validateParams(
      product,
      new URLSearchParams({ selling: "native", buying: `USDC:${ISSUER_A}`, limit: "0" }),
    ) ?? "",
    /Invalid parameter limit/,
  );
});

test("buildOrderBookPath formats Horizon /order_book query parameters", () => {
  const selling = parseAssetSpec("native")!;
  const buying = parseAssetSpec(`USDC:${ISSUER_A}`)!;
  const path = buildOrderBookPath(selling, buying, 5);
  assert.equal(
    path,
    `/order_book?selling_asset_type=native&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=${ISSUER_A}&limit=5`,
  );
});

test("computeOrderbookDepth computes top-N levels, midPrice, and spreadBps", () => {
  const metrics = computeOrderbookDepth(
    {
      bids: [
        { price: "0.0990000", amount: "1200.5", price_r: { n: 99, d: 1000 } },
        { price: "0.0980000", amount: "500.0", price_r: { n: 98, d: 1000 } },
        { price: "0.0970000", amount: "300.0", price_r: { n: 97, d: 1000 } },
      ],
      asks: [
        { price: "0.1010000", amount: "900.25", price_r: { n: 101, d: 1000 } },
        { price: "0.1020000", amount: "450.0", price_r: { n: 102, d: 1000 } },
      ],
    },
    2,
  );
  assert.equal(metrics.bids.length, 2);
  assert.equal(metrics.asks.length, 2);
  assert.equal(metrics.bestBid, 0.099);
  assert.equal(metrics.bestAsk, 0.101);
  assert.equal(metrics.midPrice, 0.1);
  assert.equal(metrics.spread, 0.002);
  assert.equal(metrics.spreadBps, 200);

  const emptySide = computeOrderbookDepth({ bids: [], asks: [] }, 5);
  assert.equal(emptySide.midPrice, null);
  assert.equal(emptySide.spreadBps, null);
});

test("resolveProduct fetches Horizon order_book and anchors to latest ledger", async () => {
  const originalFetch = globalThis.fetch;
  const seenUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.includes("/order_book")) {
      return new Response(
        JSON.stringify({
          bids: [{ price: "0.1200000", amount: "2500", price_r: { n: 12, d: 100 } }],
          asks: [{ price: "0.1212000", amount: "1800", price_r: { n: 1212, d: 10000 } }],
          base: { asset_type: "native" },
          counter: { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER_A },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        _embedded: {
          records: [
            {
              sequence: 812345,
              close_time: "2026-12-24T22:00:00Z",
              tx_count: 15,
              successful_tx_count: 15,
              fee_pool: "100.0",
              base_fee: 100,
            },
          ],
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  try {
    const res = await resolveProduct(
      "orderbook-depth",
      new URLSearchParams({ selling: "native", buying: `USDC:${ISSUER_A}`, limit: "5" }),
    );
    assert.equal(res.data.selling, "native");
    assert.equal(res.data.buying, `USDC:${ISSUER_A}`);
    assert.equal(res.data.bestBid, 0.12);
    assert.equal(res.data.bestAsk, 0.1212);
    assert.equal(res.data.midPrice, 0.1206);
    assert.equal(res.data.spreadBps, 99.5);
    assert.equal((res.meta.chain as { ledger: number }).ledger, 812345);
    assert.ok(seenUrls.some((u) => u.includes("/order_book?")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GET /api/v1/orderbook-depth returns 400 before x402 settlement for invalid asset specs", async () => {
  const badPaidReq = new NextRequest(
    "http://localhost:3000/api/v1/orderbook-depth?selling=bad-spec&buying=native",
    { headers: { "x-payment": "forged-payment-should-never-settle" } },
  );
  const res = await GET(badPaidReq);
  assert.equal(res.status, 400);
  const body = (await res.json()) as { error: string; message: string };
  assert.equal(body.error, "invalid_request");
  assert.match(body.message, /Invalid parameter selling/);

  const missingParamPaidReq = new NextRequest("http://localhost:3000/api/v1/orderbook-depth", {
    headers: { "payment-signature": "forged-payment-should-never-settle" },
  });
  const missingRes = await GET(missingParamPaidReq);
  assert.equal(missingRes.status, 400);
});
