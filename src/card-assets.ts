// Builds the card backgrounds from the Figma exports in docs/design/<level>-<theme>.svg:
// npm run card:assets
// Each export is the full design with its text outlined. This keeps the background, gradient,
// illustration and frosted panel, drops the text, and writes assets/card/<level>-<theme>.png.
// It also saves the check icons and logo as SVG paths in assets/card/icons.json.
// resvg can't do CSS backdrop-filter, so the panel's blur is rebuilt as a blurred, clipped copy
// of what sits behind it.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const SRC = "docs/design", OUT = "assets/card";
const PANEL = `x="24" y="780" width="1032" height="546" rx="16"`;
mkdirSync(OUT, { recursive: true });

const pathsOf = (svg: string) => [...svg.matchAll(/<path d="([^"]+)" fill="([^"]+)"\/>/g)].map((m) => ({ d: m[1], fill: m[2] }));

for (const file of readdirSync(SRC).filter((f) => /^\w+-(light|dark)\.svg$/.test(f))) {
  let svg = readFileSync(`${SRC}/${file}`, "utf8");
  // The three layers behind the panel: background colour, gradient, illustration.
  const backdrop = [...svg.matchAll(/<rect (?:width="1080"|x="443")[^>]*\/>/g)].slice(0, 3).map((m) => m[0]).join("");
  svg = svg
    .replace(/<path d="[^"]+" fill="[^"]+"\/>\n?/g, "") // text and icons
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/, `<g clip-path="url(#panelClip)"><g filter="url(#panelBlur)">${backdrop}</g></g>`)
    .replace("<defs>", `<defs><clipPath id="panelClip"><rect ${PANEL}/></clipPath>` +
      `<filter id="panelBlur" x="0" y="0" width="1080" height="1350" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="16" edgeMode="duplicate"/></filter>`);
  const png = new Resvg(svg, { fitTo: { mode: "width", value: 1080 } }).render().asPng();
  writeFileSync(`${OUT}/${file.replace(".svg", ".png")}`, png);
  console.log(`${OUT}/${file.replace(".svg", ".png")}  ${(png.length / 1024).toFixed(0)} KB`);
}

// Icons and logo, from the light caution design (row order: logo gray, logo outline, then checks).
const p = pathsOf(readFileSync(`${SRC}/caution-light.svg`, "utf8"));
const icons = {
  logo: { viewBox: "80 82 47.206 34.332", fill: p[1].d, outline: p[2].d },
  ok: { viewBox: "82 838 20 20", d: p[3].d, color: p[3].fill },
  bad: { viewBox: "82 958 20 20", d: p[9].d, color: p[9].fill },
  warn: { viewBox: "82 998 20 20", d: p[11].d, color: p[11].fill },
  unknown: { viewBox: "82 1038 20 20", d: p[13].d, color: p[13].fill },
};
writeFileSync(`${OUT}/icons.json`, JSON.stringify(icons, null, 1));
console.log(`${OUT}/icons.json`);
