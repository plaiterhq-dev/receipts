// Gather everything the bot says about a token, with the Coingecko endpoint behind each figure.
import { cg, NotFoundError } from "./coingecko.js";

// Launchpad bonding-curve DEXes. Their "reserve" is the curve's own pot, not tradable liquidity:
// a dead Pump.fun token still shows ~$1.5k reserve. So survival is judged by trading, not reserve.
export const LAUNCHPAD_CURVES = new Set([
  "pump-fun", "meteora-dbc", "raydium-launchlab", "boop-fun", "moonshot", "moonit", "heaven", "bags-fm", "letsbonk-fun",
]);

const N = (x: unknown) => (x == null || x === "" ? null : Number(x));

export interface PoolFact {
  address: string; dex: string; name: string; createdAt: string;
  reserveUsd: number | null; volume24h: number | null; buys24h: number; sells24h: number; isCurve: boolean;
}

export interface TokenFacts {
  address: string; name: string; symbol: string; checkedAt: string;
  priceUsd: number | null; fdvUsd: number | null; marketCapUsd: number | null;
  volume24hUsd: number | null; realLiquidityUsd: number; curveReserveUsd: number;
  oldestPoolCreatedAt: string | null; oldestPoolAgeHours: number | null; launchpad: string | null; graduated: boolean;
  trades24h: number; buys24h: number; sells24h: number; lastTradeAt: string | null;
  mintAuthority: string | null; freezeAuthority: string | null; honeypot: string | null;
  gtScore: number | null; holderCount: number | null; top10Pct: number | null;
  developer: string | null; developerHoldingPct: number | null;
  pools: PoolFact[];
  sources: Record<string, string>;
}

export async function getTokenFacts(address: string): Promise<TokenFacts | null> {
  const base = `/onchain/networks/solana/tokens/${address}`;
  const src = {
    market: `${base}?include=top_pools`,
    info: `${base}/info`,
    trades: `${base}/trades`,
  };

  let market: any, info: any;
  try {
    [market, info] = await Promise.all([cg(src.market), cg(src.info, 10 * 60_000)]);
  } catch (e) {
    if (e instanceof NotFoundError) return null; // not a token Coingecko knows
    throw e;
  }
  const trades: any = await cg(src.trades).catch(() => null);

  const a = market.data.attributes;
  const i = info.data.attributes;

  const pools: PoolFact[] = (market.included ?? [])
    .filter((p: any) => p.type === "pool")
    .map((p: any) => {
      const dex = p.relationships?.dex?.data?.id ?? "unknown";
      const tx = p.attributes.transactions?.h24 ?? {};
      return {
        address: p.attributes.address, dex, name: p.attributes.name, createdAt: p.attributes.pool_created_at,
        reserveUsd: N(p.attributes.reserve_in_usd), volume24h: N(p.attributes.volume_usd?.h24),
        buys24h: tx.buys ?? 0, sells24h: tx.sells ?? 0, isCurve: LAUNCHPAD_CURVES.has(dex),
      };
    });

  const created = pools.map((p) => p.createdAt).filter(Boolean).sort();
  const oldestPoolCreatedAt = created[0] ?? null;
  const curve = pools.find((p) => p.isCurve);
  const sum = (f: (p: PoolFact) => number) => pools.reduce((s, p) => s + f(p), 0);

  const tradeList: any[] = trades?.data ?? [];
  const lastTradeAt = tradeList.map((t) => t.attributes.block_timestamp).sort().at(-1) ?? null;

  const dist = i.holders?.distribution_percentage;
  return {
    address, name: a.name, symbol: String(a.symbol ?? "").replace(/^\$+/, ""), // some tokens ship "$WIF" as the symbol
    checkedAt: new Date().toISOString(),
    priceUsd: N(a.price_usd), fdvUsd: N(a.fdv_usd), marketCapUsd: N(a.market_cap_usd),
    volume24hUsd: N(a.volume_usd?.h24),
    realLiquidityUsd: sum((p) => (p.isCurve ? 0 : p.reserveUsd ?? 0)),
    curveReserveUsd: sum((p) => (p.isCurve ? p.reserveUsd ?? 0 : 0)),
    oldestPoolCreatedAt, oldestPoolAgeHours: oldestPoolCreatedAt ? (Date.now() - Date.parse(oldestPoolCreatedAt)) / 3.6e6 : null,
    launchpad: curve?.dex ?? null, graduated: !!curve && pools.some((p) => !p.isCurve),
    trades24h: sum((p) => p.buys24h + p.sells24h), buys24h: sum((p) => p.buys24h), sells24h: sum((p) => p.sells24h),
    lastTradeAt,
    mintAuthority: i.mint_authority ?? null, freezeAuthority: i.freeze_authority ?? null, honeypot: i.is_honeypot ?? null,
    gtScore: N(i.gt_score), holderCount: i.holders?.count ?? null, top10Pct: dist ? N(dist.top_10) : null,
    developer: i.developer_address ?? null, developerHoldingPct: N(i.developer_holding_percentage),
    pools,
    sources: src,
  };
}
