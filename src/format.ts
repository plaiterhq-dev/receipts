// How a token looks to the group: a risk level from fixed rules, a list of checks, and the Telegram
// messages built from them. Every number here comes from Coingecko facts; the agent only adds words.
import type { TokenFacts } from "./facts.js";

export type Level = "dead" | "high" | "caution" | "lower";
export type Mark = "ok" | "warn" | "bad" | "unknown";

export const LEVEL: Record<Level, { dot: string; label: string }> = {
  lower: { dot: "🟢", label: "Lower risk" },
  caution: { dot: "🟡", label: "Caution" },
  high: { dot: "🔴", label: "High risk" },
  dead: { dot: "⚫", label: "No market" },
};
const MARK: Record<Mark, string> = { ok: "✅", warn: "⚠️", bad: "❌", unknown: "❔" };

export const LEGEND = `${LEVEL.lower.dot} lower risk  ${LEVEL.caution.dot} caution  ${LEVEL.high.dot} high risk  ${LEVEL.dead.dot} no market`;
export const ATTRIBUTION = "Data by Coingecko API";

// ---- Numbers ----

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function usd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "unknown";
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}k`;
  return `$${n.toFixed(a >= 1 || a === 0 ? 0 : 2)}`;
}

export function price(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "unknown";
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  const decimals = Math.min(18, 3 - Math.floor(Math.log10(n))); // 4 significant digits, never 1e-7 style
  return `$${n.toFixed(decimals)}`;
}

export const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
export const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(Math.abs(n) < 10 ? 2 : 0)}%`;

// ---- Risk ----

export interface Check { mark: Mark; text: string }
export interface Assessment { level: Level; checks: Check[] }

/** Fixed rules, so the same facts always give the same level. Documented in the README. */
export function assess(f: TokenFacts): Assessment {
  const checks: Check[] = [];

  // Is anyone actually trading it?
  if (f.trades24h === 0) checks.push({ mark: "bad", text: "No trades in the last 24h" });
  else if (f.trades24h < 50) checks.push({ mark: "warn", text: `Only ${f.trades24h} trades in the last 24h` });
  else checks.push({ mark: "ok", text: `${count(f.trades24h)} trades in 24h, ${usd(f.volume24hUsd)} volume` });

  // Can you get out? Bonding-curve reserve is not exit liquidity.
  if (f.launchpad && !f.graduated) {
    checks.push({ mark: "warn", text: `Still on the ${f.launchpad} bonding curve, no real pool yet` });
  } else if (f.realLiquidityUsd < 10_000) checks.push({ mark: "bad", text: `Real liquidity only ${usd(f.realLiquidityUsd)}` });
  else if (f.realLiquidityUsd < 100_000) checks.push({ mark: "warn", text: `Thin real liquidity: ${usd(f.realLiquidityUsd)}` });
  else checks.push({ mark: "ok", text: `Real liquidity ${usd(f.realLiquidityUsd)}` });

  // Who holds it?
  if (f.top10Pct == null) checks.push({ mark: "unknown", text: "Holder split unknown" });
  else {
    const m: Mark = f.top10Pct > 50 ? "bad" : f.top10Pct > 30 ? "warn" : "ok";
    checks.push({ mark: m, text: `Top 10 wallets hold ${f.top10Pct.toFixed(1)}%` });
  }
  if (f.developerHoldingPct != null && f.developerHoldingPct > 3) {
    checks.push({ mark: f.developerHoldingPct > 10 ? "bad" : "warn", text: `Developer holds ${f.developerHoldingPct.toFixed(1)}%` });
  }

  // Can the contract be used against holders?
  const mint = f.mintAuthority === "yes", freeze = f.freezeAuthority === "yes";
  if (mint || freeze) {
    checks.push({ mark: "bad", text: [mint && "New tokens can still be minted", freeze && "wallets can be frozen"].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()) });
  } else if (f.mintAuthority === "no" && f.freezeAuthority === "no") checks.push({ mark: "ok", text: "Mint and freeze authority are off" });
  else checks.push({ mark: "unknown", text: "Mint and freeze authority unknown" });

  if (f.honeypot === "yes") checks.push({ mark: "bad", text: "Flagged as a honeypot: you may not be able to sell" });
  else if (f.honeypot === "no") checks.push({ mark: "ok", text: "Not flagged as a honeypot" });
  else checks.push({ mark: "unknown", text: "Honeypot check unknown" });

  const bad = checks.filter((c) => c.mark === "bad").length;
  const warn = checks.filter((c) => c.mark === "warn").length;
  const level: Level = f.trades24h === 0 ? "dead" : bad ? "high" : warn ? "caution" : "lower";
  // Worst first, so the eye lands on what matters.
  const order: Mark[] = ["bad", "warn", "unknown", "ok"];
  checks.sort((a, b) => order.indexOf(a.mark) - order.indexOf(b.mark));
  return { level, checks };
}

