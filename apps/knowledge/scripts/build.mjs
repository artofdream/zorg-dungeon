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
  // Paragraph and list state: hard-wrapped markdown lines join into one
  // paragraph / list item instead of one <p> per source line.
  let para = [];
  const listStack = []; // [{ type: "ul"|"ol", indent }]
  let liOpen = false;

  const flushPara = () => {
    if (para.length) html.push(`<p>${inlineFormat(para.join(" "))}</p>`);
    para = [];
  };
  const closeLi = () => {
    if (liOpen) html.push("</li>");
    liOpen = false;
  };
  const closeLists = (toDepth = 0) => {
    while (listStack.length > toDepth) {
      closeLi();
      html.push(`</${listStack.pop().type}>`);
      liOpen = listStack.length > 0; // parent <li> is still open
    }
  };
  const closeBlocks = () => {
    flushPara();
    closeLists(0);
    if (inTable) {
      html.push("</tbody></table></div>");
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code blocks (```mermaid renders client-side; other fences stay <pre><code>)
    if (line.trimStart().startsWith("```")) {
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
        closeBlocks();
        inCode = true;
        codeLang = line.trim().slice(3).trim();
      }
      continue;
    }

    if (inCode) {
      codeBuffer.push(line);
      continue;
    }

    // Tables
    if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
      const cells = line.trim().split("|").slice(1, -1).map(c => c.trim());
      if (cells.every(c => /^:?-+:?$/.test(c))) {
        // Table separator
        continue;
      }
      if (!inTable) {
        flushPara();
        closeLists(0);
        html.push('<div class="table-container"><table>');
        html.push("<thead><tr>" + cells.map(c => `<th>${inlineFormat(c)}</th>`).join("") + "</tr></thead><tbody>");
        inTable = true;
      } else {
        // Ledger rows get a stable anchor so FR/NFR badges land on their row.
        const rowId = /^(N?FR-\d+)$/.test(cells[0]) ? ` id="${cells[0].toLowerCase()}"` : "";
        html.push(`<tr${rowId}>` + cells.map(c => `<td>${inlineFormat(c)}</td>`).join("") + "</tr>");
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
        closeBlocks();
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

    // Blockquotes (consecutive > lines join into one quote)
    if (line.startsWith(">")) {
      closeBlocks();
      const quote = [line.replace(/^>\s?/, "")];
      while (i + 1 < lines.length && lines[i + 1].startsWith(">")) {
        i++;
        quote.push(lines[i].replace(/^>\s?/, ""));
      }
      html.push(`<blockquote><p>${inlineFormat(quote.join(" ").trim())}</p></blockquote>`);
      continue;
    }

    // Headers
    const heading = line.match(/^(#{1,4}) (.*)$/);
    if (heading) {
      closeBlocks();
      const level = heading[1].length;
      html.push(`<h${level}>${inlineFormat(heading[2])}</h${level}>`);
      continue;
    }

    // Horizontal rule
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      closeBlocks();
      html.push("<hr>");
      continue;
    }

    // Standalone images ![alt](src) -> lazy figure (HOW_TO_PLAY screenshots)
    const img = line.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (img) {
      closeBlocks();
      html.push(`<figure class="doc-figure"><img src="${escapeHtml(img[2])}" alt="${escapeHtml(img[1])}" loading="lazy" decoding="async"><figcaption>${escapeHtml(img[1])}</figcaption></figure>`);
      continue;
    }

    // Lists (- / * / 1.), nested by indentation
    const item = line.match(/^(\s*)([-*]|\d+[.)])\s+(.*)$/);
    if (item) {
      flushPara();
      const indent = item[1].replace(/\t/g, "  ").length;
      const type = /\d/.test(item[2]) ? "ol" : "ul";
      while (listStack.length && indent < listStack[listStack.length - 1].indent) closeLists(listStack.length - 1);
      const top = listStack[listStack.length - 1];
      if (!top || indent > top.indent) {
        html.push(type === "ol" ? `<ol start="${parseInt(item[2], 10) || 1}">` : "<ul>");
        listStack.push({ type, indent });
      } else {
        closeLi();
        if (top.type !== type) {
          html.push(`</${listStack.pop().type}>`);
          html.push(type === "ol" ? `<ol start="${parseInt(item[2], 10) || 1}">` : "<ul>");
          listStack.push({ type, indent });
        }
      }
      // Spec requirement bullets ("**FR-12** — …") get a stable anchor.
      const reqId = item[3].match(/^\*\*(N?FR-\d+)\*\*/);
      html.push(`<li${reqId ? ` id="${reqId[1].toLowerCase()}"` : ""}>${inlineFormat(item[3])}`);
      liOpen = true;
      continue;
    }

    // Empty lines end paragraphs; a list survives a blank line only if the
    // next non-blank line continues it (item or indented continuation).
    if (!line.trim()) {
      flushPara();
      if (listStack.length) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        const next = lines[j] ?? "";
        if (!/^(\s*)([-*]|\d+[.)])\s+/.test(next) && !/^\s{2,}\S/.test(next)) closeLists(0);
      }
      continue;
    }

    // Continuation of a list item (indented or lazy wrap)
    if (listStack.length && liOpen && (/^\s+\S/.test(line) || !para.length)) {
      html.push(" " + inlineFormat(line.trim()));
      continue;
    }

    // Paragraphs
    para.push(line.trim());
  }

  closeBlocks();
  if (inCode) {
    if (codeLang === "mermaid") {
      html.push(`<div class="mermaid-wrap"><pre class="mermaid">${escapeHtml(codeBuffer.join("\n"))}</pre></div>`);
    } else {
      html.push(`<pre><code>${escapeHtml(codeBuffer.join("\n"))}</code></pre>`);
    }
  }

  return html.join("\n");
}

