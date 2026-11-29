import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, readdirSync, cpSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "../../..");
const distDir = join(__dirname, "../dist");

mkdirSync(distDir, { recursive: true });

function readDoc(relPath) {
  const full = join(repoRoot, relPath);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
}

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// mermaid@11.4.1 flowchart pitfalls that become "Syntax error in text" on
// knowledge.zorg.artof.link (LEARN.md CF-011). Parse-only: this is not a
// live probe of the published page.
function extractMermaidFences(md) {
  const blocks = [];
  const re = /```mermaid\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(md))) blocks.push(m[1].trim());
  return blocks;
}

function assertMermaidSafe(source, label) {
  const body = source
    .replace(/^(?:flowchart|graph)\s+\w+\s*/i, "")
    .replace(/^\s*end\s*$/gm, "");
  if (/(?:^|[\s>|])end(?:\s|$|\[|\(|\{)/m.test(body)) {
    throw new Error(`knowledge build: ${label} uses reserved mermaid node id "end"`);
  }
  if (/\|(?!["'])[^|\n]*,[^|\n]*\|/.test(source)) {
    throw new Error(`knowledge build: ${label} has an unquoted mermaid edge label with a comma`);
  }
  if (/---[^\n]+---/.test(source)) {
    throw new Error(`knowledge build: ${label} chains undirected mermaid links on one line`);
  }
}

function markdownToHtml(md) {
  const lines = md.split("\n");
  const html = [];
  let inCode = false;
  let codeLang = "";
  let codeBuffer = [];
  let inTable = false;
  let tableHeader = true;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code blocks (```mermaid renders client-side; other fences stay <pre><code>)
    if (line.startsWith("```")) {
      if (inCode) {
        if (codeLang === "mermaid") {
          html.push(`<div class="mermaid-wrap"><pre class="mermaid">${escapeHtml(codeBuffer.join("\n"))}</pre></div>`);
        } else {
          html.push(`<pre><code class="language-${escapeHtml(codeLang)}">${escapeHtml(codeBuffer.join("\n"))}</code></pre>`);
        }
        inCode = false;
        codeLang = "";
        codeBuffer = [];
      } else {
        inCode = true;
        codeLang = line.slice(3).trim();
      }
      continue;
    }

    if (inCode) {
      codeBuffer.push(line);
      continue;
    }

    // Tables
    if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
      const cells = line.split("|").slice(1, -1).map(c => c.trim());
      if (cells.every(c => /^:?-+:?$/.test(c))) {
        // Table separator
        tableHeader = false;
        continue;
      }
      if (!inTable) {
        html.push('<div class="table-container"><table>');
        html.push("<thead><tr>" + cells.map(c => `<th>${inlineFormat(c)}</th>`).join("") + "</tr></thead><tbody>");
        inTable = true;
        tableHeader = false;
      } else {
        html.push("<tr>" + cells.map(c => `<td>${inlineFormat(c)}</td>`).join("") + "</tr>");
      }
      continue;
    } else if (inTable) {
      html.push("</tbody></table></div>");
      inTable = false;
    }

    // Alerts
    if (line.startsWith("> [!")) {
      const match = line.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/);
      if (match) {
        const type = match[1].toLowerCase();
        let alertContent = [];
        while (i + 1 < lines.length && lines[i + 1].startsWith(">")) {
          i++;
          alertContent.push(lines[i].replace(/^>\s?/, ""));
        }
        html.push(`<div class="alert alert-${type}"><div class="alert-title">${match[1]}</div><p>${inlineFormat(alertContent.join(" "))}</p></div>`);
        continue;
      }
    }

    // Blockquotes
    if (line.startsWith("> ")) {
      html.push(`<blockquote><p>${inlineFormat(line.slice(2))}</p></blockquote>`);
      continue;
    }

    // Headers
    if (line.startsWith("# ")) {
      html.push(`<h1>${inlineFormat(line.slice(2))}</h1>`);
      continue;
    }
    if (line.startsWith("## ")) {
      html.push(`<h2>${inlineFormat(line.slice(3))}</h2>`);
      continue;
    }
    if (line.startsWith("### ")) {
      html.push(`<h3>${inlineFormat(line.slice(4))}</h3>`);
      continue;
    }
    if (line.startsWith("#### ")) {
      html.push(`<h4>${inlineFormat(line.slice(5))}</h4>`);
      continue;
    }

    // Lists
    if (line.startsWith("- ") || line.startsWith("* ")) {
      html.push(`<li>${inlineFormat(line.slice(2))}</li>`);
      continue;
    }

    // Standalone images ![alt](src) -> lazy figure (HOW_TO_PLAY screenshots)
    const img = line.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (img) {
      html.push(`<figure class="doc-figure"><img src="${escapeHtml(img[2])}" alt="${escapeHtml(img[1])}" loading="lazy" decoding="async"><figcaption>${escapeHtml(img[1])}</figcaption></figure>`);
      continue;
    }

    // Empty lines
    if (!line.trim()) {
      continue;
    }

    // Paragraphs
    html.push(`<p>${inlineFormat(line)}</p>`);
  }

  if (inTable) html.push("</tbody></table></div>");
  if (inCode) {
    if (codeLang === "mermaid") {
      html.push(`<div class="mermaid-wrap"><pre class="mermaid">${escapeHtml(codeBuffer.join("\n"))}</pre></div>`);
    } else {
      html.push(`<pre><code>${escapeHtml(codeBuffer.join("\n"))}</code></pre>`);
    }
  }

  return html.join("\n");
}

