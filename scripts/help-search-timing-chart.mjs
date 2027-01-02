#!/usr/bin/env node
// FR-48 timing chart and CF-014 slide timeline for docs/journal/2027-01-02.md (no dependencies).
//   node scripts/help-search-timing-chart.mjs          # write the SVG
//   node scripts/help-search-timing-chart.mjs --check  # fail if it differs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(repo, "apps/knowledge/media/journal/help-search-timing.svg");

// Worst help-panel call: deluxe-2.5, two rooms off the stored solution.
const rows = [
  { label: "Desktop: #160 (DFS 2500 nodes)", value: 103966, text: "103,966 ms" },
  { label: "Desktop: DFS 40 + repair 60", value: 3565, text: "3,565 ms" },
  { label: "Desktop: same, one search per call", value: 1724, text: "1,724 ms" },
  { label: "Desktop: DFS 40 + repair 16", value: 1153, text: "1,153 ms" },
  { label: "Desktop now: DFS 6 + repair 16", value: 427, text: "427 ms", final: true },
  { label: "Web now: two runs", value: 611, from: 551, text: "551–611 ms", web: true },
];

const W = 1000, H = 640;
const x0 = 330, x1 = 860, top = 112, step = 52;
const maxLog = Math.log10(200000);
// Log scale from 1 ms to 200,000 ms.
const x = (ms) => x0 + (Math.log10(Math.max(1, ms)) / maxLog) * (x1 - x0);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const p = [];
const add = (...a) => p.push(a.join(""));
add('<svg xmlns="http://www.w3.org/2000/svg" width="', W, '" height="', H, '" viewBox="0 0 ', W, ' ', H, '" role="img" aria-labelledby="title desc" font-family="DejaVu Sans, Arial, sans-serif">');
add('<title id="title">Help panel search time (FR-48, NFR-4)</title>');
add('<desc id="desc">On a logarithmic scale, the desktop worst case fell from 103,966 ms to 427 ms. The web export takes 551 to 611 ms. The bounded search finds a route in 133 of 186 sampled layouts, about 72 percent.</desc>');
add('<rect width="', W, '" height="', H, '" fill="#ffffff"/>');
const text = (tx, ty, s, size = 15, fill = "#1f2328", extra = "") =>
  add('<text x="', Number(tx).toFixed(1), '" y="', Number(ty).toFixed(1), '" font-size="', size, '" fill="', fill, '" ', extra, '>', esc(s), '</text>');
text(28, 40, "Help panel search time: deluxe-2.5, two rooms off (FR-48)", 24, "#1f2328", 'font-weight="700"');
text(28, 68, "Logarithmic scale: every step of ten takes the same width. White mark on the web bar: 551 ms.", 15, "#424a53");

const bottom = top + rows.length * step - 8;
for (const [v, t] of [[1, "1 ms"], [10, "10 ms"], [100, "100 ms"], [1000, "1 s"], [10000, "10 s"], [100000, "100 s"]]) {
  add('<line x1="', x(v).toFixed(1), '" y1="', top - 8, '" x2="', x(v).toFixed(1), '" y2="', bottom, '" stroke="#d8dee4"/>');
  text(x(v), bottom + 22, t, 13, "#424a53", 'text-anchor="middle"');
}
rows.forEach((r, i) => {
  const y = top + i * step;
  const color = r.web ? "#7c4dcc" : r.final ? "#1a7f37" : "#59636e";
  text(x0 - 14, y + 21, r.label, 15, "#1f2328", 'text-anchor="end"');
  add('<rect x="', x0, '" y="', y, '" width="', (x(r.value) - x0).toFixed(1), '" height="31" rx="3" fill="', color, '"/>');
  if (r.from) add('<line x1="', x(r.from).toFixed(1), '" y1="', y - 3, '" x2="', x(r.from).toFixed(1), '" y2="', y + 34, '" stroke="#ffffff" stroke-width="2"/>');
  text(x(r.value) + 8, y + 21, r.text, 15, "#1f2328", 'font-weight="700" stroke="#ffffff" stroke-width="4" paint-order="stroke"');
});
for (const v of [500, 1000]) {
  add('<line x1="', x(v).toFixed(1), '" y1="', top - 28, '" x2="', x(v).toFixed(1), '" y2="', bottom, '" stroke="#bf3989" stroke-width="2" stroke-dasharray="6 4"/>');
}
text(x(500) - 6, top - 15, "desktop target: 500 ms", 13, "#a2316d", 'text-anchor="end"');
text(x(1000) + 6, top - 15, "web target: 1,000 ms", 13, "#a2316d");

