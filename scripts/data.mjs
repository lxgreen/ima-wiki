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

/** { people, lineages, curricula, books, unverified, reading, bios, families, errors } with files as paths relative to the repo. */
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
  const familiesFile = join(DATA, "families.yaml");
  const familiesDoc = existsSync(familiesFile) ? (read(familiesFile, errors) ?? {}) : {};
  const bios = yamlFiles(join(DATA, "bios"))
    .map((f) => ({ file: rel(f), slug: basename(f, ".yaml"), doc: read(f, errors) }))
    .filter((b) => b.doc);
  return {
    peopleFile: rel(peopleFile),
    people: peopleDoc.people ?? [],
    peopleSources: peopleDoc.sources ?? [],
    lineages,
    curricula,
    books,
    unverified,
    reading,
    bibliography,
    bibliographyFile: rel(bibliographyFile),
    readingFile: rel(readingFile),
    bios,
    families: { file: rel(familiesFile), sources: familiesDoc.sources ?? [], families: familiesDoc.families ?? [], lineages: familiesDoc.lineages ?? [] },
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
