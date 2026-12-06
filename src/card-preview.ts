// Render receipt cards to docs/cards/ without Telegram or Claude:
// npm run card -- <token address> [<token address> ...]   (a light and a dark card per token)
import { mkdirSync, writeFileSync } from "node:fs";
import { renderCard } from "./card.js";
import { getTokenFacts } from "./facts.js";
import { assess } from "./format.js";

mkdirSync("docs/cards", { recursive: true });
for (const addr of process.argv.slice(2)) {
  const f = await getTokenFacts(addr);
  if (!f) { console.log(addr, "→ not a token Coingecko knows"); continue; }
  const a = assess(f);
  for (const theme of ["light", "dark"] as const) {
  const png = await renderCard({ facts: f, assessment: a, theme, receiptSig: "5f9WGgvXtQsyH3j8BfXmyVsnv8nsyqZFw7KsQH8Aur14DnJpP1D6iWQaPg7WX6FU7krcsNgNBNwWT6LP6rySBDVa", cluster: "devnet" });
  const out = `docs/cards/${f.symbol.toLowerCase()}-${theme}.png`;
  writeFileSync(out, png);
  console.log(`${out}  ${a.level}  ${(png.length / 1024).toFixed(0)} KB`);
  }
}