const ty = 490;
add('<line x1="28" y1="', ty - 22, '" x2="', W - 28, '" y2="', ty - 22, '" stroke="#d8dee4"/>');
text(28, ty + 4, "Trade-off: faster, but some winning routes are missed (NFR-4)", 19, "#1f2328", 'font-weight="700"');
const bw = W - 56;
const found = Math.round(bw * 133 / 186);
add('<rect x="28" y="', ty + 20, '" width="', found, '" height="36" fill="#1a7f37"/>');
add('<rect x="', 28 + found, '" y="', ty + 20, '" width="', bw - found, '" height="36" fill="#d4a72c"/>');
text(28 + found / 2, ty + 44, "133 of 186 found (about 72%)", 16, "#ffffff", 'text-anchor="middle" font-weight="700"');
text(28 + found + (bw - found) / 2, ty + 44, "53 missed", 16, "#1f2328", 'text-anchor="middle" font-weight="700"');
text(28, ty + 82, "Sampled layouts with 1 to 3 rooms placed, one moved, where a full search finds a win.", 14, "#424a53");
text(28, ty + 104, "Missed cases say the search limit was reached and show the labelled stored solution (FR-47).", 14, "#424a53");
add("</svg>");
const svg = p.join("\n") + "\n";

// CF-014: a linear timeline makes the before/after difference easy to compare.
const slideOut = join(repo, "apps/knowledge/media/journal/hero-slide-timing.svg");
p.length = 0;
add('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="440" viewBox="0 0 1000 440" role="img" aria-labelledby="title desc" font-family="DejaVu Sans, Arial, sans-serif">');
add('<title id="title">CF-014: 13-cell hero slide before and after #156</title>');
add('<desc id="desc">The movement budget is 0.144 seconds and the next Play turn starts at 0.180 seconds. Before the fix, the slide lasted 0.195 seconds. After the fix, it lasts 0.144 seconds.</desc>');
add('<rect width="1000" height="440" fill="#ffffff"/>');
text(28, 40, "CF-014: 13-cell hero slide during automatic Play", 24, "#1f2328", 'font-weight="700"');
text(28, 68, "Linear timeline. Presentation only; the engine still decides the outcome (NFR-1).", 15, "#424a53");
const tx = (ms) => 205 + (ms / 220) * 750;
text(tx(144) - 8, 105, "Movement budget: 0.144 s", 14, "#9a6700", 'text-anchor="end" font-weight="700"');
text(tx(180) + 8, 105, "Next turn: 0.180 s", 14, "#8250df", 'text-anchor="start" font-weight="700"');

const slides = [
  { label: "Before #156", ms: 195, color: "#cf222e", detail: "13 cells x at least 0.015 s = 0.195 s" },
  { label: "After #156", ms: 144, color: "#1a7f37", detail: "13 cells share 0.144 s" },
];
slides.forEach((r, i) => {
  const y = 130 + i * 115;
  text(190, y + 28, r.label, 17, "#1f2328", 'text-anchor="end" font-weight="700"');
  add('<rect x="205" y="', y, '" width="', (tx(r.ms) - 205).toFixed(1), '" height="44" rx="3" fill="', r.color, '"/>');
  text(220, y + 28, r.detail, 16, "#ffffff", 'font-weight="700"');
  text(205, y + 69, i === 0 ? "Still moving when the next turn starts: the animation could be cut short." : "Finished in time: the hero reaches the next position before the next turn.", 15, "#424a53");
});
for (const [v, color] of [[144, "#ffdf5d"], [180, "#8250df"]]) {
  for (const y of [130, 245]) {
    add('<line x1="', tx(v).toFixed(1), '" y1="', y - 8, '" x2="', tx(v).toFixed(1), '" y2="', y + 50, '" stroke="', color, '" stroke-width="2" stroke-dasharray="6 4"/>');
  }
}
add('<line x1="205" y1="350" x2="955" y2="350" stroke="#8c959f"/>');
for (const v of [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220]) {
  add('<line x1="', tx(v).toFixed(1), '" y1="350" x2="', tx(v).toFixed(1), '" y2="356" stroke="#8c959f"/>');
  text(tx(v), 377, (v / 1000).toFixed(2), 13, "#424a53", 'text-anchor="middle"');
}
text(580, 398, "seconds", 13, "#424a53", 'text-anchor="middle"');
text(28, 426, "Manual stepping is unchanged by #156: each cell still takes 0.13 s.", 15, "#424a53");
add("</svg>");
const slideSvg = p.join("\n") + "\n";

const outputs = [[out, svg], [slideOut, slideSvg]];
if (process.argv.includes("--check")) {
  let drift = false;
  for (const [file, content] of outputs) {
    if (!existsSync(file) || readFileSync(file, "utf8") !== content) {
      console.error("DRIFT: " + file + "; run node scripts/help-search-timing-chart.mjs");
      drift = true;
    }
  }
  if (drift) process.exit(1);
  console.log("ok: journal charts are up to date");
} else {
  mkdirSync(dirname(out), { recursive: true });
  for (const [file, content] of outputs) {
    writeFileSync(file, content);
    console.log("wrote " + file);
  }
}
