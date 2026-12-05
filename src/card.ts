// The receipt as an image: a paper slip with the risk level, the checks, and the onchain proof.
// Rendered with satori (layout to SVG) and resvg (SVG to PNG). Sized 1080x1350 (4:5) with large
// type, because Telegram shows it about a third of that width on a phone.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import type { TokenFacts } from "./facts.js";
import { type Assessment, type Level, type Mark, price, usd } from "./format.js";

const require = createRequire(import.meta.url);
const font = (w: number) => readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${w}-normal.woff`));
const FONTS = [
  { name: "Inter", data: font(400), weight: 400 as const, style: "normal" as const },
  { name: "Inter", data: font(600), weight: 600 as const, style: "normal" as const },
  { name: "Inter", data: font(700), weight: 700 as const, style: "normal" as const },
];

const W = 1080, H = 1350, PAD = 72;
const INK = "#16181D", MUTED = "#6B6F76", RULE = "#E4E1D8", PAPER = "#FBFAF6";
const LEVEL_COLOR: Record<Level, { fg: string; bg: string; label: string }> = {
  lower: { fg: "#1E8E5A", bg: "#E3F4EA", label: "Lower risk" },
  caution: { fg: "#A86B00", bg: "#FBEFD2", label: "Caution" },
  high: { fg: "#C8372F", bg: "#FBE3E1", label: "High risk" },
  dead: { fg: "#3B3F46", bg: "#E7E7E4", label: "No market" },
};
const MARK_COLOR: Record<Mark, string> = { ok: "#1E8E5A", warn: "#D89400", bad: "#C8372F", unknown: "#9A9DA3" };

// Tiny element helper: satori takes React-shaped objects.
type El = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (El | string | null | false)[]): El =>
  ({ type, props: { style: { display: "flex", ...style }, children: children.filter((c) => c !== null && c !== false) } });
const svg = (size: number, d: string, stroke: string): El => ({
  type: "svg",
  props: { width: size, height: size, viewBox: "0 0 24 24", children: [{ type: "path", props: { d, fill: "none", stroke, strokeWidth: 3.2, strokeLinecap: "round", strokeLinejoin: "round" } }] },
});

function markIcon(m: Mark): El {
  const c = MARK_COLOR[m];
  const inner =
    m === "ok" ? svg(30, "M5 12.5l4.5 4.5L19 7.5", "#fff")
    : m === "bad" ? svg(30, "M7 7l10 10M17 7L7 17", "#fff")
    : h("div", { color: "#fff", fontSize: 32, fontWeight: 700, lineHeight: 1 }, m === "warn" ? "!" : "?");
  return h("div", { width: 52, height: 52, borderRadius: 26, background: c, alignItems: "center", justifyContent: "center", flexShrink: 0 }, inner);
}

const short = (sig: string) => `${sig.slice(0, 6)}…${sig.slice(-6)}`;
const when = (iso: string) => {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${date}, ${d.toISOString().slice(11, 16)} UTC`;
};

export interface CardInput { facts: TokenFacts; assessment: Assessment; verdict: string; receiptSig: string | null; cluster: string }

export async function renderCard(c: CardInput): Promise<Buffer> {
  const { facts: f, assessment: a } = c;
  const lv = LEVEL_COLOR[a.level];

  const header = h("div", { justifyContent: "space-between", alignItems: "center" },
    h("div", { alignItems: "center", gap: 14 },
      h("div", { width: 44, height: 44, borderRadius: 12, background: INK, color: PAPER, fontSize: 26, fontWeight: 700, alignItems: "center", justifyContent: "center" }, "R"),
      h("div", { fontSize: 34, fontWeight: 700, color: INK }, "Receipts")),
    h("div", { fontSize: 28, color: MUTED }, "Solana token check"));

  const level = h("div", { alignSelf: "flex-start", alignItems: "center", gap: 16, background: lv.bg, borderRadius: 999, padding: "14px 28px 14px 22px", marginTop: 56 },
    h("div", { width: 26, height: 26, borderRadius: 13, background: lv.fg }),
    h("div", { fontSize: 38, fontWeight: 700, color: lv.fg }, lv.label));

  const name = h("div", { flexDirection: "column", marginTop: 32 },
    h("div", { fontSize: 92, fontWeight: 700, color: INK, letterSpacing: -2, lineHeight: 1.05 }, `$${f.symbol}`),
    h("div", { fontSize: 36, color: MUTED, marginTop: 6 }, f.name));

  const verdict = h("div", { fontSize: 42, fontWeight: 600, color: INK, lineHeight: 1.3, marginTop: 28 }, c.verdict);

  const stat = (label: string, value: string) => h("div", { flexDirection: "column", width: (W - PAD * 2 - 32) / 2 },
    h("div", { fontSize: 28, color: MUTED }, label),
    value === "unknown"
      ? h("div", { fontSize: 44, fontWeight: 400, color: "#A3A6AB", marginTop: 8 }, "No data")
      : h("div", { fontSize: 48, fontWeight: 700, color: INK, marginTop: 6 }, value));
  const stats = h("div", { gap: 32, marginTop: 40, paddingTop: 32, borderTop: `2px solid ${RULE}` },
    stat("Price", price(f.priceUsd)), stat("Value", usd(f.fdvUsd)));

  const checks = h("div", { flexDirection: "column", gap: 22, marginTop: 40, paddingTop: 36, borderTop: `2px solid ${RULE}` },
    ...a.checks.slice(0, 6).map((ch) => h("div", { alignItems: "center", gap: 22 },
      markIcon(ch.mark), h("div", { fontSize: 36, color: INK, lineHeight: 1.25, flex: 1 }, ch.text))));

  const footer = h("div", { flexDirection: "column", gap: 10, marginTop: 32, paddingTop: 32, borderTop: `3px dashed ${RULE}` },
    h("div", { justifyContent: "space-between", fontSize: 26, color: MUTED },
      h("div", {}, `Checked ${when(f.checkedAt)}`),
      h("div", {}, "Data by Coingecko API")),
    h("div", { fontSize: 26, color: c.receiptSig ? INK : MUTED, fontWeight: c.receiptSig ? 600 : 400 },
      c.receiptSig ? `Onchain receipt ${short(c.receiptSig)} on Solana ${c.cluster}` : "Onchain receipt not written"));

  const band = h("div", { width: W, height: 20, backgroundColor: lv.fg, flexShrink: 0 });
  const body = h("div", { flexDirection: "column", flexGrow: 1, padding: `${PAD - 16}px ${PAD}px ${PAD - 8}px` },
    header, level, name, verdict, stats, checks, h("div", { flexGrow: 1 }), footer);
  const tree = h("div", { flexDirection: "column", width: W, height: H, backgroundColor: PAPER, fontFamily: "Inter" }, band, body);
  const svgText = await satori(tree as never, { width: W, height: H, fonts: FONTS });
  return new Resvg(svgText, { fitTo: { mode: "width", value: W } }).render().asPng();
}
