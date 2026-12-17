// Data checks, run in CI on every pull request and before every build.
// Fails on: invalid YAML, duplicate ids, a link, line or member naming nobody, a link with an unknown
// source or kind, someone their own teacher, a fact or year without a source, a curriculum placed
// under a lineage or person that does not exist, a curriculum or lineage without sources.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadData, splitItem, ROOT } from "./data.mjs";
import { audit, linkSources, LINE_KINDS, STANCES } from "./audit.mjs";

const d = loadData();
const errors = [...d.errors];
const err = (where, msg) => errors.push(`${where}: ${msg}`);

const LICENCES = new Set(["CC0-1.0", "CC-BY-SA-4.0"]);

// Date fields hold dates only, never notes or source refs: born and died are whole years; a member's
// years is a short span shown under the name on the chart ("1826–1901", "c. 1800", "died 1980s",
// "founded 495", "1907 or 1908–1983"). Readings, refs and disagreements go in yearsNote.
const YEAR = "(?:c\\. )?\\d{3,4}s?(?: or \\d{3,4})?";
const SPAN = `${YEAR}(?:–${YEAR})?`;
const YEARS = new RegExp(`^(?:(?:born|died|founded|active) )?${SPAN}(?: or ${SPAN})?$`);
const isYear = (y) => Number.isInteger(y) && y > 0 && y <= new Date().getFullYear();
// Where on a source's page a fact was read (its infobox, lead or body) is never shown to readers.
const PAGE_PART = /\b(?:infobox|article body|lead section)\b|\((?:article )?body\)/i;
const checkDates = (where, x) => {
  for (const k of ["born", "died"]) if (x[k] != null && !isYear(x[k])) err(where, `${x.id}: ${k} must be a year, not ${JSON.stringify(x[k])}`);
  if (x.born && x.died && x.born > x.died) err(where, `${x.id}: born after died`);
  if (x.years != null && !YEARS.test(String(x.years)))
    err(where, `${x.id}: years must be a date only (like "1826–1901" or "c. 1800"), not ${JSON.stringify(x.years)}; put readings and refs in yearsNote`);
  for (const k of ["years", "yearsNote", "note"]) if (x[k] && PAGE_PART.test(x[k])) err(where, `${x.id}: ${k} says where on a source page it was read; cite the source only`);
};
const people = new Map();
for (const p of d.people) {
  if (!p.id || !p.name) err(d.peopleFile, `a person without id or name: ${JSON.stringify(p)}`);
  if (people.has(p.id)) err(d.peopleFile, `person ${p.id} is listed twice`);
  people.set(p.id, p);
}
const lineageIds = new Set(d.lineages.map((l) => l.doc.id));
const sourceKeys = new Set(d.peopleSources.map((s) => s.id));
for (const l of d.lineages) for (const s of l.doc.sources ?? []) sourceKeys.add(`${l.doc.id}/${s.id}`);

for (const p of d.people) {
  checkDates(d.peopleFile, p);
  if ((p.born || p.died) && !p.yearsSource) err(d.peopleFile, `${p.id}: years without yearsSource`);
  if (p.yearsSource && !sourceKeys.has(p.yearsSource)) err(d.peopleFile, `${p.id}: unknown yearsSource ${p.yearsSource}`);
  // bornSource: the source of the birth year when another source than yearsSource gives it.
  if (p.bornSource && !p.born) err(d.peopleFile, `${p.id}: bornSource without born`);
  if (p.bornSource && !sourceKeys.has(p.bornSource)) err(d.peopleFile, `${p.id}: unknown bornSource ${p.bornSource}`);
  // bornPrecision: the source gives the birth year as about (circa) or as its own estimate.
  if (p.bornPrecision && !p.born) err(d.peopleFile, `${p.id}: bornPrecision without born`);
  if (p.bornPrecision && !["circa", "estimate"].includes(p.bornPrecision)) err(d.peopleFile, `${p.id}: bornPrecision must be circa or estimate`);
  // Other readings of the years: each with the sources that give it.
  for (const o of p.otherYears ?? []) {
    checkDates(d.peopleFile, { id: p.id, born: o.born, died: o.died });
    if (o.born == null && o.died == null) err(d.peopleFile, `${p.id}: otherYears entry without a year`);
    if (!o.sources?.length) err(d.peopleFile, `${p.id}: otherYears ${o.born ?? "?"}–${o.died ?? "?"} without sources`);
    for (const s of o.sources ?? []) if (!sourceKeys.has(s)) err(d.peopleFile, `${p.id}: otherYears: unknown source ${s}`);
    if (o.precision && !["circa", "estimate"].includes(o.precision)) err(d.peopleFile, `${p.id}: otherYears precision must be circa or estimate`);
    for (const k of Object.keys(o)) if (!["born", "died", "precision", "sources"].includes(k)) err(d.peopleFile, `${p.id}: otherYears: unknown field ${k}`);
  }
  for (const f of p.facts ?? []) {
    if (!f.sources?.length) err(d.peopleFile, `${p.id}: a fact without sources`);
    for (const s of f.sources ?? []) if (!sourceKeys.has(s)) err(d.peopleFile, `${p.id}: unknown source ${s}`);
  }
}

