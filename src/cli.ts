// Dev helper: npm run check -- <token address or a whole chat message>
import { findTokenAddresses } from "./detect.js";
import { getTokenFacts } from "./facts.js";

const input = process.argv.slice(2).join(" ");
const addresses = findTokenAddresses(input);
if (!addresses.length) {
  console.log("No Solana token address found in:", input);
  process.exit(1);
}
for (const addr of addresses) {
  const f = await getTokenFacts(addr);
  if (!f) { console.log(addr, "→ not a token Coingecko knows"); continue; }
  const { pools, sources, ...rest } = f;
  console.log(JSON.stringify(rest, null, 2));
  console.table(pools.map((p) => ({ dex: p.dex, curve: p.isCurve, reserve: p.reserveUsd, vol24h: p.volume24h, created: p.createdAt })));
}
