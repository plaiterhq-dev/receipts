// Rebuild the bot's track record from Solana alone, no database needed.
// npm run ledger                 → this bot's wallet
// npm run ledger -- <address>    → any Receipts bot's wallet, to check it independently
import { explorerTx, readReceipts } from "./onchain.js";

const receipts = await readReceipts(process.argv[2]);
const calls = receipts.filter((r) => r.k === "call");
const follows = receipts.filter((r) => r.k === "follow");
console.log(`${calls.length} calls and ${follows.length} follow-ups on chain.\n`);

for (const c of calls) {
  const later = follows.filter((f) => f.ref === c.sig);
  const date = c.blockTime ? new Date(c.blockTime * 1000).toISOString().slice(0, 16).replace("T", " ") : c.at;
  console.log(`$${c.sym}  ${date}  group ${c.g}  said: "${c.v}"`);
  for (const f of later) console.log(`   after ${f.after}: ${f.chg == null ? "n/a" : `${f.chg >= 0 ? "+" : ""}${f.chg.toFixed(1)}%`}, ${f.tr24} trades in 24h`);
  console.log(`   ${explorerTx(c.sig)}`);
}