const GITHUB_BLOB = "https://github.com/artofdream/zorg-dungeon/blob/main/";
// Repo docs that have a page on this site; everything else repo-relative
// links to GitHub so it never 404s here.
const DOC_PAGES = {
  "GAME_SPEC.md": "spec.html",
  "docs/STATUS_LEDGER.md": "honesty.html",
  "docs/FINDINGS.md": "findings.html",
  "AGENTS.md": "architecture.html",
  "docs/PLAYER_GUIDE.md": "guide.html",
  "docs/PLAYER_JOURNEYS.md": "journeys.html",
  "docs/LEARN.md": "learn.html",
  "docs/HOW_TO_PLAY.md": "how-to-play.html",
  "docs/SKILL_MATRIX.md": "skills.html",
  "docs/LEARNINGS-godot.md": "learnings-godot.html",
  "docs/godot-level-split.md": "godot-level-split.html",
};
function rewriteHref(url) {
  if (/^(https?:|mailto:|#)/.test(url) || /\.html(#|$)/.test(url) || url.endsWith("/")) return url;
  const [path, hash] = url.split("#");
  const clean = path.replace(/^(\.\.\/)+|^\.\//, "");
  const candidates = [clean, `docs/${clean}`];
  for (const c of candidates) if (DOC_PAGES[c]) return DOC_PAGES[c] + (hash ? `#${hash}` : "");
  return GITHUB_BLOB + clean + (hash ? `#${hash}` : "");
}

function inlineFormat(text) {
  let out = text;
  // Code spans — stashed so wikilinks / bold / badges never rewrite code
  const codes = [];
  out = out.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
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
      return `<a href="journal.html#${cleanTarget}" class="wikilink">${cleanLabel}</a>`;
    }
    if (/^\d{4}-/.test(cleanTarget)) {
      return `<a href="adr.html#${cleanTarget}" class="wikilink">${cleanLabel}</a>`;
    }
    if (cleanTarget === "contributing") {
      return `<a href="${GITHUB_BLOB}CONTRIBUTING.md" class="wikilink">${cleanLabel}</a>`;
    }
    return `<a href="${cleanTarget}.html" class="wikilink">${cleanLabel}</a>`;
  });
  // Markdown links [text](url) — repo-relative paths go to their page or GitHub
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    return `<a href="${rewriteHref(url)}">${label}</a>`;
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

  return out.replace(/\u0000(\d+)\u0000/g, (_, n) => codes[Number(n)]);
}

const MERMAID_SCRIPT = `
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
  `;

// ---------------------------------------------------------------------------
// Site map — five groups, one order for the menu, breadcrumbs, the landing
// page and prev/next. Page summaries reuse the wording the home cards already
// used; they describe the page, they never restate or change a rule.
// ---------------------------------------------------------------------------
const specSource = readDoc("GAME_SPEC.md");
function maxId(prefix) {
  const nums = [...specSource.matchAll(new RegExp(`\\*\\*${prefix}-(\\d+)\\b`, "g"))].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}
const SPEC_RANGE = `FR-1–${maxId("FR")} and NFR-1–${maxId("NFR")}`;

// Footer status line, computed from docs/STATUS_LEDGER.md so it never claims more than the ledger.
const LEDGER_FOOTER = (() => {
  const rows = [...readDoc("docs/STATUS_LEDGER.md").matchAll(/^\|\s*(N?FR-\d+)\s*\|\s*([^|]+?)\s*\|/gm)];
  if (!rows.length) throw new Error("knowledge build: no ledger rows for the footer status line");
  const counts = new Map();
  for (const [, , status] of rows) counts.set(status, (counts.get(status) ?? 0) + 1);
  const unknown = rows.filter(([, , st]) => st === "Unknown").map(([, id]) => id);
  const parts = [...counts].map(([st, n]) => `${n} ${st}`).join(", ");
  return `Requirement status from the <a href="__PREFIX__honesty.html">honesty ledger</a>: ${rows.length} requirements (FR-xx / NFR-xx) — ${parts}.` +
    (unknown.length ? ` Not yet verified: ${unknown.join(", ")}.` : "") +
    " Simulated means an automated test exists — not a live probe.";
})();

