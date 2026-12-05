// Find Solana token addresses in a chat message.
// Base58 (no 0, O, I, l), 32–44 chars, not part of a longer word or URL path segment we can't trust.
const BASE58 = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g;

// Well-known addresses that are never "shills": wrapped SOL, stablecoins, system programs.
const IGNORE = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
]);

export function findTokenAddresses(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(BASE58)) {
    const a = m[0];
    if (!IGNORE.has(a) && /\d/.test(a) && /[a-z]/.test(a) && /[A-Z]/.test(a)) found.add(a);
  }
  return [...found];
}