function inlineFormat(text) {
  let out = text;
  // Code spans
  out = out.replace(/`([^`]+)`/g, (_, code) => `<code>${escapeHtml(code)}</code>`);
  // Wikilinks [[target]]
  out = out.replace(/\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => {
    const cleanTarget = target.trim().toLowerCase();
    const cleanLabel = label ? label.trim() : target.trim();
    if (/^(fr|nfr)-\d+$/.test(cleanTarget)) {
      return `<a href="honesty.html#${cleanTarget}" class="wikilink requirement-badge">${cleanLabel}</a>`;
    }
    const pageAlias = {
      game_spec: "spec.html",
      status_ledger: "honesty.html",
      findings: "findings.html",
      agents: "architecture.html",
      player_guide: "guide.html",
      player_journeys: "journeys.html",
      learn: "learn.html",
      how_to_play: "how-to-play.html",
      skill_matrix: "skills.html",
    };
    if (pageAlias[cleanTarget]) {
      return `<a href="${pageAlias[cleanTarget]}" class="wikilink">${cleanLabel}</a>`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleanTarget)) {
      return `<a href="journal.html" class="wikilink">${cleanLabel}</a>`;
    }
    if (/^\d{4}-/.test(cleanTarget)) {
      return `<a href="adr.html" class="wikilink">${cleanLabel}</a>`;
    }
    return `<a href="${cleanTarget}.html" class="wikilink">${cleanLabel}</a>`;
  });
  // Markdown links [text](url)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    return `<a href="${url}">${label}</a>`;
  });
  // Bold
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // Italic
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");

  // Status badges
  out = out.replace(/\b(Simulated)\b/g, '<span class="badge badge-simulated">Simulated</span>');
  out = out.replace(/\b(Live & Probed)\b/g, '<span class="badge badge-live">Live & Probed</span>');
  out = out.replace(/\b(Unknown)\b/g, '<span class="badge badge-unknown">Unknown</span>');
  out = out.replace(/\b(Planned)\b/g, '<span class="badge badge-planned">Planned</span>');

  return out;
}

function pageShell({ title, current, content, lang = "en", localeAlt = null, footerExtra = "" }) {
  const prefix = lang === "fr" ? "../" : "";
  const navItems = [
    { id: "home", label: lang === "fr" ? "Accueil" : "Home", href: `${prefix}index.html` },
    { id: "learn", label: lang === "fr" ? "Apprendre les règles" : "Learn the rules", href: lang === "fr" ? "learn.html" : "learn.html" },
    { id: "guide", label: lang === "fr" ? "Guide" : "Guide", href: lang === "fr" ? "guide.html" : "guide.html" },
    { id: "howto", label: lang === "fr" ? "Vidéos : comment jouer" : "How to play (videos)", href: `${prefix}how-to-play.html` },
    { id: "journeys", label: lang === "fr" ? "Parcours" : "Journeys", href: lang === "fr" ? "journeys.html" : "journeys.html" },
    { id: "spec", label: lang === "fr" ? "Règles & Spec" : "Rules & Spec", href: `${prefix}spec.html` },
    { id: "honesty", label: lang === "fr" ? "Ledger d'honnêteté" : "Honesty Ledger", href: `${prefix}honesty.html` },
    { id: "findings", label: lang === "fr" ? "Findings" : "Findings", href: `${prefix}findings.html` },
    { id: "adr", label: "ADRs", href: `${prefix}adr.html` },
    { id: "journal", label: lang === "fr" ? "Journal" : "Dev Journal", href: `${prefix}journal.html` },
    { id: "architecture", label: "Architecture", href: `${prefix}architecture.html` },
    { id: "skills", label: "Skills", href: `${prefix}skills.html` },
    { id: "observability", label: "Observability", href: `${prefix}observability.html` },
    { id: "aea", label: "AEA Harness", href: `${prefix}aea.html` },
  ];
  // FR companion pages live under fr/; keep EN learn/guide/journeys at site root.
  if (lang === "fr") {
    for (const item of navItems) {
      if (item.id === "learn") item.href = "learn.html";
      if (item.id === "guide") item.href = "guide.html";
      if (item.id === "journeys") item.href = "journeys.html";
    }
  }
  if (!navItems.some((item) => item.href === "skills.html" || item.href.endsWith("/skills.html"))) {
    throw new Error("knowledge build: nav must include skills.html so the matrix stays findable");
  }

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${title} — Zorg's Dungeon Knowledge</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon-32x32.png" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
  <link rel="stylesheet" href="${prefix}style.css">
  <script type="module">
    import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs";
    mermaid.initialize({
      startOnLoad: false,
      theme: "dark",
      securityLevel: "strict",
      themeVariables: {
        darkMode: true,
        background: "#161b22",
        primaryColor: "#1c2128",
        primaryTextColor: "#e6edf3",
        primaryBorderColor: "#d29922",
        secondaryColor: "#161b22",
        tertiaryColor: "#0d1117",
        lineColor: "#8b949e",
        fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
      },
      flowchart: {
        useMaxWidth: true,
        htmlLabels: true,
        padding: 16,
        nodeSpacing: 28,
        rankSpacing: 40,
        wrappingWidth: 420,
        curve: "basis",
      },
    });
    const nodes = [...document.querySelectorAll("pre.mermaid")];
    for (let i = 0; i < nodes.length; i++) {
      const source = nodes[i].textContent ?? "";
      try {
        const { svg } = await mermaid.render("zorg-mermaid-" + i, source);
        nodes[i].innerHTML = svg;
      } catch (err) {
        nodes[i].setAttribute("data-mermaid-error", String(err && err.message ? err.message : err));
      }
    }
  </script>
</head>
<body class="is-wide page-${current}">
  <a class="skip-link" href="#content">${lang === "fr" ? "Aller au contenu" : "Skip to content"}</a>
  <header>
    <div class="brand">
      <img class="brand-badge" src="/favicon.svg" width="36" height="36" alt="Zorg Knowledge">
      <div>
        <p class="eyebrow">Zorg's Dungeon Maker</p>
        <p class="sub">Knowledge Base & Traceability Graph</p>
      </div>
    </div>
    <div class="header-tools">
    <nav aria-label="Knowledge navigation">
      ${navItems.map(item => `
        <a href="${item.href}" class="${item.id === current ? "is-current" : ""}">
          <span>${item.label}</span>
        </a>
      `).join("")}
    </nav>
    ${localeAlt ? `<div class="locale-switcher" role="group" aria-label="${lang === "fr" ? "Langue" : "Language"}"><a href="${localeAlt.en}" class="${lang === "en" ? "is-current" : ""}">EN</a><a href="${localeAlt.fr}" class="${lang === "fr" ? "is-current" : ""}">FR</a></div>` : ""}
    <div class="external-links">
      <a href="https://zorg.artof.link" target="_blank" class="btn-external">Play Maker ↗</a>
      <a href="https://zorg.artof.link/grafana/" target="_blank" class="btn-external">Grafana ↗</a>
      <a href="https://github.com/artofdream/zorg-dungeon" target="_blank" class="btn-external">GitHub ↗</a>
    </div>
    </div>
  </header>
  <main id="content">
    ${content}
  </main>
  <footer>
    <p>Zorg's Dungeon Maker Knowledge Map · Built on the <a href="https://architecture.artof.link">Adaptive Experience Architecture (AEA)</a> framework.</p>
    <p>All functional requirements (FR-xx) and non-functional requirements (NFR-xx) verified via honest, deterministic testing.</p>${footerExtra ? `
    <p class="footer-credits">${footerExtra}</p>` : ""}
  </footer>
</body>
</html>`;
}

