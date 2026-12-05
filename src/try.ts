// Try the agent without Telegram: npm run try -- "<a chat message with a token address>"
// Add --followup to also render a follow-up as if the message was posted earlier.
import { replyToShill, writeFollowUp } from "./agent.js";
import { geckoTerminalUrl } from "./coingecko.js";
import { findTokenAddresses } from "./detect.js";
import { getTokenFacts, type TokenFacts } from "./facts.js";
import { assess, renderFollowUp, renderReply } from "./format.js";

const args = process.argv.slice(2);
const followup = args.includes("--followup");
const text = args.filter((a) => a !== "--followup").join(" ");

// Show Telegram HTML as plain text in the terminal.
const plain = (html: string) => html.replace(/<a href="([^"]+)">([^<]+)<\/a>/g, "$2 [$1]").replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const facts = (await Promise.all(findTokenAddresses(text).map(getTokenFacts))).filter((f): f is TokenFacts => !!f);
if (!facts.length) { console.log("No known token in that message."); process.exit(1); }

console.time("reply");
const words = await replyToShill(text, "@tunde", facts);
console.timeEnd("reply");
if (!words) { console.log("(stays quiet)"); process.exit(0); }
for (const f of facts) console.log("\n--- reply ---\n" + plain(renderReply(f, assess(f), words, geckoTerminalUrl(f.address), null)));

if (followup) {
  const f = facts[0];
  const call = {
    id: 0, chat_id: 0, message_id: 0, caller_id: null, caller_name: "@tunde", token: f.address, symbol: f.symbol,
    called_at: f.checkedAt, price_usd: f.priceUsd, fdv_usd: f.fdvUsd, real_liquidity_usd: f.realLiquidityUsd,
    trades_24h: f.trades24h, snapshot: JSON.stringify({ ...f, pools: undefined }), followups_done: "", receipt_sig: null,
  };
  const w = await writeFollowUp(call, "7 days");
  if (w) console.log("\n--- follow-up ---\n" + plain(renderFollowUp({ then: f, now: f, caller: "@tunde", after: "7 days", words: w,
    chartUrl: geckoTerminalUrl(f.address), callReceipt: null, receipt: null })));
}
