// Thin Coingecko Pro API client: auth header, retry on rate limits, short in-memory cache.
const BASE = "https://pro-api.coingecko.com/api/v3";

export class NotFoundError extends Error {}

const cache = new Map<string, { at: number; body: unknown }>();

export async function cg<T = any>(path: string, ttlMs = 30_000): Promise<T> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is not set (see .env.example)");

  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.body as T;

  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(BASE + path, { headers: { "x-cg-pro-api-key": key, accept: "application/json" } });
    if (res.status === 404) throw new NotFoundError(path);
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      continue;
    }
    if (!res.ok) throw new Error(`Coingecko ${res.status} on ${path}`);
    const body = await res.json();
    cache.set(path, { at: Date.now(), body });
    return body as T;
  }
  throw new Error(`Coingecko kept failing on ${path}`);
}

// Public page a reader can open to check any number we quote.
export const geckoTerminalUrl = (address: string) => `https://www.geckoterminal.com/solana/tokens/${address}`;
