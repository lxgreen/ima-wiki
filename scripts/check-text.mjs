// Fails when a built page shows a data id as plain text: a source id ("cfi-three-fists", "S11",
// "[BJ]"), a person, lineage, curriculum or book id, or a data file name ("drunken-boxing.yaml").
// Readers should see names, titles and numbered source links, never the ids the data uses.
// Only visible text is read: tags, attributes, scripts, styles and JSON-LD are skipped.
// It also fails when a link to a source (#src-…, #bio-…) is not a superscript number: every ref
// reads the same, a small number that opens the source.
// And it fails when a page says how or where the data was read (see HOW_READ below).
// Run after the build: node scripts/check-text.mjs [dist]
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { parse } from "yaml";
import { join } from "node:path";
import { loadData, hiddenIds, ROOT } from "./data.mjs";

const DIST = process.argv[2] ?? join(ROOT, "dist");
const d = loadData();
const ids = new Map();
const add = (id, what) => id != null && ids.set(String(id), what);
for (const p of d.people) add(p.id, "person id");
for (const s of d.peopleSources) add(s.id, "source id");
for (const { doc } of [...d.lineages, ...d.curricula, ...d.books, ...d.unverified, ...d.bios]) {
  for (const s of doc.sources ?? []) add(s.id, "source id");
}
for (const { doc } of d.lineages) add(doc.id, "lineage id");
for (const { doc } of d.curricula) add(doc.id, "curriculum id");
for (const { doc } of d.books) add(doc.id, "book id");
for (const { doc } of d.unverified) add(doc.id, "chart id");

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

// Readers see what a source says, never how or where the wiki read it: not the part of a source page
// (its infobox, lead, body), not the research notes, not whose browser or which copy. /recent/ lists
// change titles from the history as they were written, so it is skipped.
const HOW_READ = /\b(?:infobox|article body|lead section|research file|verification log|maintainer'?s (?:browser|decision)|(?:in|through) (?:a|the|his|my) (?:local )?browser|saved copy|offline (?:copy|site)|page summary|link-following scan|logged-in session|agent'?s network|read (?:in full )?on \d{4}-\d\d-\d\d)\b/gi;

const hits = [];

// People in data/hidden.yaml: no page of theirs, and their name and id appear on no page and in no data file.
const hidden = hiddenIds();
const allPeople = parse(readFileSync(join(ROOT, "data", "people.yaml"), "utf8")).people ?? [];
const namesOf = (p) => [p.name, ...(p.alsoKnownAs ?? [])];
// A name a shown person also carries (two people called Zhang Yongliang) is not counted.
const shownNames = new Set(allPeople.filter((p) => !hidden.has(p.id)).flatMap(namesOf));
const hiddenNames = allPeople.filter((p) => hidden.has(p.id))
  .flatMap((p) => [p.id, ...namesOf(p).filter((n) => !shownNames.has(n))]).filter((n) => n && n.length > 3);
for (const id of hidden) if (existsSync(join(DIST, "people", id))) hits.push(`dist/people/${id}/: a page for a hidden person`);
for (const f of ["data/v1.json", "data/v2.json", "sitemap.xml", "recent.xml"]) {
  const p = join(DIST, f);
  if (!existsSync(p)) continue;
  const text = readFileSync(p, "utf8");
  for (const n of hiddenNames) if (text.includes(n)) hits.push(`dist/${f}: names a hidden person ("${n}")`);
}
const walk = (dir) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith(".html")) {
      const html = readFileSync(p, "utf8");
      const bare = html.replace(/<sup class="(?:refs|fn)">(?:<a [^>]*>\d+<\/a>(?:<span class="ref-note">[^<]*<\/span>)?,?)+<\/sup>/g, "");
      for (const m of bare.matchAll(/<a [^>]*href="[^"]*#(?:src|bio)-[^"]*"[^>]*>([\s\S]*?)<\/a>/g))
        if (!/class="ref-all"/.test(m[0])) hits.push(`${p.replace(DIST, "dist")}: source link not shown as a superscript number: "${m[1].replace(/<[^>]+>/g, "").slice(0, 60)}"`);
      const text = visible(html);
      for (const n of hiddenNames) if (html.includes(n)) hits.push(`${p.replace(DIST, "dist")}: names a hidden person ("${n}")`);
      if (!/[\\/]recent[\\/]/.test(p))
        for (const m of text.matchAll(HOW_READ)) {
          const at = text.slice(Math.max(0, m.index - 50), m.index + m[0].length + 30).replace(/\u0000/g, "").replace(/\s+/g, " ");
          hits.push(`${p.replace(DIST, "dist")}: says how the data was read ("${m[0]}") in "…${at}…"; cite the source only`);
        }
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
  console.error(`${hits.length} problems: data ids shown as plain text (show a name, title or numbered source link instead), source links that are not superscripts, or notes on how the data was read:`);
  for (const h of hits.slice(0, 200)) console.error(`  ${h}`);
  if (hits.length > 200) console.error(`  … and ${hits.length - 200} more`);
  process.exit(1);
}
console.log("Text OK: no data ids shown as plain text, every source link a superscript, no notes on how the data was read.");
