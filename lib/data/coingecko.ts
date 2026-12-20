/**
 * CoinGecko market data. Free tier, no key for basic endpoints.
 */

const CG = "https://api.coingecko.com/api/v3";

export type MarketSnapshot = {
  usd: number;
  change24hPct: number | null;
  volumeUsd24h: number | null;
  marketCapUsd: number | null;
};

export async function stellarMarket(): Promise<MarketSnapshot> {
  const res = await fetch(`${CG}/coins/markets?vs_currency=usd&ids=stellar`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`coingecko: HTTP ${res.status}`);
  const [coin] = (await res.json()) as Array<{
    current_price: number;
    price_change_percentage_24h: number | null;
    total_volume: number | null;
    market_cap: number | null;
  }>;
  if (!coin) throw new Error("coingecko: stellar not found");
  return {
    usd: coin.current_price,
    change24hPct: coin.price_change_percentage_24h,
    volumeUsd24h: coin.total_volume,
    marketCapUsd: coin.market_cap,
  };
}