// 1. Home Page
const homeContent = `
<h1>Zorg's Dungeon Maker</h1>
<p class="lead">You place the rooms a level gives you. Scripted heroes then try to reach Zorg. This site is the plain-English guide, the formal rules, and the honesty ledger — not a claim that every rule is proven live.</p>

<div class="grid-cards">
  <div class="card">
    <h3>🧒 Learn the rules</h3>
    <p>Short sentences and pictures for a first-timer. Place rooms, start the fight, keep heroes off Zorg. Formal IDs stay in a grown-up note.</p>
    <a href="learn.html">Learn the rules →</a>
  </div>
  <div class="card">
    <h3>🧭 Guide</h3>
    <p>How to play: pick Difficulty, place rooms, start the fight. Rooms, heroes, spells, and what is still unavailable — with diagrams. If English disagrees with the spec, the spec wins.</p>
    <a href="guide.html">Open the guide →</a>
  </div>
  <div class="card">
    <h3>🎬 How to play (videos)</h3>
    <p>Two captioned video walkthroughs — the web Maker and the Godot version — with screenshots and the rule IDs behind each step.</p>
    <a href="how-to-play.html">Watch how to play →</a>
  </div>
  <div class="card">
    <h3>🚶 Journeys</h3>
    <p>Five personas (kid, helper, campaign, practice, honesty) used as UX validation cases. Not new rules — the spec wins.</p>
    <a href="journeys.html">Open persona journeys →</a>
  </div>
  <div class="card">
    <h3>▶️ Play Maker</h3>
    <p>Open the campaign on the live Maker. Filter authored levels by Difficulté, place the rooms, then run extermination.</p>
    <a href="https://zorg.artof.link" target="_blank" rel="noreferrer">Play at zorg.artof.link ↗</a>
  </div>
  <div class="card">
    <h3>📜 Spec</h3>
    <p>The formal rulebook: FR-1–46 and NFR-1–10. This is the legal voice. A companion sentence never overrides it.</p>
    <a href="spec.html">Read the game spec →</a>
  </div>
  <div class="card">
    <h3>⚖️ Honesty</h3>
    <p>One row per requirement. Only five status words. Simulated means a test exists — not a live probe. A page is not proof.</p>
    <a href="honesty.html">Open the ledger →</a>
  </div>

  <div class="card">
    <h3>Archify diagrams</h3>
    <p><span class="badge badge-planned">Documented</span> same-origin maps under <code>/archify/</code> (knowledge workflow + runtime / Godot port) — readable aid, not Live. Sister pattern to Café Knowledge / ctos.</p>
    <a href="archify/">Open /archify/ →</a>
    <h3>Chronify timeline</h3>
    <p><span class="badge badge-planned">Documented</span> same-origin evolution rail under <code>/chronify/</code> — dated aid, not Live. Sister to Archify / ctos.</p>
    <a href="chronify/">Open /chronify/ →</a>
  </div>
  <div class="card">
    <h3>🛡️ Findings</h3>
    <p>Misses between docs and code (CF-NNN). The second time the same miss happens, CI or a test must change.</p>
    <a href="findings.html">Read findings →</a>
  </div>
  <div class="card">
    <h3>🏛️ Decisions</h3>
    <p>Why the engine is UI-free TypeScript, why the Maker is 2D first, and how agents share memory on the default branch.</p>
    <a href="adr.html">Read ADRs →</a>
  </div>
  <div class="card">
    <h3>🏗️ Architecture</h3>
    <p>Monorepo split: engine vs Maker vs this knowledge site. Agent rules live in one file.</p>
    <a href="architecture.html">View architecture →</a>
    <a href="learnings-godot.html">Godot port learnings →</a>
  </div>
  <div class="card">
    <h3>📊 Observability</h3>
    <p>Host metrics on Prometheus and Grafana. A green dashboard is not a game-rule probe.</p>
    <a href="observability.html">Observability →</a>
  </div>
  <div class="card">
    <h3>⚙️ AEA harness</h3>
    <p>Shared memory, fail-closed honesty, no self-merge, and Keep Learning and Apply (AEA #434) — the same rules this repo uses.</p>
    <a href="aea.html">Explore AEA →</a>
  </div>
  <div class="card">
    <h3>🧰 Skills</h3>
    <p>Umbrella: Keep Learning and Apply — historical pain → skill / matrix row / finding sensor. GitLab #434 is the stable formal principle. Café App #214 and Knowledge #213 cite it. Documented until probed. A map, not a ledger promotion.</p>
    <a href="skills.html">Open the skill matrix →</a>
  </div>
</div>
`;
if (!homeContent.includes("skills.html")) {
  throw new Error("knowledge build: home page must link the skill matrix");
}
if (!homeContent.includes("#214") || !homeContent.includes("#213") || !homeContent.includes("Documented until probed")) {
  throw new Error("knowledge build: home Skills card must cite Café App #214 / Knowledge #213 as Documented until probed");
}
writeFileSync(join(distDir, "index.html"), pageShell({ title: "Home", current: "home", content: homeContent }));

// 1b. Player & builder guide (companion — GAME_SPEC remains the legal voice)
const guideMd = readDoc("docs/PLAYER_GUIDE.md");
if (!guideMd.trim()) {
  throw new Error("knowledge build: missing docs/PLAYER_GUIDE.md");
}
if (/two types have rules encoded/i.test(guideMd)) {
  throw new Error("knowledge build: PLAYER_GUIDE.md still claims only two hero types");
}
if (/not a random generator/i.test(guideMd)) {
  throw new Error("knowledge build: PLAYER_GUIDE.md still denies the Difficulté generator");
}
if (!/generateLevel|practice dungeon/i.test(guideMd)) {
  throw new Error("knowledge build: PLAYER_GUIDE.md must mention the Difficulté generator");
}
for (const id of ["FR-22", "FR-23", "FR-24", "FR-25", "FR-32", "FR-33", "NFR-5"]) {
  if (!guideMd.includes(`[[${id}]]`)) {
    throw new Error(`knowledge build: PLAYER_GUIDE.md must cite [[${id}]] so the companion tracks the engine`);
  }
}
const guideHtml = markdownToHtml(guideMd);
if (!guideHtml.includes('class="mermaid"')) {
  throw new Error("knowledge build: PLAYER_GUIDE.md produced no mermaid diagrams");
}
writeFileSync(join(distDir, "guide.html"), pageShell({
  title: "Player & builder guide",
  current: "guide",
  content: guideHtml,
  localeAlt: { en: "guide.html", fr: "fr/guide.html" },
}));

// 1b1. How to play — video walkthroughs (companion — GAME_SPEC remains the legal voice)
const howToMd = readDoc("docs/HOW_TO_PLAY.md");
if (!howToMd.trim()) {
  throw new Error("knowledge build: missing docs/HOW_TO_PLAY.md");
}
const howToVideos = {
  web: { file: "guide-web-en", label: "How to play — web Maker (captioned walkthrough)" },
  godot: { file: "guide-godot-en", label: "How to play — Godot version (captioned walkthrough)" },
};
for (const key of Object.keys(howToVideos)) {
  if (!howToMd.includes(`::video ${key}`)) {
    throw new Error(`knowledge build: HOW_TO_PLAY.md must embed ::video ${key}`);
  }
}
for (const id of ["FR-5", "FR-31", "NFR-1"]) {
  if (!howToMd.includes(`[[${id}]]`)) {
    throw new Error(`knowledge build: HOW_TO_PLAY.md must cite [[${id}]]`);
  }
}
const howToMediaSrc = join(__dirname, "..", "media", "how-to-play");
let howToHtml = markdownToHtml(
  howToMd.replace(/^::video (\w+)$/gm, (_, key) => `HOWTOVIDEO${key.toUpperCase()}`),
);
for (const [key, v] of Object.entries(howToVideos)) {
  for (const ext of [".mp4", ".vtt", "-poster.jpg"]) {
    if (!existsSync(join(howToMediaSrc, v.file + ext))) {
      throw new Error(`knowledge build: missing media/how-to-play/${v.file}${ext}`);
    }
  }
  const tag = `<figure class="doc-video"><video controls preload="metadata" playsinline poster="media/how-to-play/${v.file}-poster.jpg" aria-label="${escapeHtml(v.label)}">
  <source src="media/how-to-play/${v.file}.mp4" type="video/mp4">
  <track kind="captions" srclang="en" label="English" src="media/how-to-play/${v.file}.vtt" default>
  <p>Your browser cannot play this video. <a href="media/how-to-play/${v.file}.mp4">Download the MP4</a>.</p>
</video><figcaption>${escapeHtml(v.label)} · <a href="media/how-to-play/${v.file}.mp4">MP4</a> · <a href="media/how-to-play/${v.file}.vtt">captions</a></figcaption></figure>`;
  howToHtml = howToHtml.replace(`<p>HOWTOVIDEO${key.toUpperCase()}</p>`, tag);
}
if (/HOWTOVIDEO/.test(howToHtml)) {
  throw new Error("knowledge build: HOW_TO_PLAY.md video placeholder not replaced");
}
for (const m of howToHtml.matchAll(/src="(media\/how-to-play\/[^"]+)"/g)) {
  if (!existsSync(join(__dirname, "..", m[1]))) {
    throw new Error(`knowledge build: HOW_TO_PLAY.md references missing ${m[1]}`);
  }
}
writeFileSync(join(distDir, "how-to-play.html"), pageShell({
  title: "How to play (videos)",
  current: "howto",
  content: howToHtml,
  footerExtra: "Video credits · Voice: Piper text-to-speech, en_GB cori (public domain) · Music: generated synth pad · Footage: this repo's own builds (CC0 game art).",
}));

