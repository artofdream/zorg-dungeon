// Internal link + anchor checker for the built knowledge site.
// Usage: node apps/knowledge/scripts/check-links.mjs [distDir]
// Also imported by build.mjs, which fails the build on any miss.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

export function checkLinks(distDir) {
  const root = resolve(distDir);
  const files = [];
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".html")) files.push(p);
    }
  })(root);
  const ids = new Map();
  for (const f of files) {
    ids.set(f, new Set([...readFileSync(f, "utf8").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  const broken = [];
  const missingAnchors = [];
  let links = 0;
  for (const f of files) {
    const html = readFileSync(f, "utf8")
      .replace(/<pre class="mermaid">[\s\S]*?<\/pre>/g, "")
      .replace(/<script[\s\S]*?<\/script>/g, "");
    const rel = relative(root, f);
    for (const m of html.matchAll(/<a\s[^>]*href="([^"]+)"/g)) {
      const href = m[1];
      if (/^(https?:|mailto:)/.test(href)) continue;
      links++;
      const [path, hash] = href.split("#");
      let target = path ? (path.startsWith("/") ? join(root, path) : resolve(dirname(f), path)) : f;
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, "index.html");
      if (!existsSync(target)) {
        broken.push(`${rel} -> ${href}`);
        continue;
      }
      if (hash && target.endsWith(".html") && !ids.get(target)?.has(hash)) missingAnchors.push(`${rel} -> ${href} (no #${hash})`);
    }
  }
  return { pages: files.length, links, broken, missingAnchors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "../dist");
  const r = checkLinks(dist);
  for (const b of [...r.broken, ...r.missingAnchors]) console.log(b);
  console.log(`${r.pages} pages, ${r.links} internal links, ${r.broken.length} broken, ${r.missingAnchors.length} missing anchors`);
  process.exit(r.broken.length || r.missingAnchors.length ? 1 : 0);
}