const SITE_GROUPS = [
  {
    id: "start", label: "Start here", fr: "Commencer",
    pages: [
      { id: "home", href: "index.html", label: "Home", fr: "Accueil" },
    ],
  },
  {
    id: "play", label: "How to play", fr: "Comment jouer",
    intro: "For players and parents. Watch a walkthrough, or read the short picture guide first.",
    pages: [
      { id: "howto", href: "how-to-play.html", frHref: "fr/how-to-play.html", label: "Video walkthroughs", fr: "Vidéos : comment jouer", icon: "🎬",
        summary: "Two captioned video walkthroughs — the web Maker and the Godot version — with screenshots and the rule IDs behind each step." },
      { id: "learn", href: "learn.html", frHref: "fr/learn.html", label: "Learn the rules", fr: "Apprendre les règles", icon: "🧒",
        summary: "Short sentences and pictures for a first-timer. Place rooms, start the fight, keep heroes off Zorg. Formal IDs stay in a grown-up note.",
        frSummary: "Des phrases courtes et des images pour une première partie. Les identifiants formels restent dans une note pour les grands." },
      { id: "guide", href: "guide.html", frHref: "fr/guide.html", label: "Player & builder guide", fr: "Guide du joueur", icon: "🧭",
        summary: "How to play: pick Difficulty, place rooms, start the fight. Rooms, heroes, spells, and what is still unavailable — with diagrams. If English disagrees with the spec, the spec wins.",
        frSummary: "Comment jouer, salles, héros et sorts, avec des schémas. Si le français et la spécification divergent, la spécification gagne." },
    ],
  },
  {
    id: "rules", label: "Rules & status", fr: "Règles et statut",
    intro: "The formal rulebook, and an honest record of what has actually been tested.",
    pages: [
      { id: "spec", href: "spec.html", label: "Game spec (formal rules)", fr: "Spécification (règles formelles)", icon: "📜",
        summary: `The formal rulebook: ${SPEC_RANGE}. This is the legal voice. A companion sentence never overrides it.` },
      { id: "honesty", href: "honesty.html", label: "Honesty ledger", fr: "Ledger d'honnêteté", icon: "⚖️",
        summary: "One row per requirement. Only five status words. Simulated means a test exists — not a live probe. A page is not proof." },
      { id: "findings", href: "findings.html", label: "Findings", fr: "Findings", icon: "🛡️",
        summary: "Misses between docs and code (CF-NNN). The second time the same miss happens, CI or a test must change." },
    ],
  },
  {
    id: "built", label: "How it's built", fr: "Comment c'est construit",
    intro: "For developers: how the code is split, why, and how it runs.",
    pages: [
      { id: "architecture", href: "architecture.html", label: "Architecture", icon: "🏗️",
        summary: "Monorepo split: engine vs Maker vs this knowledge site. Agent rules live in one file." },
      { id: "adr", href: "adr.html", label: "Decisions (ADRs)", fr: "Décisions (ADR)", icon: "🏛️",
        summary: "Architecture decision records, oldest first: why the engine is UI-free TypeScript, why the Maker is 2D first, how agents share memory, and later choices such as the level generator, French pages and the Godot port." },
      { id: "learnings-godot", href: "learnings-godot.html", label: "Godot port learnings", fr: "Leçons du portage Godot", icon: "🎮",
        summary: "Plain-English lessons from the Godot port. ADR-0008 stays the decision record." },
      { id: "godot-split", href: "godot-level-split.html", label: "Godot level screen split", fr: "Découpage de l'écran Godot", icon: "🧩",
        summary: "The plan for splitting the Godot level screen into smaller components, one pull request each, smallest risk first." },
      { id: "archify", href: "archify/", label: "Diagrams (Archify)", fr: "Schémas (Archify)", icon: "🗺️",
        summary: "Documented same-origin maps: the knowledge workflow and the runtime / Godot port. A readable aid, not Live." },
      { id: "observability", href: "observability.html", label: "Observability", icon: "📊",
        summary: "Host metrics on Prometheus and Grafana. A green dashboard is not a game-rule probe." },
    ],
  },
  {
    id: "project", label: "Project & process", fr: "Projet et méthode",
    intro: "For contributors and agents: the journal, how the work is checked, and the shared rules.",
    pages: [
      { id: "journal", href: "journal.html", label: "Dev journal", fr: "Journal", icon: "📓",
        summary: "Dated development notes, newest first." },
      { id: "chronify", href: "chronify/", label: "Timeline (Chronify)", fr: "Chronologie (Chronify)", icon: "🕰️",
        summary: "Documented evolution rail — a dated aid, not Live." },
      { id: "journeys", href: "journeys.html", frHref: "fr/journeys.html", label: "Persona journeys", fr: "Parcours personas", icon: "🚶",
        summary: "Five personas (kid, helper, campaign, practice, honesty) used as UX validation cases. Not new rules — the spec wins.",
        frSummary: "Cinq personas utilisés comme cas de validation UX. Pas de nouvelles règles — la spécification gagne." },
      { id: "skills", href: "skills.html", label: "Skill matrix", fr: "Matrice des skills", icon: "🧰",
        summary: "Which agent skills this repo uses and why. Umbrella: Keep Learning and Apply. A map, not a ledger promotion." },
      { id: "aea", href: "aea.html", label: "AEA harness", fr: "Harnais AEA", icon: "⚙️",
        summary: "Shared memory, fail-closed honesty, no self-merge, and Keep Learning and Apply — the same rules this repo uses." },
    ],
  },
];
const SITE_PAGES = SITE_GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g })));
if (!SITE_PAGES.some((p) => p.href === "skills.html")) {
  throw new Error("knowledge build: nav must include skills.html so the matrix stays findable");
}

// Pages written through writePage() feed the search index.
const SEARCH_DOCS = [];