for (const { file, slug, doc } of d.lineages) {
  if (doc.id !== slug) err(file, `id ${doc.id} differs from the file name`);
  if (doc.license && !LICENCES.has(doc.license)) err(file, `unknown license ${doc.license}`);
  if (!doc.sources?.length) err(file, "no sources");
  const srcs = new Set((doc.sources ?? []).map((s) => s.id));
  // A source that repeats another (a chart redrawn from a book) names it, so the two count once.
  for (const s of doc.sources ?? [])
    for (const from of s.derivedFrom ?? []) if (!srcs.has(from) || from === s.id) err(file, `source ${s.id}: derivedFrom names unknown source ${from}`);
  const kinds = new Set(Object.keys(doc.linkKinds ?? {}));
  const members = new Set();
  for (const m of doc.people ?? []) {
    if (!people.has(m.id)) err(file, `member ${m.id} is not in people.yaml`);
    if (members.has(m.id)) err(file, `member ${m.id} is listed twice`);
    checkDates(file, m);
    members.add(m.id);
  }
  for (const k of doc.links ?? []) {
    const at = `${k.teacher} -> ${k.student}`;
    if (!members.has(k.teacher)) err(file, `${at}: teacher is not a member`);
    if (!members.has(k.student)) err(file, `${at}: student is not a member`);
    if (k.teacher === k.student) err(file, `${at}: own teacher`);
    if (!kinds.has(k.kind)) err(file, `${at}: kind ${k.kind} is not in linkKinds`);
    if (k.source && !srcs.has(k.source)) err(file, `${at}: unknown source ${k.source}`);
    if (k.note && PAGE_PART.test(k.note)) err(file, `${at}: note says where on a source page it was read; cite the source only`);
    // What each source does with the link (data/SCHEMA.md): only the link's own sources, only these words.
    if (k.stance !== undefined) {
      const { source, cited } = linkSources(doc, k);
      if (typeof k.stance !== "object" || Array.isArray(k.stance) || !Object.keys(k.stance).length) err(file, `${at}: stance must map source ids to supports, disputes or reports`);
      else for (const [id, v] of Object.entries(k.stance)) {
        if (![source, ...cited].includes(id)) err(file, `${at}: stance names ${id}, which is not among the link's sources (its source or "Also:" in its note)`);
        if (!STANCES.includes(v)) err(file, `${at}: stance ${v} for ${id}: use ${STANCES.join(", ")}`);
      }
    }
    if (k.succession !== undefined && k.succession !== true) err(file, `${at}: succession is true or left out`);
    if (k.succession && !LINE_KINDS.has(k.kind)) err(file, `${at}: succession goes on a student or disciple link`);
  }
  for (const line of doc.lines ?? [])
    for (const s of line.startsAt ?? []) if (!members.has(s)) err(file, `line ${line.id} starts at non-member ${s}`);
  for (const line of doc.lines ?? [])
    if (line.kind && !["art", "style", "line", "branch"].includes(line.kind)) err(file, `line ${line.id}: kind must be art, style, line or branch`);
  // A line may sit within a line that is itself within another (Shanxi Xingyi > Che style), never in a loop.
  for (const line of doc.lines ?? []) {
    if (!line.within) continue;
    if (!(doc.lines ?? []).some((x) => x.id === line.within)) err(file, `line ${line.id} is within unknown line ${line.within}`);
    const seen = new Set([line.id]);
    for (let up = line.within; up; up = (doc.lines ?? []).find((x) => x.id === up)?.within) {
      if (seen.has(up)) { err(file, `line ${line.id}: its within chain loops`); break; }
      seen.add(up);
    }
  }
}