// 1b2. Kid-facing learn page (companion — GAME_SPEC remains the legal voice)
const learnMd = readDoc("docs/LEARN.md");
if (!learnMd.trim()) {
  throw new Error("knowledge build: missing docs/LEARN.md");
}
if (!/the spec wins/i.test(learnMd)) {
  throw new Error("knowledge build: LEARN.md must say the spec wins");
}
if ((learnMd.match(/```mermaid/g) || []).length < 3) {
  throw new Error("knowledge build: LEARN.md needs at least 3 mermaid diagrams");
}
if (!/Start fight/i.test(learnMd) || !/heroes start/i.test(learnMd)) {
  throw new Error("knowledge build: LEARN.md must teach A, Start fight, and the win idea");
}
if (/C rooms? are now defined|Gunner duration is encoded|FR-4 gating is built/i.test(learnMd)) {
  throw new Error("knowledge build: LEARN.md must not invent C / Gunner duration / FR-4");
}
const learnKidBody = learnMd.split("## Grown-up notes")[0] ?? learnMd;
if (/FR-\d+|Simulated|Gunner duration|extermination|ledger/i.test(learnKidBody)) {
  throw new Error("knowledge build: LEARN.md kid-facing body must stay free of FR / ledger jargon");
}
const learnHtml = markdownToHtml(learnMd);
if ((learnHtml.match(/class="mermaid"/g) || []).length < 3) {
  throw new Error("knowledge build: LEARN.md produced too few mermaid diagrams");
}
for (const [i, src] of extractMermaidFences(learnMd).entries()) {
  assertMermaidSafe(src, `LEARN.md mermaid #${i + 1}`);
}
writeFileSync(join(distDir, "learn.html"), pageShell({
  title: "Learn the rules",
  current: "learn",
  content: learnHtml,
  localeAlt: { en: "learn.html", fr: "fr/learn.html" },
}));

// 1c. Persona journeys (UX validation — GAME_SPEC remains the legal voice)
const journeysMd = readDoc("docs/PLAYER_JOURNEYS.md");
if (!journeysMd.trim()) {
  throw new Error("knowledge build: missing docs/PLAYER_JOURNEYS.md");
}
if (!/the spec wins/i.test(journeysMd)) {
  throw new Error("knowledge build: PLAYER_JOURNEYS.md must say the spec wins");
}
if (!/UX validation/i.test(journeysMd)) {
  throw new Error("knowledge build: PLAYER_JOURNEYS.md must say it is UX validation only");
}
for (const id of ["J-KID", "J-HELPER", "J-CAMPAIGN", "J-PRACTICE", "J-HONESTY"]) {
  if (!journeysMd.includes(id)) {
    throw new Error(`knowledge build: PLAYER_JOURNEYS.md must define ${id}`);
  }
}
if (/C rooms? are now defined|Gunner duration is encoded|FR-4 gating is built/i.test(journeysMd)) {
  throw new Error("knowledge build: PLAYER_JOURNEYS.md must not invent C / Gunner duration / FR-4");
}
const journeysHtml = markdownToHtml(journeysMd);
writeFileSync(
  join(distDir, "journeys.html"),
  pageShell({
    title: "Persona journeys",
    current: "journeys",
    content: journeysHtml,
    localeAlt: { en: "journeys.html", fr: "fr/journeys.html" },
  }),
);


// 1d. French companions (ADR-0007 Phase B) — honesty/skills/spec stay EN (Phase C skipped)
const frDist = join(distDir, "fr");
mkdirSync(frDist, { recursive: true });

function assertFrCompanion(md, label, { kidJargonSplit = null } = {}) {
  if (!md.trim()) throw new Error(`knowledge build: missing ${label}`);
  if (!/la spécification gagne|the spec wins/i.test(md)) {
    throw new Error(`knowledge build: ${label} must say the spec wins (FR: la spécification gagne)`);
  }
  if (/C rooms? are now defined|Gunner duration is encoded|FR-4 gating is built|les salles C sont maintenant définies|la durée Gunner est encodée/i.test(md)) {
    throw new Error(`knowledge build: ${label} must not invent C / Gunner duration / FR-4`);
  }
  if (kidJargonSplit) {
    const kidBody = md.split(kidJargonSplit)[0] ?? md;
    if (/FR-\d+|Simulated|Gunner duration|extermination|ledger/i.test(kidBody)) {
      throw new Error(`knowledge build: ${label} kid-facing body must stay free of FR / ledger jargon`);
    }
  }
}

function frInlineFix(html) {
  // From fr/*.html, root companions and honesty need ../
  return html
    .replace(/href="honesty\.html/g, 'href="../honesty.html')
    .replace(/href="spec\.html/g, 'href="../spec.html')
    .replace(/href="findings\.html/g, 'href="../findings.html')
    .replace(/href="guide\.html/g, 'href="guide.html')
    .replace(/href="learn\.html/g, 'href="learn.html')
    .replace(/href="journeys\.html/g, 'href="journeys.html')
    .replace(/href="adr\.html/g, 'href="../adr.html')
    .replace(/href="journal\.html/g, 'href="../journal.html')
    .replace(/href="skills\.html/g, 'href="../skills.html')
    .replace(/href="architecture\.html/g, 'href="../architecture.html');
}

const frGuideMd = readDoc("docs/fr/PLAYER_GUIDE.md");
assertFrCompanion(frGuideMd, "docs/fr/PLAYER_GUIDE.md");
for (const id of ["FR-22", "FR-23", "FR-24", "FR-25", "FR-32", "FR-33", "NFR-5"]) {
  if (!frGuideMd.includes(`[[${id}]]`)) {
    throw new Error(`knowledge build: docs/fr/PLAYER_GUIDE.md must cite [[${id}]]`);
  }
}
if (!/generateLevel|donjon d'entraînement|practice dungeon/i.test(frGuideMd)) {
  throw new Error("knowledge build: docs/fr/PLAYER_GUIDE.md must mention the generator / practice dungeon");
}
const frGuideHtml = frInlineFix(markdownToHtml(frGuideMd));
writeFileSync(
  join(frDist, "guide.html"),
  pageShell({
    title: "Guide du joueur",
    current: "guide",
    content: frGuideHtml,
    lang: "fr",
    localeAlt: { en: "../guide.html", fr: "guide.html" },
  }),
);

const frLearnMd = readDoc("docs/fr/LEARN.md");
assertFrCompanion(frLearnMd, "docs/fr/LEARN.md", { kidJargonSplit: "## Notes pour les grands" });
if ((frLearnMd.match(/```mermaid/g) || []).length < 3) {
  throw new Error("knowledge build: docs/fr/LEARN.md needs at least 3 mermaid diagrams");
}
if (!/Lancer le combat/i.test(frLearnMd) || !/héros partent|héros apparaissent/i.test(frLearnMd)) {
  throw new Error("knowledge build: docs/fr/LEARN.md must teach A, Lancer le combat, and the win idea");
}
const frLearnHtml = frInlineFix(markdownToHtml(frLearnMd));
for (const [i, src] of extractMermaidFences(frLearnMd).entries()) {
  assertMermaidSafe(src, `docs/fr/LEARN.md mermaid #${i + 1}`);
}
writeFileSync(
  join(frDist, "learn.html"),
  pageShell({
    title: "Apprendre les règles",
    current: "learn",
    content: frLearnHtml,
    lang: "fr",
    localeAlt: { en: "../learn.html", fr: "learn.html" },
  }),
);

const frJourneysMd = readDoc("docs/fr/PLAYER_JOURNEYS.md");
assertFrCompanion(frJourneysMd, "docs/fr/PLAYER_JOURNEYS.md");
if (!/validation UX|UX validation/i.test(frJourneysMd)) {
  throw new Error("knowledge build: docs/fr/PLAYER_JOURNEYS.md must say UX validation");
}
for (const id of ["J-KID", "J-HELPER", "J-CAMPAIGN", "J-PRACTICE", "J-HONESTY"]) {
  if (!frJourneysMd.includes(id)) {
    throw new Error(`knowledge build: docs/fr/PLAYER_JOURNEYS.md must define ${id}`);
  }
}
const frJourneysHtml = frInlineFix(markdownToHtml(frJourneysMd));
writeFileSync(
  join(frDist, "journeys.html"),
  pageShell({
    title: "Parcours personas",
    current: "journeys",
    content: frJourneysHtml,
    lang: "fr",
    localeAlt: { en: "../journeys.html", fr: "journeys.html" },
  }),
);

// 2. Spec Page — companion banner only; GAME_SPEC.md body is not rewritten
const specBanner = `
<div class="alert alert-note spec-companion-banner">
  <div class="alert-title">Formal rules</div>
  <p>This page is the legal voice (FR / NFR). For plain English and diagrams, see the <a href="guide.html">Player &amp; builder guide</a>. If they disagree, this spec wins.</p>
</div>
`;
const specMd = readDoc("GAME_SPEC.md");
const specHtml = specBanner + markdownToHtml(specMd);
if (!specHtml.includes("spec-companion-banner") || !specHtml.includes("guide.html")) {
  throw new Error("knowledge build: spec.html must inject the companion banner (do not rewrite GAME_SPEC.md)");
}
writeFileSync(join(distDir, "spec.html"), pageShell({ title: "Rules & Specification", current: "spec", content: specHtml }));

// 3. Honesty Ledger Page
const ledgerMd = readDoc("docs/STATUS_LEDGER.md");
writeFileSync(join(distDir, "honesty.html"), pageShell({ title: "Honesty Ledger", current: "honesty", content: markdownToHtml(ledgerMd) }));

// 4. Findings Page
const findingsMd = readDoc("docs/FINDINGS.md");
writeFileSync(join(distDir, "findings.html"), pageShell({ title: "Findings Ledger", current: "findings", content: markdownToHtml(findingsMd) }));

// 5. ADR Page
const adrDir = join(repoRoot, "docs/adr");
let adrCombined = "# Architecture Decision Records (ADR)\n\n";
for (const file of readdirSync(adrDir).sort()) {
  if (file.endsWith(".md") && file !== "TEMPLATE.md") {
    adrCombined += readDoc(join("docs/adr", file)) + "\n\n---\n\n";
  }
}
writeFileSync(join(distDir, "adr.html"), pageShell({ title: "Architecture Decisions", current: "adr", content: markdownToHtml(adrCombined) }));

// 6. Journal Page
const journalDir = join(repoRoot, "docs/journal");
let journalCombined = "# Development Journal (Second Brain)\n\n";
for (const file of readdirSync(journalDir).sort().reverse()) {
  if (file.endsWith(".md") && file !== "README.md") {
    journalCombined += readDoc(join("docs/journal", file)) + "\n\n---\n\n";
  }
}
writeFileSync(join(distDir, "journal.html"), pageShell({ title: "Dev Journal", current: "journal", content: markdownToHtml(journalCombined) }));

// 7. Architecture Page — visual split first; AGENTS.md body is not rewritten
const architectureOverviewMd = `
# Architecture & Agent Framework

## Knowledge vs Maker

Plain English: the spec is the rulebook. The engine is the referee ([[NFR-1]], [[NFR-10]]). The Maker is the table you play on. This knowledge site is the companion booklet. Agent skills and why they were chosen live in [[SKILL_MATRIX]]. See [[0002-typescript-monorepo-2d-to-3d]].

\`\`\`mermaid
flowchart TB
  spec["GAME_SPEC.md — formal rules"]
  engine["packages/engine — simulation NFR-1 / NFR-10"]
  maker["apps/web — Maker on zorg.artof.link"]
  knowledge["apps/knowledge — this site"]
  docs["docs/ — guide, ledger, ADRs, journal"]
  spec --> engine
  spec --> knowledge
  docs --> knowledge
  engine --> maker
\`\`\`
`;
const agentsMd = readDoc("AGENTS.md");
const architectureHtml = markdownToHtml(architectureOverviewMd) + markdownToHtml(agentsMd);
if (!architectureHtml.includes('class="mermaid"')) {
  throw new Error("knowledge build: architecture page produced no mermaid diagram");
}
writeFileSync(join(distDir, "architecture.html"), pageShell({ title: "Architecture & Agent Framework", current: "architecture", content: architectureHtml }));

// 7b. Skill matrix — dedicated page so the retrospective stays findable
const skillsMd = readDoc("docs/SKILL_MATRIX.md");
if (!skillsMd.trim()) {
  throw new Error("knowledge build: missing docs/SKILL_MATRIX.md");
}
for (const name of [
  "code-changes",
  "routines",
  "box-desktop",
  "skill-authoring",
  "pr-train-rebase",
  "honesty-ledger-gate",
  "companion-plain-docs",
  "persona-journey-validation",
  "corpus-quarantine-honesty",
  "engine-parity-goldens",
  "adb-phone-test",
]) {
  if (!skillsMd.includes(name)) {
    throw new Error(`knowledge build: SKILL_MATRIX.md must list ${name}`);
  }
}
if (!/Keep Learning and Apply/i.test(skillsMd)) {
  throw new Error("knowledge build: SKILL_MATRIX.md must name Keep Learning and Apply");
}
if (!skillsMd.includes("historical pain") || !skillsMd.includes("Finding sensor")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must keep Keep Learning as the umbrella (pain → skill/matrix/finding sensor)");
}
if (!skillsMd.includes("When the build teaches something") || !skillsMd.includes("work_items/434") || !skillsMd.includes("stable formal principle")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must cite GitLab #434 as the stable formal principle with the official one-liner");
}
if (!skillsMd.includes("folding into") || !skillsMd.includes("aea-interactive-design/issues/205")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must note Café App folding into #205");
}
if (
  !skillsMd.includes("aea-interactive-design/issues/214") ||
  !skillsMd.includes("keep-learning-and-apply")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must cite Café App #214 keep-learning-and-apply");
}
if (
  !skillsMd.includes("aea-interactive-design/issues/213") ||
  !skillsMd.includes("artofdream/logify/issues/24") ||
  !skillsMd.includes("artofdream/logify/pull/25") ||
  !skillsMd.includes("zorg-dungeon/issues/53") ||
  !skillsMd.includes("Documented until probed")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must link adopt #213 / #214 / logify #24/#25 / zorg #53");
}
if (!skillsMd.includes("COMMENT-only")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must keep Café MRC COMMENT-only");
}
if (!skillsMd.includes("work_items/434")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must cite AEA work item #434");
}
if (!skillsMd.includes("merge_requests/512") || !skillsMd.includes("merge_requests/513")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must cite AEA !512 and !513");
}
{
  const adoptIdx = skillsMd.indexOf("### Cross-project adopt links");
  const adoptBlock = adoptIdx >= 0 ? skillsMd.slice(adoptIdx, adoptIdx + 1800) : "";
  if (
    !adoptBlock.includes("merge_requests/512") ||
    !adoptBlock.includes("merge_requests/513") ||
    !adoptBlock.includes("work_items/434")
  ) {
    throw new Error("knowledge build: Cross-project adopt table must link AEA !512 (matrix) and !513 / #434 (principle)");
  }
}
if (!skillsMd.includes("2026-09-12-session-memory-log-aea-grok-skill-matrix.md")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must cite the AEA skill-matrix session log");
}
if (!/Cross-project fit/i.test(skillsMd)) {
  throw new Error("knowledge build: SKILL_MATRIX.md must keep the Cross-project fit section");
}
if (!skillsMd.includes("Café Fausse App")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must record the Café Fausse App assessment");
}
if (
  !skillsMd.includes("AEA agent (Documented on AEA main; Pages Unknown)") ||
  !skillsMd.includes("work_items/433") ||
  !skillsMd.includes("one-finding-one-mr") ||
  !skillsMd.includes("coordinator-merge-hats") ||
  !skillsMd.includes("deploy-schema-honesty") ||
  !skillsMd.includes("committed-vault-memory") ||
  !skillsMd.includes("process-coherence-mr-body")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must record AEA #433 created skills as Documented, not Live");
}
if (
  !skillsMd.includes("logify") ||
  !skillsMd.includes("artofdream/logify/issues/22") ||
  !skillsMd.includes("artofdream/logify/issues/23") ||
  !skillsMd.includes("artofdream/logify/pull/25") ||
  !skillsMd.includes("pr-train-parallel-merge") ||
  !skillsMd.includes("tagged-release-cut")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must link logify #22 / #23 / #25");
}
if (!skillsMd.includes("Documented until probed") && !skillsMd.includes("Documented / Simulated")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must keep other-lane skills Documented / Simulated until probed");
}
if (
  !skillsMd.includes("Pages Probed") ||
  !skillsMd.includes("knowledge.zorg.artof.link/skills.html") ||
  !skillsMd.includes("Keep Learning and Apply") ||
  !skillsMd.includes("work_items/434")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must keep Keep Learning / #434 and zorg knowledge Pages Probed (CF-010)");
}
if (!skillsMd.includes("Pages Unknown")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must keep AEA Pages Unknown until AEA probes");
}
if (
  !skillsMd.includes("Café Fausse Knowledge (Documented until probed)") ||
  !skillsMd.includes("knowledge-pages-ratchet") ||
  !skillsMd.includes("aea-interactive-design/issues/203") ||
  !skillsMd.includes("aea-interactive-design/issues/204") ||
  !skillsMd.includes("aea-interactive-design/issues/213")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must link Café Knowledge #203/#204/#213 and knowledge-pages-ratchet");
}
if (
  !skillsMd.includes("Café Fausse App (Documented until probed)") ||
  !skillsMd.includes("aea-interactive-design/issues/205") ||
  !skillsMd.includes("aea-interactive-design/issues/206") ||
  !skillsMd.includes("aea-interactive-design/issues/214") ||
  !skillsMd.includes("keep-learning-and-apply") ||
  !skillsMd.includes("freeze-first-generation") ||
  !skillsMd.includes("fail-closed-missing-db") ||
  !skillsMd.includes("probe-before-status-words") ||
  !skillsMd.includes("optional-mail-after-store") ||
  !skillsMd.includes("official-image-allowlist") ||
  !skillsMd.includes("staging-keep-tear-honesty") ||
  !skillsMd.includes("skills-matrix.html")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must link Café App #205–#212/#214 and skills-matrix.html");
}
if (!skillsMd.includes("New Bot") || !skillsMd.includes("CLEAN")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must note New Bot squash-merge when MRC CLEAN");
}
if (!/Café Fausse MRC/i.test(skillsMd) || !skillsMd.includes("COMMENT-only")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must note Café MRC COMMENT-only");
}
if (!/\bctos\b/i.test(skillsMd) || !skillsMd.includes("N/A")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must record ctos as N/A");
}
if (
  !skillsMd.includes("3DX Lab") ||
  !skillsMd.includes("3dx-lab-honesty") ||
  !skillsMd.includes("3dx-lab-infra-apply") ||
  !skillsMd.includes("3dx-lab-lab-vs-factory") ||
  !skillsMd.includes("3dx-lab/issues/7") ||
  !skillsMd.includes("3dx-lab/issues/8") ||
  !skillsMd.includes("3dx-lab/issues/9") ||
  !skillsMd.includes("3dx-lab/issues/10") ||
  !skillsMd.includes("3dx-lab/pull/11")
) {
  throw new Error("knowledge build: SKILL_MATRIX.md must link 3DX #7–#10 / PR #11 and created skill slugs");
}
if (!skillsMd.includes("Skill | Scope | Why?")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must use Skill | Scope | Why? | What columns");
}
if (!skillsMd.includes("sand-workflow")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must cite sand-workflow ids for the shared Grok skills");
}
if (!skillsMd.includes("Proposed / other-repo")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must keep Café candidates as proposed / other-repo");
}
if (!skillsMd.includes("Spec-phased engine slice")) {
  throw new Error("knowledge build: SKILL_MATRIX.md must list the spec-phased engine slice candidate");
}
for (const n of [50, 51, 52]) {
  if (!skillsMd.includes(`github.com/artofdream/zorg-dungeon/issues/${n}`)) {
    throw new Error(`knowledge build: SKILL_MATRIX.md must link issue #${n}`);
  }
}
const skillsHtml = markdownToHtml(skillsMd);
if (!skillsHtml.includes('class="mermaid"')) {
  throw new Error("knowledge build: SKILL_MATRIX.md produced no mermaid diagram");
}
if (!skillsHtml.includes("<table>")) {
  throw new Error("knowledge build: SKILL_MATRIX.md produced no matrix table");
}
writeFileSync(join(distDir, "skills.html"), pageShell({ title: "Skill matrix", current: "skills", content: skillsHtml }));

// 7c. Godot port learnings (plain English; ADR-0008 stays the decision record)
const godotLearnMd = readDoc("docs/LEARNINGS-godot.md");
if (!godotLearnMd.includes("0008-godot-port-milestone-1") || !godotLearnMd.includes("engine-parity-goldens") || !godotLearnMd.includes("adb-phone-test")) {
  throw new Error("knowledge build: LEARNINGS-godot.md must cite ADR-0008 and both Godot repo skills");
}
writeFileSync(join(distDir, "learnings-godot.html"), pageShell({ title: "Godot port learnings", current: "architecture", content: markdownToHtml(godotLearnMd) }));

// 8. Observability Page
const obsContent = `
<h1>Observability & Monitoring</h1>
<p class="lead">Built on the same architecture as <a href="https://aea.artof.link/grafana/">aea.artof.link/grafana/</a>, providing public read-only viewer dashboards and live system metrics.</p>

<div class="grid-cards">
  <div class="card">
    <h3>📈 Live Grafana Dashboard</h3>
    <p>Access the live monitoring interface directly under the subpath:</p>
    <a href="https://zorg.artof.link/grafana/" target="_blank" class="btn-external">Open zorg.artof.link/grafana/ ↗</a>
  </div>
  <div class="card">
    <h3>🔍 Metrics Collection</h3>
    <p><strong>Prometheus</strong> polls metrics from Node Exporter (CPU, Memory, Disk, I/O) and reverse proxy traffic stats with local TSDB persistence.</p>
  </div>
</div>

<h2>Architecture Overview</h2>
<pre><code>
                Internet (HTTPS)
                       │
       ┌───────────────┴───────────────┐
       │     Caddy (Auto TLS / Proxy)  │
       └───────┬───────────────┬───────┘
               │               │
      /*       │     /grafana/ │
       ┌───────▼───────┐       ┌───────▼───────┐
       │   Zorg Web    │       │    Grafana    │
       │   (Nginx/SPA) │       │   (Port 3000) │
       └───────────────┘       └───────▲───────┘
                                       │ Scrapes
                               ┌───────┴───────┐
                               │   Prometheus  │
                               └───────▲───────┘
                                       │ Scrapes
                               ┌───────┴───────┐
                               │ Node Exporter │
                               │ (Host Metrics)│
                               └───────────────┘
</code></pre>
`;
writeFileSync(join(distDir, "observability.html"), pageShell({ title: "Observability", current: "observability", content: obsContent }));

// 9. AEA Harness Page
const aeaContent = `
<h1>Adaptive Experience Architecture (AEA)</h1>
<p class="lead">The Plain-English Visual Guide to Harness Engineering applied to Zorg's Dungeon Maker. Canonical Reference: <a href="https://aea.artof.link" target="_blank">aea.artof.link</a>.</p>

<p>Same split as the architecture page: spec and docs are shared memory; <code>packages/engine</code> decides outcomes ([[NFR-1]]); <code>apps/web</code> is the Maker; this site explains.</p>
<div class="mermaid-wrap"><pre class="mermaid">flowchart LR
  spec["GAME_SPEC + docs"]
  engine["packages/engine"]
  maker["apps/web — Maker"]
  site["apps/knowledge — this site"]
  spec --> engine
  spec --> site
  engine --> maker
</pre></div>

<div class="alert alert-tip">
  <div class="alert-title">Core Philosophy</div>
  <p>"The engineers who thrive in the AI era are not the ones who write the most code. They are the ones who build the best environments for AI agents and human teams to stay honest."</p>
</div>

<div class="alert alert-note">
  <div class="alert-title">Keep Learning and Apply</div>
  <p><a href="https://gitlab.com/artof-group/adaptive-experience-architecture/-/work_items/434" target="_blank" rel="noreferrer">GitLab #434</a> (sponsor reports <a href="https://gitlab.com/artof-group/adaptive-experience-architecture/-/merge_requests/513" target="_blank" rel="noreferrer">!513</a> merged; #434 closed): <em>When the build teaches something, write it into the harness (skill, sensor, guide, matrix row, or ADR) before the next loop — so the next agent inherits it instead of rediscovering the failure.</em> Loop: historical pain → skill / matrix row / finding sensor. Complements Honesty and Knowledge First. Not Antifragility. Skill-matrix source: merged <a href="https://gitlab.com/artof-group/adaptive-experience-architecture/-/merge_requests/512" target="_blank" rel="noreferrer">!512</a>. Apply map: <a href="skills.html">skill matrix</a>. Principle: <strong>Documented on AEA main</strong>. Knowledge Pages: <span class="badge badge-unknown">Unknown</span> until AEA probes. GitLab sign-in from this agent is not a merge probe. Café App cites #434 and filed <a href="https://github.com/artofdream/aea-interactive-design/issues/214">#214</a> (<code>keep-learning-and-apply</code>); folds into <a href="https://github.com/artofdream/aea-interactive-design/issues/205">#205</a>. Café Knowledge cites #434 on <a href="https://github.com/artofdream/aea-interactive-design/issues/213">#213</a> / the matrix PR. logify <a href="https://github.com/artofdream/logify/issues/24">#24</a> / <a href="https://github.com/artofdream/logify/pull/25">PR #25</a> is <strong>Documented</strong> on logify main. 3DX <a href="https://github.com/artofdream/3dx-lab/issues/10">#10</a> / draft <a href="https://github.com/artofdream/3dx-lab/pull/11">PR #11</a> is Documented until probed. Also zorg <a href="https://github.com/artofdream/zorg-dungeon/issues/53">#53</a>. Café MRC is COMMENT-only. ctos is N/A.</p>
</div>

<h2>1. The Core Formula in Everyday Terms</h2>
<div class="card aea-formula">
  <p>Adaptive Experience = Shared Understanding + Domain Services + Outer Harness</p>
</div>

<div class="mermaid-wrap"><pre class="mermaid">flowchart TB
  player["Layer 1 — Player interacts&lt;br/&gt;Places rooms, casts spells, inspects solvability"]
  shared["Layer 2 — Shared Understanding&lt;br/&gt;Multi-agent team + committed docs, GAME_SPEC, Status Ledger"]
  domain["Layer 3 — Domain Services&lt;br/&gt;@zorg/engine decides — geometry, scheduler, fail-closed checks"]
  harness["Layer 4 — Outer Harness&lt;br/&gt;Governance gates + independent peer review, no self-approval"]
  player --> shared --> domain --> harness
</pre></div>

<h3>The Three Golden Rules</h3>
<ul>
  <li><strong>AI Interprets, Domain Services Decide:</strong> AI agents suggest room placements and spell tactics, but only <code>@zorg/engine</code>'s deterministic rules engine decides path validity, damage, and victory conditions.</li>
  <li><strong>Fail-Closed Availability:</strong> If solvability or layout verification cannot be proven, the engine reports unverified (<code>Unknown</code>) rather than claiming success. It is far better to fail closed than to promise an invalid dungeon.</li>
  <li><strong>No Self-Approval:</strong> The agent or human that writes code is never the one who signs off on pushing it to production. Every PR requires passing <code>ci</code> + <code>governance</code> checks and an independent review.</li>
</ul>

<h2>2. The 5 Concentric Floors (Why AI Apps Break)</h2>
<div class="mermaid-wrap"><pre class="mermaid">flowchart TB
  subgraph f05["05 Graph — agent team and governance"]
    subgraph f04["04 Loop — 1 issue, 1 branch, 1 PR"]
      subgraph f03["03 Harness — Vitest, pnpm, quality guards"]
        subgraph f02["02 Context — memory curator, 4 vaults"]
          f01["01 Prompt — the message&lt;br/&gt;One objective, pointers to AGENTS.md"]
        end
      end
    end
  end
  found["Foundation — Lightsail, Route 53, Docker, Prometheus and Grafana"]
  f05 -->|"built on"| found
</pre></div>
<p class="diagram-caption">Outer floors wrap inner ones: graph roles and independent review, then the 1-issue / 1-branch / 1-PR loop, then Vitest and pnpm guards, then the four memory vaults, then a single AGENTS.md-pointed prompt. The stack sits on the live host.</p>

<ul>
  <li><strong>The Dependency Law:</strong> If your multi-agent team keeps failing, don't blame the agents—check your memory filter. Bad input on Floor 2 ruins everything above it.</li>
  <li><strong>The Economic Law:</strong> Swapping the AI model (switching between Claude, Gemini, DeepSeek, or OpenAI) takes 1 afternoon. Rebuilding your 5-floor operational harness takes 3 months. The harness is your real intellectual property.</li>
</ul>

<h2>3. The "Second Brain": 4 Clean Memory Vaults</h2>
<div class="grid-cards">
  <div class="card">
    <h3>📖 1. Procedure Memory (Skills)</h3>
    <p>Step-by-step playbooks for repeatable workflows: build scripts, governance validation gates, and Docker launch commands. Which ones apply — and why they were chosen after the 2026-09 build — is on the <a href="skills.html">skill matrix</a>. That page is Keep Learning and Apply (<a href="https://gitlab.com/artof-group/adaptive-experience-architecture/-/work_items/434">#434</a>): each skill is an apply-artifact of historical pain.</p>
  </div>
  <div class="card">
    <h3>🚫 2. Correction Memory (Constraints)</h3>
    <p>Hard rules learned from past mistakes: <code>docs/FINDINGS.md</code> logs every miss (CF-NNN). Upon recurrence &ge; 2, an automated sensor in CI or tests is mandatory. That second-miss gate is Antifragility, not Keep Learning and Apply.</p>
  </div>
  <div class="card">
    <h3>🕸️ 3. Relationship Memory (Graph)</h3>
    <p>Bidirectional traceability linking <code>GAME_SPEC.md</code> requirement IDs (FR-xx) to engine code, Vitest suites, and <code>docs/STATUS_LEDGER.md</code> via <code>[[wikilinks]]</code>.</p>
  </div>
  <div class="card">
    <h3>📅 4. Daily Brief (Handoff)</h3>
    <p>A clean 1-page summary of exactly where the team left off: <code>docs/journal/YYYY-MM-DD.md</code> records shipped changes, probes, and pending decisions.</p>
  </div>
</div>

<h2>4. The Six Layers of the Outer Harness in Practice</h2>
<div class="grid-cards">
  <div class="card">
    <h3>1. Guides (The Rulebook)</h3>
    <p><code>AGENTS.md</code> and <code>GAME_SPEC.md</code> loaded before any agent writes code.</p>
  </div>
  <div class="card">
    <h3>2. Sensors (The Smoke Alarms)</h3>
    <p>Automated Vitest suites and 4 governance scripts catching regressions before production.</p>
  </div>
  <div class="card">
    <h3>3. The Loop (The Factory Line)</h3>
    <p>Disciplined workflow: 1 task → <code>agent/&lt;family&gt;/&lt;slug&gt;</code> branch → PR template.</p>
  </div>
  <div class="card">
    <h3>4. Memory (The Vault)</h3>
    <p>Honesty ledger, findings ledger, ADRs, and dev journal preserving institutional knowledge.</p>
  </div>
  <div class="card">
    <h3>5. Permissions (The Keycard)</h3>
    <p>Branch protection on <code>main</code>, IAM scoped credentials, and fail-closed checks.</p>
  </div>
  <div class="card">
    <h3>6. Observability (The Dashboard)</h3>
    <p>Real-time Prometheus + Grafana telemetry proving the entire system is healthy at <a href="https://zorg.artof.link/grafana/">zorg.artof.link/grafana/</a>.</p>
  </div>
</div>
`;
const aeaMermaidCount = (aeaContent.match(/<pre class="mermaid">/g) || []).length;
if (aeaMermaidCount < 3) {
  throw new Error(`knowledge build: AEA page expected at least 3 mermaid diagrams, found ${aeaMermaidCount}`);
}
if (/[┌┐└┘│─┬┴┼▼]/.test(aeaContent)) {
  throw new Error("knowledge build: AEA page still contains ASCII box-drawing diagrams");
}
if (!/Keep Learning and Apply/i.test(aeaContent)) {
  throw new Error("knowledge build: AEA page must name Keep Learning and Apply");
}
if (!aeaContent.includes("work_items/434")) {
  throw new Error("knowledge build: AEA page must cite AEA work item #434");
}
if (
  !aeaContent.includes("aea-interactive-design/issues/214") ||
  !aeaContent.includes("keep-learning-and-apply") ||
  !aeaContent.includes("aea-interactive-design/issues/213") ||
  !aeaContent.includes("Documented until probed") ||
  !aeaContent.includes("Documented on AEA main") ||
  !aeaContent.includes("artofdream/logify/pull/25") ||
  !aeaContent.includes("3dx-lab/pull/11")
) {
  throw new Error("knowledge build: AEA page must cite Café #214/#213, logify #25, 3DX #11, Documented on AEA main");
}
if (!aeaContent.includes("merge_requests/512") || !aeaContent.includes("merge_requests/513")) {
  throw new Error("knowledge build: AEA page must cite AEA !512 and !513");
}
writeFileSync(join(distDir, "aea.html"), pageShell({ title: "AEA Harness", current: "aea", content: aeaContent }));

// 10. CNAME for GitHub Pages
writeFileSync(join(distDir, "CNAME"), "knowledge.zorg.artof.link\n");

// 11. Copy stylesheet and sibling favicons
const knowledgeRoot = join(__dirname, "..");
copyFileSync(join(knowledgeRoot, "style.css"), join(distDir, "style.css"));
// How-to-play media (videos, captions, posters, screenshots)
cpSync(join(knowledgeRoot, "media"), join(distDir, "media"), { recursive: true });
for (const asset of ["favicon.svg", "favicon-32x32.png", "apple-touch-icon.png"]) {
  const src = join(knowledgeRoot, asset);
  if (!existsSync(src)) {
    throw new Error(`knowledge build: missing ${asset} at ${src}`);
  }
  copyFileSync(src, join(distDir, asset));
}

function extractMermaidFromHtml(html) {
  const blocks = [];
  const re = /<pre class="mermaid">([\s\S]*?)<\/pre>/g;
  let m;
  while ((m = re.exec(html))) {
    blocks.push(
      m[1]
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&amp;/g, "&")
        .trim(),
    );
  }
  return blocks;
}

for (const file of readdirSync(distDir).filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(join(distDir, file), "utf8");
  for (const [i, src] of extractMermaidFromHtml(html).entries()) {
    assertMermaidSafe(src, `${file} mermaid #${i + 1}`);
  }
}

// UX smoke: viewport-fit, lang=fr on FR companions, skip link
for (const file of readdirSync(distDir).filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(join(distDir, file), "utf8");
  if (!html.includes('name="viewport"') || !html.includes("viewport-fit=cover")) {
    throw new Error(`knowledge build: ${file} missing viewport-fit=cover`);
  }
  if (!html.includes('class="skip-link"') || !html.includes('href="#content"')) {
    throw new Error(`knowledge build: ${file} missing skip-to-content link`);
  }
  if (!html.includes('id="content"')) {
    throw new Error(`knowledge build: ${file} missing #content landmark`);
  }
}
for (const file of readdirSync(frDist).filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(join(frDist, file), "utf8");
  if (!html.includes('<html lang="fr">')) {
    throw new Error(`knowledge build: fr/${file} must set lang="fr"`);
  }
  if (!html.includes("viewport-fit=cover")) {
    throw new Error(`knowledge build: fr/${file} missing viewport-fit=cover`);
  }
  if (!html.includes('class="skip-link"') || !html.includes('href="#content"')) {
    throw new Error(`knowledge build: fr/${file} missing skip-to-content link`);
  }
}


// Archify same-origin aids (Documented — not Live). Sister: knowledge.cafe / ctos /archify/
const archifySrc = join(knowledgeRoot, "archify");
const archifyDist = join(distDir, "archify");
if (existsSync(archifySrc)) {
  mkdirSync(archifyDist, { recursive: true });
  for (const name of readdirSync(archifySrc)) {
    const src = join(archifySrc, name);
    const dest = join(archifyDist, name);
    if (existsSync(src) && !src.endsWith("/")) {
      // skip directories for now — flat folder only
    }
    copyFileSync(src, dest);
  }
  const idx = readFileSync(join(archifyDist, "index.html"), "utf8");
  if (!idx.includes("Documented") || !idx.includes("not Live")) {
    throw new Error("knowledge build: archify/index.html must declare Documented aid — not Live");
  }
  if (!existsSync(join(archifyDist, "zorg-knowledge-workflow.architecture.html"))) {
    throw new Error("knowledge build: missing archify architecture HTML");
  }
  if (!existsSync(join(archifyDist, "zorg-runtime.architecture.html")) || !idx.includes("zorg-runtime.architecture.html")) {
    throw new Error("knowledge build: missing or unlinked archify runtime map (zorg-runtime.architecture.html)");
  }
}

// Chronify same-origin rails (Documented — not Live). Sister: AEA / ctos /chronify/
const chronifySrc = join(knowledgeRoot, "chronify");
const chronifyDist = join(distDir, "chronify");
if (existsSync(chronifySrc)) {
  mkdirSync(chronifyDist, { recursive: true });
  for (const name of readdirSync(chronifySrc)) {
    const src = join(chronifySrc, name);
    const dest = join(chronifyDist, name);
    copyFileSync(src, dest);
  }
  const cidx = readFileSync(join(chronifyDist, "index.html"), "utf8");
  if (!/Documented/i.test(cidx)) {
    throw new Error("knowledge build: chronify/index.html must declare Documented aid — not Live");
  }
  if (!existsSync(join(chronifyDist, "zorg-evolution-rail.svg"))) {
    throw new Error("knowledge build: missing chronify rail SVG");
  }
}

console.log("✓ Knowledge website built successfully in apps/knowledge/dist/");