function slugify(text) {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&[a-z#0-9]+;/g, " ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}
function stripTags(html) {
  return html
    .replace(/<pre class="mermaid">[\s\S]*?<\/pre>/g, " ")
    .replace(/<video[\s\S]*?<\/video>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// Give every heading a stable id (CF-NNN headings get "cf-nnn") and a
// hover anchor; return the headings for the on-page table of contents.
function addHeadingIds(html, { anchors = true } = {}) {
  const used = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const headings = [];
  const out = html.replace(/<h([1-4])>([\s\S]*?)<\/h\1>/g, (_, level, inner) => {
    const text = stripTags(inner);
    const cf = text.match(/^(CF-\d+)\b/);
    let base = cf ? cf[1].toLowerCase() : slugify(text);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    headings.push({ level: Number(level), id, text });
    return `<h${level} id="${id}">${inner}${anchors ? `<a class="heading-anchor" href="#${id}" aria-label="Link to this section">#</a>` : ""}</h${level}>`;
  });
  return { html: out, headings };
}

function pageShell({ title, current, content, lang = "en", localeAlt = null, footerExtra = "", path = null }) {
  const fr = lang === "fr";
  const prefix = fr ? "../" : "";
  const t = (en, frText) => (fr && frText ? frText : en);
  const hrefFor = (page) => (fr && page.frHref ? page.frHref.replace(/^fr\//, "") : `${prefix}${page.href}`);
  const here = SITE_PAGES.find((p) => p.id === current) ?? SITE_PAGES[0];

  // Content: heading ids, plain-English summary under the title, on-page TOC.
  const processed = addHeadingIds(content, { anchors: current !== "home" });
  let body = processed.html;
  const summary = fr ? here.frSummary : here.summary;
  const h1s = processed.headings.filter((h) => h.level === 1);
  const tocItems = h1s.length > 1 ? h1s.slice(1) : processed.headings.filter((h) => h.level === 2);
  const toc =
    current !== "home" && tocItems.length >= 3
      ? `<details class="toc" open><summary>${t("On this page", "Sur cette page")} <span class="toc-count">${tocItems.length}</span></summary><ol>${tocItems
          .map((h) => `<li><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
          .join("")}</ol></details>`
      : "";
  const intro = (summary && current !== "home" ? `<p class="page-summary">${summary}</p>` : "") + toc;
  if (intro) {
    body = /<\/h1>/.test(body) ? body.replace(/<\/h1>/, `</h1>\n${intro}`) : intro + body;
  }
  if (path) SEARCH_DOCS.push({ path, title, lang, html: body });

  const navList = (cls) => `<nav class="${cls}" aria-label="${t("Knowledge navigation", "Navigation")}">
${SITE_GROUPS.map(
  (g) => `<div class="nav-group${g.pages.some((p) => p.id === current) ? " has-current" : ""}">
  <p class="nav-group-title">${t(g.label, g.fr)}</p>
  <ul>${g.pages
    .map(
      (p) =>
        `<li><a href="${hrefFor(p)}"${p.id === current ? ' class="is-current" aria-current="page"' : ""}>${escapeHtml(t(p.label, p.frHref ? p.fr : null))}</a></li>`,
    )
    .join("")}</ul>
</div>`,
).join("\n")}
</nav>`;
  const search = (idSuffix) => `<form class="site-search" data-search role="search" action="${prefix}index.html" onsubmit="return false">
  <label class="visually-hidden" for="search-${idSuffix}">${t("Search the knowledge site", "Rechercher")}</label>
  <input id="search-${idSuffix}" type="search" placeholder="${t("Search pages, rules, FR-12…", "Rechercher…")}" autocomplete="off" spellcheck="false">
  <ul class="search-results" hidden></ul>
</form>`;
  const locale = localeAlt
    ? `<div class="locale-switcher" role="group" aria-label="${t("Language", "Langue")}"><a href="${localeAlt.en}" lang="en" class="${!fr ? "is-current" : ""}">EN</a><a href="${localeAlt.fr}" lang="fr" class="${fr ? "is-current" : ""}">FR</a></div>`
    : "";
  const playLink = `<a href="https://zorg.artof.link" target="_blank" rel="noreferrer" class="btn-external btn-play" title="${t("Opens zorg.artof.link — needs a login", "Ouvre zorg.artof.link — connexion requise")}">${t("Play", "Jouer")} ↗</a>`;

  const crumbs =
    current === "home"
      ? ""
      : `<nav class="breadcrumb" aria-label="${t("Breadcrumb", "Fil d'Ariane")}"><a href="${prefix}index.html">${t("Home", "Accueil")}</a><span aria-hidden="true">›</span><a href="${prefix}index.html#${here.group.id}">${t(here.group.label, here.group.fr)}</a><span aria-hidden="true">›</span><span aria-current="page">${escapeHtml(title)}</span></nav>`;

  const idx = SITE_PAGES.indexOf(here);
  const prev = idx > 0 ? SITE_PAGES[idx - 1] : null;
  const next = idx >= 0 && idx < SITE_PAGES.length - 1 ? SITE_PAGES[idx + 1] : null;
  const pager = `<nav class="pager" aria-label="${t("Previous and next page", "Page précédente et suivante")}">${
    prev ? `<a class="pager-prev" href="${hrefFor(prev)}"><span>← ${t("Previous", "Précédent")}</span><strong>${escapeHtml(t(prev.label, prev.frHref ? prev.fr : null))}</strong></a>` : "<span></span>"
  }${next ? `<a class="pager-next" href="${hrefFor(next)}"><span>${t("Next", "Suivant")} →</span><strong>${escapeHtml(t(next.label, next.frHref ? next.fr : null))}</strong></a>` : ""}</nav>`;

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${title} — Zorg's Dungeon Knowledge</title>
  <meta name="description" content="${escapeHtml(stripTags(summary || "Plain-English guide, formal rules and honesty ledger for Zorg's Dungeon Maker."))}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon-32x32.png" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
  <link rel="stylesheet" href="${prefix}style.css">
  <script type="module">${MERMAID_SCRIPT}</script>
</head>
<body class="is-wide page-${current}" data-prefix="${prefix}">
  <a class="skip-link" href="#content">${t("Skip to content", "Aller au contenu")}</a>
  <header class="site-header">
    <a class="brand" href="${prefix}index.html">
      <img class="brand-badge" src="/favicon.svg" width="32" height="32" alt="">
      <span class="brand-text"><span class="eyebrow">Zorg's Dungeon Maker</span><span class="sub">${t("Knowledge — guide, rules &amp; status", "Connaissances — guide, règles et statut")}</span></span>
    </a>
    <div class="header-search">${search("top")}</div>
    <div class="header-actions">${locale}${playLink}</div>
    <details class="mobile-menu">
      <summary><span class="menu-icon" aria-hidden="true">☰</span> ${t("Menu", "Menu")}</summary>
      <div class="mobile-menu-panel">
        ${search("menu")}
        ${locale}
        ${navList("site-nav")}
      </div>
    </details>
  </header>
  <div class="layout">
    <aside class="sidebar">${navList("site-nav")}</aside>
    <main id="content">
      ${crumbs}
      ${body}
      ${current === "home" ? "" : pager}
    </main>
  </div>
  <footer>
    <p class="footer-links"><a href="https://zorg.artof.link" target="_blank" rel="noreferrer">${t("Play Maker", "Jouer")} ↗</a> ${t("(login required)", "(connexion requise)")} · <a href="https://zorg.artof.link/grafana/" target="_blank" rel="noreferrer">Grafana ↗</a> · <a href="https://github.com/artofdream/zorg-dungeon" target="_blank" rel="noreferrer">GitHub ↗</a></p>
    <p>Zorg's Dungeon Maker Knowledge Map · Built on the <a href="https://architecture.artof.link">Adaptive Experience Architecture (AEA)</a> framework.</p>
    <p>${LEDGER_FOOTER.replace("__PREFIX__", prefix)}</p>${footerExtra ? `
    <p class="footer-credits">${footerExtra}</p>` : ""}
  </footer>
  <script>${SITE_SCRIPT}</script>
</body>
</html>`;
}

// Search (lazy-loads search-index.json) + collapse the TOC on small screens.
const SITE_SCRIPT = `
(() => {
  const prefix = document.body.dataset.prefix || "";
  let index = null;
  const load = async () => index || (index = await (await fetch(prefix + "search-index.json")).json());
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  for (const form of document.querySelectorAll("[data-search]")) {
    const input = form.querySelector("input");
    const out = form.querySelector(".search-results");
    const run = async () => {
      const q = input.value.trim().toLowerCase();
      if (q.length < 2) { out.hidden = true; out.innerHTML = ""; return; }
      let data;
      try { data = await load(); } catch { out.innerHTML = "<li class=\\"search-empty\\">Search is unavailable offline.</li>"; out.hidden = false; return; }
      const terms = q.split(/\\s+/);
      const hits = [];
      for (const e of data) {
        const t = e.t.toLowerCase(), h = e.h.toLowerCase(), x = e.x.toLowerCase();
        let s = 0, ok = true;
        for (const w of terms) {
          if (!(t.includes(w) || h.includes(w) || x.includes(w))) { ok = false; break; }
          if (h === w || h.startsWith(w + " ")) s += 10;
          if (h.includes(w)) s += 5;
          if (t.includes(w)) s += 3;
          if (x.includes(w)) s += 1;
        }
        if (ok) hits.push([s, e]);
      }
      hits.sort((a, b) => b[0] - a[0]);
      out.innerHTML = hits.length
        ? hits.slice(0, 12).map(([, e]) => '<li><a href="' + prefix + e.u + '"><strong>' + esc(e.h || e.t) + "</strong><span>" + esc(e.h ? e.t : "") + "</span></a></li>").join("")
        : '<li class="search-empty">No results for “' + esc(q) + '”</li>';
      out.hidden = false;
    };
    input.addEventListener("input", run);
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") { input.value = ""; out.hidden = true; }
      if (ev.key === "Enter") { const a = out.querySelector("a"); if (a) location.href = a.href; }
    });
    document.addEventListener("click", (ev) => { if (!form.contains(ev.target)) out.hidden = true; });
  }
  if (matchMedia("(max-width: 1023px)").matches) {
    for (const d of document.querySelectorAll("details.toc")) d.removeAttribute("open");
  }
})();
`;

function writePage(relPath, opts) {
  writeFileSync(join(distDir, relPath), pageShell({ ...opts, path: relPath }));
}

// 1. Home Page — landing: what this is, where to start, then the five groups.
function homeCard(page, extra = "") {
  return `  <a class="card card-link" href="${page.href}"${page.href.startsWith("http") ? ' target="_blank" rel="noreferrer"' : ""}>
    <h3><span aria-hidden="true">${page.icon ?? ""}</span> ${escapeHtml(page.label)}</h3>
    <p>${page.summary}</p>${extra}
  </a>`;
}
const playMakerCard = {
  href: "https://zorg.artof.link", icon: "▶️", label: "Play Maker ↗",
  summary: "Play the game in your browser. Pick a level from the campaign (you can filter by difficulty), place its rooms, then press Start fight and watch the heroes try to reach Zorg. The game site asks for a login.",
};
const homeGroups = SITE_GROUPS.filter((g) => g.id !== "start")
  .map((g) => {
    const cards = g.pages.map((p) => {
      if (p.id === "skills") {
        return homeCard(p, `
    <p class="card-note">GitLab #434 is the stable formal principle. Café App #214 and Knowledge #213 cite it. Documented until probed.</p>`);
      }
      if (p.frHref) {
        return homeCard(p).replace("</a>", "") + `<span class="card-alt">Also in <span lang="fr">français</span> (EN/FR switch on the page)</span>\n  </a>`;
      }
      return homeCard(p);
    });
    if (g.id === "play") cards.push(homeCard(playMakerCard));
    return `<section class="home-group" id="${g.id}" aria-labelledby="${g.id}-title">
  <h2 id="${g.id}-title">${escapeHtml(g.label)}</h2>
  <p class="group-intro">${g.intro}</p>
  <div class="grid-cards">
${cards.join("\n")}
  </div>
</section>`;
  })
  .join("\n");