// Kinds of curriculum source (data/SCHEMA.md). A classic is a manual written by 1980.
const SOURCE_KINDS = ["classic", "book", "reference", "article", "school", "forum", "video"];
const CLASSIC_UNTIL = 1980;

for (const { file, slug, doc } of d.curricula) {
  if (doc.id !== slug) err(file, `id ${doc.id} differs from the file name`);
  if (!doc.sources?.length) err(file, "no sources");
  // What kind each source is, so a reader (and Gong) can tell an old manual from a school's own list.
  for (const [i, s] of (doc.sources ?? []).entries()) {
    if (!SOURCE_KINDS.includes(s.kind)) err(file, `source ${i + 1}: kind must be one of ${SOURCE_KINDS.join(", ")}`);
    if (s.kind === "classic" && !(Number(s.year) <= CLASSIC_UNTIL)) err(file, `source ${i + 1}: a classic needs a year up to ${CLASSIC_UNTIL}`);
  }
  for (const s of doc.sections ?? [])
    for (const n of s.sources ?? [])
      if (!Number.isInteger(n) || n < 1 || n > (doc.sources ?? []).length) err(file, `section "${s.name}": no source ${n}`);
  for (const t of doc.taughtIn ?? []) {
    if (!lineageIds.has(t.lineage)) err(file, `taughtIn: unknown lineage ${t.lineage}`);
    if (t.person && !people.has(t.person)) err(file, `taughtIn: unknown person ${t.person}`);
    const lin = d.lineages.find((l) => l.doc.id === t.lineage)?.doc;
    if (t.line && lin && !(lin.lines ?? []).some((x) => x.id === t.line)) err(file, `taughtIn: unknown line ${t.line}`);
  }
  // Practices once each; sections and groups once each too (one set of names for both, as Gong reads them).
  const seen = new Set();
  const groups = new Set();
  const once = (set, name) => {
    const n = String(name).toLowerCase();
    if (set.has(n)) err(file, `"${name}" is written twice`);
    set.add(n);
  };
  const walk = (items) => {
    for (const it of items ?? []) {
      const { name, items: sub } = splitItem(it);
      if (!name) err(file, `an item without a name: ${JSON.stringify(it)}`);
      if (sub) {
        once(groups, name);
        walk(sub);
      } else once(seen, name);
    }
  };
  for (const s of doc.sections ?? []) {
    once(groups, s.name);
    walk(s.items);
  }
}

for (const { file, doc } of d.books) {
  if (!doc.sources?.length && !doc.url) { err(file, "no source or url"); continue; }
  if (!doc.id) continue;
  const sids = new Set(doc.sources.map((s) => s.id));
  const known = new Set(d.people.map((p) => p.id));
  const needSrc = (sid, what) => { if (!sids.has(sid)) err(file, `${what}: unknown or missing source "${sid}"`); };
  if (doc.author?.id && !known.has(doc.author.id)) err(file, `author: unknown person "${doc.author.id}"`);
  needSrc(doc.yearSource, "year");
  for (const k of doc.claims ?? []) {
    for (const x of [k.teacher, k.student]) if (x?.id && !known.has(x.id)) err(file, `claim: unknown person "${x.id}"`);
    needSrc(k.source, "claim");
  }
  for (const n of doc.claimNotes ?? []) needSrc(n.source, "note");
  for (const s of doc.contents ?? []) needSrc(s.source, `contents "${s.name}"`);
  if (doc.compareWith && !d.lineages.some((l) => l.doc.id === doc.compareWith)) err(file, `compareWith: unknown lineage "${doc.compareWith}"`);
}

