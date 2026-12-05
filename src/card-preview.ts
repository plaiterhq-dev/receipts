// Render receipt cards to docs/cards/ without Telegram or Claude:
// npm run card -- <token address> [<token address> ...]
import { mkdirSync, writeFileSync } from "node:fs";
import { renderCard } from "./card.js";
import { getTokenFacts } from "./facts.js";
import { assess } from "./format.js";

mkdirSync("docs/cards", { recursive: true });
for (const addr of process.argv.slice(2)) {
  const f = await getTokenFacts(addr);
  if (!f) { console.log(addr, "→ not a token Coingecko knows"); continue; }
  const a = assess(f);
  const verdict = { dead: "No pools, no price and no trades, so there is no market to enter.",
    high: "Red flags in the checks below.", caution: "Real market, but worth a closer look.", lower: "Healthy on every check." }[a.level];
  const png = await renderCard({ facts: f, assessment: a, verdict, receiptSig: "5f9WGgvXtQsyH3j8BfXmyVsnv8nsyqZFw7KsQH8Aur14DnJpP1D6iWQaPg7WX6FU7krcsNgNBNwWT6LP6rySBDVa", cluster: "devnet" });
  const out = `docs/cards/${f.symbol.toLowerCase()}.png`;
  writeFileSync(out, png);
  console.log(`${out}  ${a.level}  ${(png.length / 1024).toFixed(0)} KB`);
}