const homeContent = `
<div class="home-hero">
<h1>Zorg's Dungeon Maker</h1>
<p class="lead">You place the rooms a level gives you. Scripted heroes then try to reach Zorg. This site is the plain-English guide, the formal rules, and the honesty ledger — not a claim that every rule is proven live.</p>
<div class="start-actions">
  <a class="btn-primary" href="how-to-play.html">🎬 Watch how to play</a>
  <a class="btn-secondary" href="learn.html">🧒 Learn the rules</a>
  <a class="btn-secondary" href="https://zorg.artof.link" target="_blank" rel="noreferrer">▶️ Play at zorg.artof.link ↗</a>
</div>
<p class="login-note">🔒 The game at zorg.artof.link asks for a login (username and password) before it opens. This knowledge site is open to everyone.</p>
</div>

<div class="start-paths" aria-label="Where to start">
  <div class="start-path"><strong>New player?</strong> <a href="how-to-play.html">Video walkthroughs</a> → <a href="learn.html">Learn the rules</a> → <a href="guide.html">Player &amp; builder guide</a></div>
  <div class="start-path"><strong>Checking a rule?</strong> <a href="spec.html">Game spec</a> is the legal voice; <a href="honesty.html">Honesty ledger</a> says what is tested.</div>
  <div class="start-path"><strong>Working on the code?</strong> <a href="architecture.html">Architecture</a> → <a href="adr.html">Decisions</a> → <a href="journal.html">Dev journal</a></div>
</div>

${homeGroups}
`;
if (!homeContent.includes("skills.html")) {
  throw new Error("knowledge build: home page must link the skill matrix");
}
if (!homeContent.includes("#214") || !homeContent.includes("#213") || !homeContent.includes("Documented until probed")) {
  throw new Error("knowledge build: home Skills card must cite Café App #214 / Knowledge #213 as Documented until probed");
}
writePage("index.html", { title: "Home", current: "home", content: homeContent });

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
writePage("guide.html", {
  title: "Player & builder guide",
  current: "guide",
  content: guideHtml,
  localeAlt: { en: "guide.html", fr: "fr/guide.html" },
});