// Unverified charts: kept whole, each link as the chart draws it.
for (const { file, doc } of d.unverified) {
  const sids = new Set((doc.sources ?? []).map((s) => s.id));
  const known = new Set(d.people.map((p) => p.id));
  const needSrc = (sid, what) => { if (!sids.has(sid)) err(file, `${what}: unknown or missing source "${sid}"`); };
  if (!doc.id || !doc.title) err(file, "needs id and title");
  needSrc(doc.yearSource, "year");
  for (const h of doc.history ?? []) needSrc(h.source, "history");
  for (const k of doc.claims ?? []) {
    for (const x of [k.teacher, k.student]) {
      if (x?.id && !known.has(x.id)) err(file, `claim: unknown person "${x.id}"`);
      if (!x?.id && !x?.name) err(file, "claim: a person needs id or name");
    }
    needSrc(k.source, "claim");
  }
}

// Free reading list: a title, an author and https links of a known kind.
const READ_KINDS = new Set(["original", "translation", "study"]);
for (const [i, r] of d.reading.entries()) {
  const at = `${d.readingFile}: reading[${i}]`;
  if (!r.title || !(r.author?.name)) err(at, "needs title and author.name");
  if (!(r.links ?? []).length) err(at, "no links");
  for (const l of r.links ?? []) {
    if (!/^https:\/\//.test(l.url ?? "")) err(at, `link "${l.title}" needs an https url`);
    if (!READ_KINDS.has(l.kind)) err(at, `link "${l.title}": kind must be original, translation or study`);
  }
}

// Book list: authors, title, a checked https page, and ISBNs whose check digit is right.
const isbnOk = (raw) => {
  const x = raw.replace(/-/g, "");
  if (/^\d{9}[\dX]$/.test(x)) return [...x].reduce((a, c, i) => a + (10 - i) * (c === "X" ? 10 : +c), 0) % 11 === 0;
  if (/^\d{13}$/.test(x)) return [...x].reduce((a, c, i) => a + +c * (i % 2 ? 3 : 1), 0) % 10 === 0;
  return false;
};
for (const g of d.bibliography) {
  for (const b of g.items ?? []) {
    const at = `${d.bibliographyFile}: "${b.title}"`;
    if (!b.title || !b.authors) err(at, "needs title and authors");
    if (!/^https:\/\//.test(b.checked ?? "")) err(at, "needs `checked`, the https page where it was checked");
    for (const i of b.isbn ?? []) if (!isbnOk(i)) err(at, `ISBN ${i} fails its check digit`);
  }
}

// Bios and photos: one file per person in data/bios/. Only for people known to be dead (a year of
// death in people.yaml, or `deceased` naming a source that says so), or a living teacher's own opt-in
// recorded as `consent`. Photos only from open sources.
const NON_FREE = "Non-free (fair use)";
// Years a bio sentence states outright: "(1900–1970)", "born in 1891", "born on 30 May 1922", "died in
// January 1993". A circa year ("born about 1937", "in the 1930s") or an age at death is not a year.
const BIO_RANGE = /\((?:[^()]*?\b)?\d{3,4}\s*[–-]\s*\d{3,4}\)/;
const BIO_BORN = /\b[Bb]orn\b(?:(?!\b(?:about|around|circa|c\.|aged|or|in the|\d{3,4}s)\b)[^.;])*?\b(?:in|on)\s+(?:\d{1,2}\s+)?(?:[A-Z][a-z]+\s+)?\d{3,4}\b(?!s)/;
const BIO_DIED = /\b[Dd]ied\b(?:(?!\b(?:about|around|circa|c\.|or|in the)\b)[^.;])*?\b(?:in|on)\s+(?:\d{1,2}\s+)?(?:[A-Z][a-z]+\s+)?\d{3,4}\b(?!s)/;
const NON_FREE_MAX = 300;
const PHOTO_LICENCES = new Set(["Public domain", "CC0 1.0", "CC BY 4.0", "CC BY-SA 4.0", "CC BY 3.0", "CC BY-SA 3.0", "CC BY 2.0", "CC BY-SA 2.0"]);
for (const { file, slug, doc } of d.bios) {
  const p = people.get(doc.id);
  if (doc.id !== slug) err(file, `id ${doc.id} differs from the file name`);
  if (!p) { err(file, `${doc.id} is not in people.yaml`); continue; }
  const local = new Set((doc.sources ?? []).map((s) => s.id));
  for (const s of doc.sources ?? []) if (!s.id || !s.title || !s.url) err(file, `a source needs id, title and url: ${JSON.stringify(s)}`);
  const known = (s) => local.has(s) || sourceKeys.has(s);
  if (!p.died && doc.consent) {
    if (!doc.consent.by || !doc.consent.via) err(file, "consent needs by (who agreed) and via (a link to where)");
  } else if (!p.died) {
    if (!doc.deceased?.source) err(file, `${doc.id} has no year of death: a bio or photo needs deceased: {source}, or the teacher's own consent: {by, via}`);
    else if (!known(doc.deceased.source)) err(file, `deceased: unknown source ${doc.deceased.source}`);
  }
  if (!doc.bio?.length && !doc.photo) err(file, "neither bio nor photo");
  for (const b of doc.bio ?? []) {
    if (!b.text) err(file, `a bio sentence without text`);
    if (!b.sources?.length) err(file, `"${String(b.text).slice(0, 40)}...": no sources`);
    for (const s of b.sources ?? []) if (!known(s)) err(file, `unknown source ${s}`);
    // A year of birth or death the bio states belongs in people.yaml too, or the page shows none.
    if (doc.consent) continue; // a living teacher's own bio: years only as they chose to give them
    const t = String(b.text ?? "");
    const range = t.match(BIO_RANGE);
    if ((range || BIO_BORN.test(t)) && !p.born) err(file, `the bio gives a year of birth but people.yaml has no born for ${doc.id}: "${t.slice(0, 60)}..."`);
    if ((range || BIO_DIED.test(t)) && !p.died) err(file, `the bio gives a year of death but people.yaml has no died for ${doc.id}: "${t.slice(0, 60)}..."`);
  }
  if (doc.photo) {
    const ph = doc.photo;
    for (const k of ["file", "width", "height", "caption", "author", "license", "source"]) if (ph[k] == null) err(file, `photo: missing ${k}`);
    if (ph.nonFree) {
      // A non-free portrait (fair use, Alex 2026-12-13): only of someone dead with no free photo, small,
      // kept in photos/nonfree/, shown on the site only and never put into the data files.
      if (ph.license !== NON_FREE) err(file, `photo: a non-free photo has license "${NON_FREE}"`);
      if (!ph.nonFree.rationale || !ph.nonFree.from) err(file, "photo: nonFree needs rationale and from");
      if (!String(ph.file).startsWith("nonfree/")) err(file, "photo: a non-free photo lives in data/photos/nonfree/");
      if (Math.max(ph.width, ph.height) > NON_FREE_MAX) err(file, `photo: a non-free photo is at most ${NON_FREE_MAX} px on its long side`);
      if (!p.died && !doc.deceased) err(file, "photo: a non-free photo only of someone known to be dead");
    } else {
      if (String(ph.file).startsWith("nonfree/")) err(file, "photo: a file in nonfree/ must be marked nonFree");
      if (ph.license && !PHOTO_LICENCES.has(ph.license)) err(file, `photo: licence "${ph.license}" is not an open licence this wiki accepts`);
      if (ph.license && ph.license !== "Public domain" && !ph.licenseUrl) err(file, "photo: a CC licence needs licenseUrl");
    }
    if (ph.file && !existsSync(join(ROOT, "data/photos", ph.file))) err(file, `photo: data/photos/${ph.file} does not exist`);
  }
}

// The audit: chronology, cycles, repeated pairs, namesakes, years without a source (scripts/audit.mjs).
if (!errors.length) errors.push(...audit(d).errors);

if (errors.length) {
  console.error(`${errors.length} problem(s):\n` + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}
console.log(
  `Data OK: ${d.people.length} people, ${d.lineages.length} lineages, ${d.curricula.length} curricula, ${d.books.length} books, ${d.bios.length} bios.`,
);
