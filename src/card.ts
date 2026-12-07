// The receipt as an image, drawn to the Figma design in docs/design/. The background, illustration
// and frosted panel are prebuilt per level and theme (npm run card:assets); this lays the live text
// over them with satori (layout to SVG) and resvg (SVG to PNG). 1080x1350, positions in design px.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import type { TokenFacts } from "./facts.js";
import { type Assessment, type Level, type Mark, price, usd } from "./format.js";

const require = createRequire(import.meta.url);
const ROOT = new URL("../", import.meta.url);
const FONTS = [400, 500].map((w) => ({
  name: "Inter Tight", weight: w as 400 | 500, style: "normal" as const,
  data: readFileSync(require.resolve(`@fontsource/inter-tight/files/inter-tight-latin-${w}-normal.woff`)),
}));

export type Theme = "light" | "dark";
export const CARD_THEME: Theme = process.env.CARD_THEME === "light" ? "light" : "dark";

const W = 1080, H = 1350, X = 80, RIGHT = 1000;
const INK: Record<Theme, string> = { light: "#000000", dark: "#FFFFFF" };
const MUTED = "#808080", LOGO_GRAY = "#999999";

// Backgrounds as data URIs, loaded once.
const bases = new Map<string, string>();
const base = (level: Level, theme: Theme) => {
  const key = `${level}-${theme}`;
  if (!bases.has(key)) bases.set(key, `data:image/png;base64,${readFileSync(new URL(`assets/card/${key}.png`, ROOT)).toString("base64")}`);
  return bases.get(key)!;
};
type IconSet = Record<Mark, { viewBox: string; d: string; color: string }> & { logo: { viewBox: string; fill: string; outline: string } };
const ICONS: IconSet = JSON.parse(readFileSync(new URL("assets/card/icons.json", ROOT), "utf8"));

type El = { type: string; props: Record<string, unknown> };
const div = (style: Record<string, unknown>, ...children: (El | string)[]): El =>
  ({ type: "div", props: { style: { display: "flex", ...style }, children } });
const path = (d: string, fill: string): El => ({ type: "path", props: { d, fill } });
const svgEl = (viewBox: string, w: number, h: number, ...children: El[]): El => ({ type: "svg", props: { viewBox, width: w, height: h, children } });

// Inter Tight at line-height 1 puts the cap top about 0.09em below the box top. Positions below are
// the design's cap tops (measured from the export), so each text box is placed by this offset.
// Tracking values are in em, matched to the export's text widths.
const CAP = 0.09;
const text = (s: string, o: { x?: number; right?: number; capTop: number; size: number; color: string; weight?: number; tracking?: number }) =>
  div({
    position: "absolute", top: o.capTop - o.size * CAP, ...(o.right != null ? { right: W - o.right } : { left: o.x }),
    fontSize: o.size, lineHeight: 1, color: o.color, fontWeight: o.weight ?? 400, letterSpacing: (o.tracking ?? 0) * o.size, whiteSpace: "nowrap",
  }, s);

const short = (sig: string) => `${sig.slice(0, 6)}…${sig.slice(-6)}`;
const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)} UTC`;
};

// Rough Inter Tight width per character, to shrink long tickers and names so they stay on one line.
const roughWidth = (s: string, size: number, tracking: number) => s.length * size * (0.6 + tracking);

export interface CardInput { facts: TokenFacts; assessment: Assessment; receiptSig: string | null; cluster: string; theme?: Theme }

export async function renderCard(c: CardInput): Promise<Buffer> {
  const { facts: f, assessment: a } = c;
  const theme = c.theme ?? CARD_THEME, ink = INK[theme];
  const els: El[] = [];

  // Header: logo and check time.
  const logo = ICONS.logo;
  els.push(div({ position: "absolute", left: 80, top: 82 }, svgEl(logo.viewBox, 47.206, 34.332, path(logo.fill, LOGO_GRAY), path(logo.outline, ink))));
  els.push(text("receipts", { x: 135, capTop: 80, size: 40, color: ink, tracking: -0.035 }));
  els.push(text(when(f.checkedAt), { right: RIGHT, capTop: 80.2, size: 16, color: MUTED }));

  // Ticker and name stay left of the illustration: in the design they end near x655, so 575px from
  // the margin. Longer tickers shrink. The name is left out when it only repeats the ticker.
  const ticker = `$${f.symbol}`;
  const sameAsTicker = f.name.trim().toLowerCase() === f.symbol.toLowerCase();
  const name = sameAsTicker ? "" : f.name.length > 14 ? `${f.name.slice(0, 13).trim()}…` : f.name;
  const nameSize = 40, nameTracking = -0.03, tickerTracking = -0.04;
  const room = 575 - (name ? roughWidth(`/ ${name}`, nameSize, nameTracking) + 21 : 0);
  const tickerSize = Math.max(56, Math.min(148, room / roughWidth(ticker, 1, tickerTracking)));
  // The "$" top sits at y215 and its box 0.043em above that; the name's cap top is 15px lower at 148px.
  const DOLLAR = 0.043, NAME_DROP = 15;
  els.push(div({ position: "absolute", left: X, top: 215 - tickerSize * DOLLAR, alignItems: "flex-start", gap: 21 },
    div({ fontSize: tickerSize, lineHeight: 1, color: ink, letterSpacing: tickerTracking * tickerSize, whiteSpace: "nowrap" }, ticker),
    ...(name ? [div({ fontSize: nameSize, lineHeight: 1, color: MUTED, letterSpacing: nameTracking * nameSize, whiteSpace: "nowrap",
      marginTop: NAME_DROP * (tickerSize / 148) + DOLLAR * tickerSize - CAP * nameSize }, `/ ${name}`)] : [])));

  // Value and price. Missing numbers show as "No data" in grey.
  const stat = (label: string, value: string, labelTop: number) => {
    els.push(text(label, { x: X, capTop: labelTop, size: 24, color: MUTED, tracking: -0.02 }));
    els.push(value === "unknown"
      ? text("No data", { x: X, capTop: labelTop + 35, size: 41, color: MUTED, tracking: -0.015 })
      : text(value, { x: X, capTop: labelTop + 35, size: 41, color: ink, tracking: -0.015 }));
  };
  stat("Value", usd(f.fdvUsd), 447.5);
  stat("Price", price(f.priceUsd), 598.5);

  // Checks inside the panel, worst first, one row every 40px.
  a.checks.slice(0, 9).forEach((ch, i) => {
    const icon = ICONS[ch.mark];
    els.push(div({ position: "absolute", left: 82, top: 838 + i * 40 }, svgEl(icon.viewBox, 20, 20, path(icon.d, icon.color))));
    els.push(text(ch.text, { x: 120.6, capTop: 838 + i * 40, size: 24, color: ink, tracking: -0.015 }));
  });

  // Footer: the onchain receipt and the attribution.
  els.push(text(c.receiptSig ? `${short(c.receiptSig)} on Solana ${c.cluster}` : "Onchain receipt not written",
    { x: X, capTop: 1258.2, size: 16, color: MUTED }));
  els.push(text("Data by Coingecko API", { right: RIGHT, capTop: 1258.2, size: 16, color: MUTED }));

  const tree = div({ position: "relative", width: W, height: H, fontFamily: "Inter Tight" },
    { type: "img", props: { src: base(a.level, theme), width: W, height: H, style: { position: "absolute", left: 0, top: 0 } } }, ...els);
  const svgText = await satori(tree as never, { width: W, height: H, fonts: FONTS });
  return new Resvg(svgText, { fitTo: { mode: "width", value: W } }).render().asPng();
}