// 1b1. How to play — video walkthroughs (companion — GAME_SPEC remains the legal voice)
const howToMd = readDoc("docs/HOW_TO_PLAY.md");
if (!howToMd.trim()) {
  throw new Error("knowledge build: missing docs/HOW_TO_PLAY.md");
}
const howToVideos = {
  web: { file: "guide-web-en", short: "Web Maker", length: "5:14", label: "How to play — web Maker (captioned walkthrough)" },
  godot: { file: "guide-godot-en", short: "Godot version", length: "6:03", label: "How to play — Godot version (captioned walkthrough)" },
};
// Both players live once, in the "Video walkthroughs" section near the top
// (::videos web godot); later sections link back instead of embedding again.
if (!/^## Video walkthroughs$/m.test(howToMd)) {
  throw new Error("knowledge build: HOW_TO_PLAY.md must keep a '## Video walkthroughs' section");
}
const videosLine = howToMd.match(/^::videos ([\w ]+)$/m);
for (const key of Object.keys(howToVideos)) {
  if (!videosLine || !videosLine[1].split(/\s+/).includes(key)) {
    throw new Error(`knowledge build: HOW_TO_PLAY.md must embed ${key} in the ::videos line`);
  }
}
if (/^::video /m.test(howToMd)) {
  throw new Error("knowledge build: HOW_TO_PLAY.md embeds a video twice — link back to #video-walkthroughs instead");
}
for (const id of ["FR-5", "FR-31", "NFR-1"]) {
  if (!howToMd.includes(`[[${id}]]`)) {
    throw new Error(`knowledge build: HOW_TO_PLAY.md must cite [[${id}]]`);
  }
}
const howToMediaSrc = join(__dirname, "..", "media", "how-to-play");
let howToHtml = markdownToHtml(howToMd.replace(/^::videos ([\w ]+)$/m, "HOWTOVIDEOS"));
const videoFigures = [];
for (const key of videosLine[1].split(/\s+/)) {
  const v = howToVideos[key];
  if (!v) throw new Error(`knowledge build: unknown video "${key}" in HOW_TO_PLAY.md`);
  for (const ext of [".mp4", ".vtt", "-poster.jpg"]) {
    if (!existsSync(join(howToMediaSrc, v.file + ext))) {
      throw new Error(`knowledge build: missing media/how-to-play/${v.file}${ext}`);
    }
  }
  videoFigures.push(`<figure class="doc-video" id="video-${key}"><video controls preload="metadata" playsinline poster="media/how-to-play/${v.file}-poster.jpg" aria-label="${escapeHtml(v.label)}">
  <source src="media/how-to-play/${v.file}.mp4" type="video/mp4">
  <track kind="captions" srclang="en" label="English" src="media/how-to-play/${v.file}.vtt" default>
  <p>Your browser cannot play this video. <a href="media/how-to-play/${v.file}.mp4">Download the MP4</a>.</p>
</video><figcaption><strong>${escapeHtml(v.short)} (${v.length})</strong> · <a href="media/how-to-play/${v.file}.mp4">MP4</a> · <a href="media/how-to-play/${v.file}.vtt">captions</a></figcaption></figure>`);
}
howToHtml = howToHtml.replace("<p>HOWTOVIDEOS</p>", `<div class="video-grid">\n${videoFigures.join("\n")}\n</div>`);
if (/HOWTOVIDEO/.test(howToHtml)) {
  throw new Error("knowledge build: HOW_TO_PLAY.md video placeholder not replaced");
}
for (const m of howToHtml.matchAll(/src="(media\/how-to-play\/[^"]+)"/g)) {
  if (!existsSync(join(__dirname, "..", m[1]))) {
    throw new Error(`knowledge build: HOW_TO_PLAY.md references missing ${m[1]}`);
  }
}
writePage("how-to-play.html", {
  title: "How to play (videos)",
  current: "howto",
  content: howToHtml,
  localeAlt: { en: "how-to-play.html", fr: "fr/how-to-play.html" },
  footerExtra: "Video credits · Voice: Piper text-to-speech, en_GB cori (public domain) · Music: generated synth pad · Footage: this repo's own builds (CC0 game art).",
});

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
writePage("learn.html", {
  title: "Learn the rules",
  current: "learn",
  content: learnHtml,
  localeAlt: { en: "learn.html", fr: "fr/learn.html" },
});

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
writePage("journeys.html", {
    title: "Persona journeys",
    current: "journeys",
    content: journeysHtml,
    localeAlt: { en: "journeys.html", fr: "fr/journeys.html" },
});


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
  // From fr/*.html, every root page needs ../ except the FR twins (guide, learn, journeys, how-to-play).
  return html.replace(/href="(?!https?:|#|\.\.\/|\/)([^"]+?\.html)(#[^"]*)?"/g, (m, page, hash = "") =>
    ["guide.html", "learn.html", "journeys.html", "how-to-play.html"].includes(page) ? m : `href="../${page}${hash}"`,
  );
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
writePage("fr/guide.html", {
    title: "Guide du joueur",
    current: "guide",
    content: frGuideHtml,
    lang: "fr",
    localeAlt: { en: "../guide.html", fr: "guide.html" },
});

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
writePage("fr/learn.html", {
    title: "Apprendre les règles",
    current: "learn",
    content: frLearnHtml,
    lang: "fr",
    localeAlt: { en: "../learn.html", fr: "learn.html" },
});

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
writePage("fr/journeys.html", {
    title: "Parcours personas",
    current: "journeys",
    content: frJourneysHtml,
    lang: "fr",
    localeAlt: { en: "../journeys.html", fr: "journeys.html" },
});

