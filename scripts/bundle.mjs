// The whole data set as one JSON file, for anyone who reuses it: dist/data/v1.json.
// `format` is the shape of this file (a new shape gets a new file name, v2.json, and v1 stays);
// `version` is a hash of the data, so it changes exactly when the data changes. The records are the
// YAML files as they are (comments left out), each lineage with its licence spelled out. Bios come
// with their photo's address on the site (`photo.url`); a photo keeps the licence its source gives it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

export const BUNDLE_FORMAT = 1;
export const BUNDLE_PATH = `data/v${BUNDLE_FORMAT}.json`;

const LICENCES = {
  "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC-BY-SA-4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
};

/** The bundle object for loadData()'s result. Unverified charts (data/unverified/) are left out on purpose. */
export function makeBundle(d, site) {
  const data = {
    people: { schema: 1, sources: d.peopleSources, people: d.people },
    // Format 1 lines are {id, name, startsAt}; a line's `kind` and `within` (art, line inside an art)
    // stay on the site until the format grows, so readers with a strict format 1 keep working.
    lineages: d.lineages.map(({ doc }) => ({ ...doc, ...(doc.lines ? { lines: doc.lines.map(({ kind, within, ...x }) => x) } : {}), license: doc.license ?? "CC0-1.0" })),
    curricula: d.curricula.map(({ doc }) => doc),
    // Under which heading each lineage is listed (neijia or related arts), with why and the sources.
    families: { sources: d.families.sources, families: d.families.families, lineages: d.families.lineages },
    books: d.books.map(({ doc }) => doc).filter((b) => b.id),
    bios: d.bios.map(({ doc }) =>
      doc.photo ? { ...doc, photo: { ...doc.photo, url: `${site}/photos/${doc.photo.file}` } } : doc,
    ),
  };
  const version = createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 16);
  return {
    format: BUNDLE_FORMAT,
    version,
    site,
    source: "https://github.com/lxgreen/ima-wiki",
    licence:
      "Data CC0 1.0, except a lineage whose `license` says otherwise (CC BY-SA 4.0: credit its sources' creators and share changes alike). A bio's photo keeps the licence in its `photo.license` (credit its `author` and `source`).",
    licences: LICENCES,
    ...data,
  };
}

/** Writes the bundle into the built site; returns it. */
export function writeBundle(d, outDir, site) {
  const bundle = makeBundle(d, site);
  mkdirSync(join(outDir, "data"), { recursive: true });
  writeFileSync(join(outDir, BUNDLE_PATH), JSON.stringify(bundle));
  return bundle;
}
