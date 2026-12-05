// Telegram wiring: watch group messages, reply to shills, post follow-ups on a schedule.
import { Bot, InputFile } from "grammy";
import { replyToShill, writeFollowUp } from "./agent.js";
import { renderCard } from "./card.js";
import { geckoTerminalUrl } from "./coingecko.js";
import { findTokenAddresses } from "./detect.js";
import { assess, ATTRIBUTION, esc, LEGEND, LEVEL, pct, renderCaption, renderFollowUp, renderReply } from "./format.js";
import { getTokenFacts, type TokenFacts } from "./facts.js";
import { botWallet, CLUSTER, explorerAccount, explorerTx, groupTag, tryWriteReceipt } from "./onchain.js";
import { chatCalls, dueFollowUps, markFollowUp, recentCallOf, saveCall, setReceipt } from "./store.js";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set (see .env.example)");
const bot = new Bot(token);

const HTML = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };

// Follow-up schedule, e.g. "24h,7d" (default) or "2m,5m" for a live demo.
const parseDur = (s: string) => {
  const m = s.trim().match(/^(\d+)([mhd])$/);
  if (!m) throw new Error(`Bad FOLLOWUP_AFTER entry: ${s}`);
  return { label: s.trim(), ms: Number(m[1]) * { m: 6e4, h: 3.6e6, d: 864e5 }[m[2] as "m" | "h" | "d"] };
};
const SCHEDULE = (process.env.FOLLOWUP_AFTER ?? "24h,7d").split(",").map(parseDur);
const human = (label: string) => label.replace(/m$/, " minutes").replace(/h$/, " hours").replace(/d$/, " days").replace(/^1 (\w+)s$/, "1 $1");

bot.command("start", (ctx) =>
  ctx.reply(
    "<b>Receipts</b> checks every Solana token posted in this group and follows up later with how it went.\n\n" +
    `Each check gets a risk level:\n${LEGEND}\n\n` +
    "✅ fine  ⚠️ worth a look  ❌ red flag  ❔ unknown\n\n" +
    "/check &lt;address&gt; checks a token now\n/receipts shows this group's calls and how they did\n\n" +
    `<i>${ATTRIBUTION}  ·  Not financial advice</i>`, HTML));

bot.command("check", async (ctx) => {
  const addresses = findTokenAddresses(ctx.match ?? "");
  if (!addresses.length) return ctx.reply("Send /check followed by a Solana token address.");
  await handleShill(ctx.chat.id, ctx.msg.message_id, ctx.from?.id, displayName(ctx.from), ctx.match ?? "", addresses, true);
});

bot.command("receipts", async (ctx) => {
  const calls = chatCalls(ctx.chat.id, 30);
  if (!calls.length) return ctx.reply("No tokens posted here in the last 30 days.");
  const lines = await Promise.all(calls.map(async (c) => {
    const now = await getTokenFacts(c.token).catch(() => null);
    const change = c.price_usd && now?.priceUsd ? ((now.priceUsd / c.price_usd - 1) * 100) : null;
    const dot = now ? LEVEL[assess(now).level].dot : "❔";
    const when = new Date(c.called_at).toISOString().slice(5, 10);
    return `${dot} <b>$${esc(c.symbol ?? "?")}</b>  ${change == null ? "n/a" : pct(change)}  ·  ${esc(c.caller_name ?? "someone")}, ${when}`;
  }));
  const { signer } = await botWallet();
  await ctx.reply(`🧾 <b>Calls in this group</b>, last 30 days\n<i>Price change since posted, risk level now</i>\n\n${lines.join("\n")}\n\n` +
    `Every call and follow-up is recorded on Solana, so this list can't be edited later. <a href="${explorerAccount(signer.address)}">See the record</a>\n` +
    `<i>${ATTRIBUTION}  ·  Not financial advice</i>`, HTML);
});

bot.on("message:text", async (ctx) => {
  if (ctx.msg.text.startsWith("/")) return;
  const addresses = findTokenAddresses(ctx.msg.text);
  if (!addresses.length) return;
  await handleShill(ctx.chat.id, ctx.msg.message_id, ctx.from?.id, displayName(ctx.from), ctx.msg.text, addresses, ctx.chat.type === "private");
});

function displayName(u?: { username?: string; first_name?: string }) {
  return u?.username ? `@${u.username}` : u?.first_name ?? "someone";
}