// ---- Messages (Telegram HTML) ----

const links = (parts: [string, string | null | undefined][]) =>
  parts.filter(([, url]) => url).map(([label, url]) => `<a href="${esc(url!)}">${label}</a>`).join("  ·  ");

const footer = "<i>" + ATTRIBUTION + "  ·  Not financial advice</i>";

export interface Words { verdict: string; notes: string[] }

/** The first reply under a shill. `receipt` is "pending" while the chain write is in flight. */
export function renderReply(f: TokenFacts, a: Assessment, w: Words, chartUrl: string, receipt: string | "pending" | null): string {
  const lv = LEVEL[a.level];
  const lines = [
    `${lv.dot} <b>${lv.label}</b>  ·  <b>$${esc(f.symbol)}</b>  ${esc(f.name)}`,
    `<i>${esc(w.verdict)}</i>`,
    "",
    `Price <b>${price(f.priceUsd)}</b>  ·  Value <b>${usd(f.fdvUsd)}</b>`,
    "",
    ...a.checks.map((c) => `${MARK[c.mark]} ${esc(c.text)}`),
  ];
  if (w.notes.length) lines.push("", ...w.notes.map((n) => `💬 ${esc(n)}`));
  lines.push("", links([["Chart", chartUrl], ["Onchain receipt", receipt === "pending" ? null : receipt]]) + (receipt === "pending" ? "  ·  ⏳ saving receipt…" : ""));
  lines.push(footer);
  return lines.join("\n");
}

/** Caption under the receipt image: the image holds the facts, the caption the words and links. */
export function renderCaption(f: TokenFacts, a: Assessment, w: Words, chartUrl: string, receipt: string | null): string {
  const lv = LEVEL[a.level];
  const lines = [`${lv.dot} <b>${lv.label}</b>  ·  <b>$${esc(f.symbol)}</b>`]; // the verdict is on the image
  if (w.notes.length) lines.push("", ...w.notes.map((n) => `💬 ${esc(n)}`));
  lines.push("", links([["Chart", chartUrl], ["Onchain receipt", receipt]]), footer);
  return lines.join("\n");
}

/** A follow-up some time after the shill, comparing the snapshot then with the facts now. */
export function renderFollowUp(o: {
  then: TokenFacts; now: TokenFacts | null; caller: string; after: string; words: Words;
  chartUrl: string; callReceipt: string | null; receipt: string | null;
}): string {
  const { then, now } = o;
  const was = assess(then).level;
  const is = now ? assess(now) : null;
  const change = then.priceUsd && now?.priceUsd ? (now.priceUsd / then.priceUsd - 1) * 100 : null;
  const arrow = change == null ? "🧾" : change > 0.05 ? "📈" : change < -0.05 ? "📉" : "➡️";
  const level = is
    ? `${LEVEL[is.level].dot} <b>${LEVEL[is.level].label}</b>  ·  ` +
      (is.level === was ? "same as at the post" : `was ${LEVEL[was].dot} ${LEVEL[was].label.toLowerCase()}`)
    : "❔ No current data";

  const lines = [
    `${arrow} <b>Update on $${esc(then.symbol)}</b>  ·  ${esc(o.after)} after ${esc(o.caller)} posted it`,
    level,
    `<i>${esc(o.words.verdict)}</i>`,
    "",
    !then.priceUsd && !now?.priceUsd ? "Price  no price yet"
      : `Price <b>${change == null ? "unknown" : pct(change)}</b>  ·  ${price(then.priceUsd)} → ${price(now?.priceUsd)}`,
    `Real liquidity  ${usd(then.realLiquidityUsd)} → ${usd(now?.realLiquidityUsd)}`,
    `Trades in 24h  ${count(then.trades24h)} → ${now ? count(now.trades24h) : "unknown"}`,
  ];
  if (now && now.top10Pct != null) lines.push(`Top 10 wallets  ${then.top10Pct?.toFixed(1) ?? "?"}% → ${now.top10Pct.toFixed(1)}%`);
  if (o.words.notes.length) lines.push("", ...o.words.notes.map((n) => `💬 ${esc(n)}`));
  lines.push("", links([["Chart", o.chartUrl], ["Original call", o.callReceipt], ["This receipt", o.receipt]]), footer);
  return lines.join("\n");
}
