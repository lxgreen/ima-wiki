// Loads everything in data/ into one object. Used by check.mjs and build.mjs.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { parse } from "yaml";

export const ROOT = new URL("..", import.meta.url).pathname;
const DATA = join(ROOT, "data");

const yamlFiles = (dir) =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort().map((f) => join(dir, f)) : [];

function read(file, errors) {
  try {
    return parse(readFileSync(file, "utf8"), { strict: true, uniqueKeys: true });
  } catch (e) {
    errors.push(`${file.replace(ROOT, "")}: not valid YAML: ${e.message.split("\n")[0]}`);
    return null;
  }
}

/** Ids of the people listed in data/hidden.yaml: kept in the data, never shown or exported. */
export function hiddenIds(errors = []) {
  const file = join(DATA, "hidden.yaml");
  if (!existsSync(file)) return new Set();
  const list = read(file, errors)?.hidden ?? [];
  for (const h of list) if (!h?.id || !h.reason) errors.push(`data/hidden.yaml: every entry needs an id and a reason`);
  return new Set(list.map((h) => h?.id).filter(Boolean));
}

/** { people, lineages, curricula, books, unverified, reading, bios, errors } with files as paths relative to the repo.
 * People in data/hidden.yaml are left out here, with every link and membership that names them, so no
 * page, search entry, chart or data file shows them; their records stay in the YAML files. */
export function loadData() {
  const errors = [];
  const rel = (f) => f.replace(ROOT, "");
  const peopleFile = join(DATA, "people.yaml");
  const peopleDoc = read(peopleFile, errors) ?? { people: [], sources: [] };
  const lineages = yamlFiles(join(DATA, "lineages"))
    .map((f) => ({ file: rel(f), slug: basename(f, ".yaml"), doc: read(f, errors) }))
    .filter((l) => l.doc);
  const curricula = yamlFiles(join(DATA, "curricula"))
    .map((f) => ({ file: rel(f), slug: basename(f, ".yaml"), doc: read(f, errors) }))
    .filter((c) => c.doc);
  const books = yamlFiles(join(DATA, "books"))
    .map((f) => ({ file: rel(f), slug: basename(f, ".yaml"), doc: read(f, errors) }))
    .filter((b) => b.doc);
  const unverified = yamlFiles(join(DATA, "unverified"))
    .map((f) => ({ file: rel(f), slug: basename(f, ".yaml"), doc: read(f, errors) }))
    .filter((b) => b.doc);
  const readingFile = join(DATA, "reading.yaml");
  const reading = existsSync(readingFile) ? (read(readingFile, errors)?.reading ?? []) : [];
  const bibliographyFile = join(DATA, "bibliography.yaml");
  const bibliography = existsSync(bibliographyFile) ? (read(bibliographyFile, errors)?.books ?? []) : [];
  const bios = yamlFiles(join(DATA, "bios"))
    .map((f) => ({ file: rel(f), slug: basename(f, ".yaml"), doc: read(f, errors) }))
    .filter((b) => b.doc);
  const hidden = hiddenIds(errors);
  const allPeople = peopleDoc.people ?? [];
  for (const id of hidden) if (!allPeople.some((p) => p?.id === id)) errors.push(`data/hidden.yaml: "${id}" is not in people.yaml`);
  if (hidden.size) {
    for (const { doc } of lineages) {
      if (Array.isArray(doc.people)) doc.people = doc.people.filter((m) => !hidden.has(m?.id));
      if (!Array.isArray(doc.links)) continue;
      const off = doc.links.filter((l) => hidden.has(l?.teacher) || hidden.has(l?.student));
      if (!off.length) continue;
      doc.links = doc.links.filter((l) => !off.includes(l));
      // A source that backed only hidden links goes with them (its notes name the hidden person).
      const first = doc.sources?.[0]?.id;
      const rest = JSON.stringify([doc.links, doc.people, doc.lines]);
      const offText = JSON.stringify(off);
      const used = (id) => off.some((l) => (l.source ?? first) === id) || offText.includes(`"${id}"`) || new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(offText);
      const gone = new Set((doc.sources ?? []).map((src) => src?.id).filter((id) => id && used(id) && !doc.links.some((l) => (l.source ?? first) === id) && !rest.includes(id)));
      if (gone.size && Array.isArray(doc.sources)) doc.sources = doc.sources.filter((src) => !gone.has(src?.id));
    }
  }
  return {
    peopleFile: rel(peopleFile),
    people: allPeople.filter((p) => !hidden.has(p?.id)),
    hidden,
    peopleSources: peopleDoc.sources ?? [],
    lineages,
    curricula,
    books,
    unverified,
    reading,
    bibliography,
    bibliographyFile: rel(bibliographyFile),
    readingFile: rel(readingFile),
    bios: bios.filter((b) => !hidden.has(b.doc.id ?? b.slug)),
    errors,
  };
}

/** A curriculum item, "Name | 漢字" or {name, hanzi?, note?, items?} -> { name, hanzi, note, items } */
export function splitItem(it) {
  if (it && typeof it === "object") {
    const { name, hanzi, note, items } = it;
    const split = splitItem(name);
    return { ...split, hanzi: hanzi ?? split.hanzi, note, items };
  }
  const [name, hanzi] = String(it).split("|").map((x) => x.trim());
  return { name, hanzi };
}