async function handleShill(chatId: number, messageId: number, callerId: number | undefined, callerName: string, text: string, addresses: string[], explicit: boolean) {
  // Quietly skip tokens already checked here in the last 6 hours, unless someone asked with /check.
  const fresh = explicit ? addresses : addresses.filter((a) => !recentCallOf(chatId, a, 6));
  const facts = (await Promise.all(fresh.slice(0, 3).map((a) => getTokenFacts(a).catch(() => null))))
    .filter((f): f is TokenFacts => !!f);
  if (!facts.length) return;

  await bot.api.sendChatAction(chatId, "typing").catch(() => {});
  const words = await replyToShill(text, callerName, facts).catch((e) => { console.error("agent error", e); return null; });
  if (!words) return;

  const g = await groupTag(chatId);
  // One receipt card per token. The chain write comes first so the image can carry its signature;
  // it takes a second or two, and a failed write never stops the reply.
  const replyTo = { reply_parameters: { message_id: messageId, allow_sending_without_reply: true } };
  for (const f of facts) {
    const a = assess(f);
    const id = saveCall({ chatId, messageId, callerId, callerName, facts: f });
    await bot.api.sendChatAction(chatId, "upload_photo").catch(() => {});
    const sig = await tryWriteReceipt({ k: "call", g, tok: f.address, sym: f.symbol, at: f.checkedAt, px: f.priceUsd, fdv: f.fdvUsd,
      liq: Math.round(f.realLiquidityUsd), tr24: f.trades24h, v: words.verdict.slice(0, 80), lvl: a.level });
    if (sig) setReceipt(id, sig);
    const receiptUrl = sig ? explorerTx(sig) : null;

    const png = await renderCard({ facts: f, assessment: a, verdict: words.verdict, receiptSig: sig, cluster: CLUSTER })
      .catch((e) => { console.error("card render failed:", (e as Error).message); return null; });
    const sentPhoto = png && await bot.api.sendPhoto(chatId, new InputFile(png, `receipt-${f.symbol}.png`),
      { caption: renderCaption(f, a, words, geckoTerminalUrl(f.address), receiptUrl), parse_mode: "HTML", ...replyTo })
      .catch((e) => { console.error("photo send failed:", (e as Error).message); return null; });
    if (!sentPhoto) {
      await bot.api.sendMessage(chatId, renderReply(f, a, words, geckoTerminalUrl(f.address), receiptUrl), { ...HTML, ...replyTo });
    }
  }
}

async function runFollowUps() {
  for (const { label, ms } of SCHEDULE) {
    for (const call of dueFollowUps(label, ms)) {
      markFollowUp(call.id, label); // mark first so a crash can't make it post twice
      const words = await writeFollowUp(call, human(label)).catch((e) => { console.error("follow-up error", e); return null; });
      if (!words) continue;
      const then: TokenFacts = { ...JSON.parse(call.snapshot), pools: [] };
      const now = await getTokenFacts(call.token).catch(() => null);
      const chg = call.price_usd && now?.priceUsd ? Math.round((now.priceUsd / call.price_usd - 1) * 1000) / 10 : null;
      const sig = await tryWriteReceipt({ k: "follow", g: await groupTag(call.chat_id), tok: call.token, sym: call.symbol ?? "", at: new Date().toISOString(),
        ref: call.receipt_sig, after: label, px: now?.priceUsd ?? null, chg, tr24: now?.trades24h ?? 0, lvl: now ? assess(now).level : undefined });
      const text = renderFollowUp({ then, now, caller: call.caller_name ?? "someone", after: human(label), words,
        chartUrl: geckoTerminalUrl(call.token), callReceipt: call.receipt_sig ? explorerTx(call.receipt_sig) : null, receipt: sig ? explorerTx(sig) : null });
      await bot.api.sendMessage(call.chat_id, text, { ...HTML, reply_parameters: { message_id: call.message_id, allow_sending_without_reply: true } })
        .catch((e) => console.error("send error", e));
    }
  }
}

const tick = Math.min(60_000, ...SCHEDULE.map((s) => Math.max(15_000, s.ms / 4)));
setInterval(() => runFollowUps().catch(console.error), tick);
bot.catch((e) => console.error("bot error", e.error));
console.log(`Receipts is running. Follow-ups after: ${SCHEDULE.map((s) => s.label).join(", ")}`);
bot.start({ allowed_updates: ["message"] });