// 1d1. French How to play — video walkthroughs with French narration + captions (companion)
const frHowToMd = readDoc("docs/fr/HOW_TO_PLAY.md");
assertFrCompanion(frHowToMd, "docs/fr/HOW_TO_PLAY.md");
if (!/^## Vidéos$/m.test(frHowToMd)) {
  throw new Error("knowledge build: docs/fr/HOW_TO_PLAY.md must keep a '## Vidéos' section");
}
const frVideosLine = frHowToMd.match(/^::videos ([\w ]+)$/m);
const frHowToVideos = {
  web: { file: "guide-web-fr", short: "Maker web", length: "5:14", label: "Comment jouer — Maker web (vidéo sous-titrée en français)" },
  godot: { file: "guide-godot-fr", short: "Version Godot", length: "6:03", label: "Comment jouer — version Godot (vidéo sous-titrée en français)" },
};
for (const key of Object.keys(frHowToVideos)) {
  if (!frVideosLine || !frVideosLine[1].split(/\s+/).includes(key)) {
    throw new Error(`knowledge build: docs/fr/HOW_TO_PLAY.md must embed ${key} in the ::videos line`);
  }
}
if (/^::video /m.test(frHowToMd)) {
  throw new Error("knowledge build: docs/fr/HOW_TO_PLAY.md embeds a video twice — link back to #videos instead");
}
for (const id of ["FR-5", "FR-31", "NFR-1"]) {
  if (!frHowToMd.includes(`[[${id}]]`)) {
    throw new Error(`knowledge build: docs/fr/HOW_TO_PLAY.md must cite [[${id}]]`);
  }
}
if (!/SIWIS/.test(frHowToMd)) {
  throw new Error("knowledge build: docs/fr/HOW_TO_PLAY.md must credit SIWIS / University of Edinburgh");
}
let frHowToHtml = markdownToHtml(frHowToMd.replace(/^::videos ([\w ]+)$/m, "HOWTOVIDEOS"));
const frVideoFigures = [];
for (const key of frVideosLine[1].split(/\s+/)) {
  const v = frHowToVideos[key];
  if (!v) throw new Error(`knowledge build: unknown video "${key}" in docs/fr/HOW_TO_PLAY.md`);
  for (const ext of [".mp4", ".vtt", "-poster.jpg"]) {
    if (!existsSync(join(howToMediaSrc, v.file + ext))) {
      throw new Error(`knowledge build: missing media/how-to-play/${v.file}${ext}`);
    }
  }
  frVideoFigures.push(`<figure class="doc-video" id="video-${key}"><video controls preload="metadata" playsinline poster="../media/how-to-play/${v.file}-poster.jpg" aria-label="${escapeHtml(v.label)}">
  <source src="../media/how-to-play/${v.file}.mp4" type="video/mp4">
  <track kind="captions" srclang="fr" label="Français" src="../media/how-to-play/${v.file}.vtt" default>
  <p>Votre navigateur ne peut pas lire cette vidéo. <a href="../media/how-to-play/${v.file}.mp4">Télécharger le MP4</a>.</p>
</video><figcaption><strong>${escapeHtml(v.short)} (${escapeHtml(v.length)})</strong> · <a href="../media/how-to-play/${v.file}.mp4">MP4</a> · <a href="../media/how-to-play/${v.file}.vtt">sous-titres</a></figcaption></figure>`);
}
frHowToHtml = frHowToHtml.replace("<p>HOWTOVIDEOS</p>", `<div class="video-grid">\n${frVideoFigures.join("\n")}\n</div>`);
if (/HOWTOVIDEO/.test(frHowToHtml)) {
  throw new Error("knowledge build: docs/fr/HOW_TO_PLAY.md video placeholder not replaced");
}
frHowToHtml = frInlineFix(frHowToHtml).replace(/src="media\//g, 'src="../media/');
for (const m of frHowToHtml.matchAll(/src="\.\.\/(media\/how-to-play\/[^"]+)"/g)) {
  if (!existsSync(join(__dirname, "..", m[1]))) {
    throw new Error(`knowledge build: docs/fr/HOW_TO_PLAY.md references missing ${m[1]}`);
  }
}
writePage("fr/how-to-play.html", {
  title: "Comment jouer (vidéos)",
  current: "howto",
  content: frHowToHtml,
  lang: "fr",
  localeAlt: { en: "../how-to-play.html", fr: "how-to-play.html" },
  footerExtra: "Crédits vidéo · Voix : synthèse vocale Piper, fr_FR siwis (CC BY 4.0, SIWIS / University of Edinburgh) · Musique : nappe de synthé générée · Images : builds de ce dépôt (graphismes CC0).",
});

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
writePage("spec.html", { title: "Rules & Specification", current: "spec", content: specHtml });

// 3. Honesty Ledger Page
const ledgerMd = readDoc("docs/STATUS_LEDGER.md");
writePage("honesty.html", { title: "Honesty Ledger", current: "honesty", content: markdownToHtml(ledgerMd) });

