// Fails when a built page shows a data id as plain text: a source id ("cfi-three-fists", "S11",
// "[BJ]"), a person, lineage, curriculum or book id, or a data file name ("drunken-boxing.yaml").
// Readers should see names, titles and numbered source links, never the ids the data uses.
// Only visible text is read: tags, attributes, scripts, styles and JSON-LD are skipped.
// Run after the build: node scripts/check-text.mjs [dist]
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadData, ROOT } from "./data.mjs";

const DIST = process.argv[2] ?? join(ROOT, "dist");
const d = loadData();
const ids = new Map();
const add = (id, what) => id != null && ids.set(String(id), what);
for (const p of d.people) add(p.id, "person id");
for (const s of d.peopleSources) add(s.id, "source id");
for (const { doc } of [...d.lineages, ...d.curricula, ...d.books, ...d.bios]) {
  for (const s of doc.sources ?? []) add(s.id, "source id");
}
for (const { doc } of d.lineages) add(doc.id, "lineage id");
for (const { doc } of d.curricula) add(doc.id, "curriculum id");
for (const { doc } of d.books) add(doc.id, "book id");

// A word that is an id: an id with a hyphen, as the data spells it (lower case), or a bracketed id
// ("[bj]", "[BJ]"); "S" + number ("S11") is always a source ref. A plain word that happens to be an
// id ("bajiquan") is not counted, nor a name in brackets that is no id ("[Yeung]").
const WORD = /\[([^\]\s]{1,40})\]|\b([\p{L}\d]+(?:-[\p{L}\d]+)+(?:\.yaml)?)\b|\b([Ss]\d+[a-z]?)\b/gu;
const visible = (html) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, "\u0000")
    .replace(/https?:\/\/[^\s\u0000}]+/g, " ") // a URL printed for citing the page is not an id
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

const hits = [];
const walk = (dir) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith(".html")) {
      const text = visible(readFileSync(p, "utf8"));
      for (const m of text.matchAll(WORD)) {
        const word = (m[1] ?? m[2] ?? m[3]).replace(/\.yaml$/, "");
        const what = (m[1] ? ids.get(word) ?? ids.get(word.toLowerCase()) : ids.get(word)) ?? (m[2]?.endsWith(".yaml") ? "data file" : m[3] ? "source ref" : null);
        if (!what) continue;
        const at = text.slice(Math.max(0, m.index - 50), m.index + m[0].length + 30).replace(/\u0000/g, "").replace(/\s+/g, " ");
        hits.push(`${p.replace(DIST, "dist")}: ${what} "${m[0]}" in "…${at}…"`);
      }
    }
  }
};
walk(DIST);
if (hits.length) {
  console.error(`${hits.length} data ids shown as plain text (show a name, title or numbered source link instead):`);
  for (const h of hits.slice(0, 200)) console.error(`  ${h}`);
  if (hits.length > 200) console.error(`  … and ${hits.length - 200} more`);
  process.exit(1);
}
console.log("Text OK: no data ids shown as plain text.");