// 4. Findings Page
const findingsMd = readDoc("docs/FINDINGS.md");
writePage("findings.html", { title: "Findings Ledger", current: "findings", content: markdownToHtml(findingsMd) });

// 5. ADR Page
const adrDir = join(repoRoot, "docs/adr");
const adrSections = [];
for (const file of readdirSync(adrDir).sort()) {
  if (file.endsWith(".md") && file !== "TEMPLATE.md") {
    adrSections.push(`<section class="doc-section" id="${file.replace(/\.md$/, "")}">${markdownToHtml(readDoc(join("docs/adr", file)))}</section>`);
  }
}
writePage("adr.html", { title: "Architecture Decisions", current: "adr", content: markdownToHtml("# Architecture Decision Records (ADR)") + adrSections.join("\n<hr>\n") });

// 6. Journal Page
const journalDir = join(repoRoot, "docs/journal");
const journalSections = [];
for (const file of readdirSync(journalDir).sort().reverse()) {
  if (file.endsWith(".md") && file !== "README.md") {
    const day = file.replace(/\.md$/, "");
    let dayMd = readDoc(join("docs/journal", file));
    // Entries without their own "# date" title get one so the page TOC lists every day.
    if (!/^\s*# /.test(dayMd)) dayMd = `# ${day}\n\n${dayMd}`;
    // GitHub needs repo-relative images; journal.html sits at the site root.
    // Store one copy in apps/knowledge/media/journal and serve that copy.
    dayMd = dayMd.replace(
      /(!\[[^\]]*\]\()\.\.\/\.\.\/apps\/knowledge\/media\/journal\/([^)\s]+)\)/g,
      (whole, prefix, name) => {
        if (name.includes("/") || name.includes("..") ||
            !existsSync(join(repoRoot, "apps/knowledge/media/journal", name))) {
          throw new Error("knowledge build: docs/journal/" + file + " references missing image " + name);
        }
        return prefix + "media/journal/" + name + ")";
      },
    );
    journalSections.push(`<section class="doc-section" id="${day}">${markdownToHtml(dayMd)}</section>`);
  }
}
writePage("journal.html", { title: "Dev Journal", current: "journal", content: markdownToHtml("# Development Journal (Second Brain)") + journalSections.join("\n<hr>\n") });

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
writePage("architecture.html", { title: "Architecture & Agent Framework", current: "architecture", content: architectureHtml });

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
writePage("skills.html", { title: "Skill matrix", current: "skills", content: skillsHtml });

// 7c. Godot port learnings (plain English; ADR-0008 stays the decision record)
const godotLearnMd = readDoc("docs/LEARNINGS-godot.md");
if (!godotLearnMd.includes("0008-godot-port-milestone-1") || !godotLearnMd.includes("engine-parity-goldens") || !godotLearnMd.includes("adb-phone-test")) {
  throw new Error("knowledge build: LEARNINGS-godot.md must cite ADR-0008 and both Godot repo skills");
}
writePage("learnings-godot.html", { title: "Godot port learnings", current: "learnings-godot", content: markdownToHtml(godotLearnMd) });

// 7d. Godot level-screen split plan (linked from the journal and Godot learnings)
const godotSplitMd = readDoc("docs/godot-level-split.md");
if (!godotSplitMd.trim()) {
  throw new Error("knowledge build: missing docs/godot-level-split.md");
}
writePage("godot-level-split.html", { title: "Godot level screen split", current: "godot-split", content: markdownToHtml(godotSplitMd) });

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
writePage("observability.html", { title: "Observability", current: "observability", content: obsContent });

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
writePage("aea.html", { title: "AEA Harness", current: "aea", content: aeaContent });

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

// Search index: one entry per page section (h1–h3) plus one per spec requirement.
{
  const entries = [];
  for (const doc of SEARCH_DOCS) {
    const label = doc.lang === "fr" ? `${doc.title} (FR)` : doc.title;
    const parts = doc.html.split(/(?=<h[1-3] id=")/);
    for (const part of parts) {
      const hm = part.match(/^<h([1-3]) id="([^"]+)">([\s\S]*?)<\/h\1>/);
      const heading = hm ? stripTags(hm[3].replace(/<a class="heading-anchor"[\s\S]*?<\/a>/, "")) : "";
      const text = stripTags(hm ? part.slice(hm[0].length) : part).slice(0, 700);
      if (!heading && !text) continue;
      entries.push({ u: hm ? `${doc.path}#${hm[2]}` : doc.path, t: label, h: heading === doc.title ? "" : heading, x: text });
    }
    if (doc.path === "spec.html") {
      for (const m of doc.html.matchAll(/<li id="(n?fr-\d+)">([\s\S]*?)<\/li>/g)) {
        entries.push({ u: `spec.html#${m[1]}`, t: label, h: m[1].toUpperCase(), x: stripTags(m[2]).slice(0, 400) });
      }
    }
  }
  writeFileSync(join(distDir, "search-index.json"), JSON.stringify(entries));
  if (entries.length < 50) throw new Error("knowledge build: search index looks empty");
}

// Internal links and anchors must resolve (FR/NFR badges land on their ledger row).
{
  const { checkLinks } = await import("./check-links.mjs");
  const report = checkLinks(distDir);
  if (report.broken.length || report.missingAnchors.length) {
    for (const b of [...report.broken, ...report.missingAnchors].slice(0, 40)) console.error(`  ${b}`);
    throw new Error(`knowledge build: ${report.broken.length} broken links, ${report.missingAnchors.length} missing anchors`);
  }
  console.log(`✓ links: ${report.pages} pages, ${report.links} internal links, 0 broken, 0 missing anchors`);
}

console.log("✓ Knowledge website built successfully in apps/knowledge/dist/");
