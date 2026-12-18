// The whole data set as JSON files, for anyone who reuses it: dist/data/v1.json and v2.json.
// `format` is the shape of a file (a new shape gets a new file name and the old one stays);
// `version` is a hash of the data, so it changes exactly when the data changes. The records are the
// YAML files as they are (comments left out), each lineage with its licence spelled out. Bios come
// with their photo's address on the site (`photo.url`); a photo keeps the licence its source gives it. A
// non-free photo (fair use) is left out: it is shown on the site only.
//
// Format 1 is frozen: readers check it strictly, so fields added to the data later are left out of it.
// Format 2 carries everything, and says outright what format 1 leaves to be worked out: every link
// names its `source` (never "the first listed") and the sources its note cites (`cited`), a link
// whose dates do not fit says so (`doubt`), a person carries every reading of their years
// (`otherYears`, each with its sources; `bornSource` when the birth year has its own source; `bornPrecision` when it is about or an estimate) and the namesakes they are not (`distinctFrom`), a source
// names the sources it repeats (`derivedFrom`), and a line its `kind` and the line it is `within`.
// A link also says what each source does with it (`stance`), whether a source names the student the
// teacher's successor (`succession`), and whether the two are family (`family`, from a note that opens "Family.").
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { linkSources, isFamily } from "./audit.mjs";

export const BUNDLE_FORMATS = [1, 2];
export const BUNDLE_FORMAT = 1;
export const bundlePath = (format) => `data/v${format}.json`;
export const BUNDLE_PATH = bundlePath(BUNDLE_FORMAT);

const LICENCES = {
  "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC-BY-SA-4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
};

/** The bundle object for loadData()'s result. Unverified charts (data/unverified/) are left out on purpose. */
export function makeBundle(d, site, format = BUNDLE_FORMAT) {
  const full = format >= 2;
  const lineage = (doc) => ({
    ...doc,
    sources: full ? doc.sources : (doc.sources ?? []).map(({ derivedFrom, ...s }) => s),
    // Format 1 lines are {id, name, startsAt}.
    ...(doc.lines ? { lines: full ? doc.lines : doc.lines.map(({ kind, within, ...x }) => x) } : {}),
    // A link without `source` is on the lineage's first source: written out, so no reader has to know.
    links: (doc.links ?? []).map(({ doubt, stance, succession, ...k }) => {
      const { source, cited } = linkSources(doc, k);
      if (!full) return { ...k, source };
      return {
        ...k, source,
        ...(cited.length ? { cited } : {}),
        ...(doubt ? { doubt } : {}),
        ...(stance ? { stance } : {}),
        ...(succession ? { succession } : {}),
        ...(isFamily(k) ? { family: true } : {}),
      };
    }),
    license: doc.license ?? "CC0-1.0",
  });
  const data = {
    people: { schema: 1, sources: d.peopleSources, people: full ? d.people : d.people.map(({ otherYears, distinctFrom, bornSource, bornPrecision, ...p }) => p) },
    lineages: d.lineages.map(({ doc }) => lineage(doc)),
    curricula: d.curricula.map(({ doc }) => doc),
    books: d.books.map(({ doc }) => doc).filter((b) => b.id),
    // A non-free photo (fair use) is shown on the site only and never goes into the data files.
    bios: d.bios.map(({ doc: { photo, ...doc } }) =>
      photo && !photo.nonFree ? { ...doc, photo: { ...photo, url: `${site}/photos/${photo.file}` } } : doc,
    ).filter((doc) => doc.bio?.length || doc.photo),
  };
  const version = createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 16);
  return {
    format,
    version,
    site,
    source: "https://github.com/lxgreen/ima-wiki",
    licence:
      "Data CC0 1.0, except a lineage whose `license` says otherwise (CC BY-SA 4.0: credit its sources' creators and share changes alike). A bio's photo keeps the licence in its `photo.license` (credit its `author` and `source`).",
    licences: LICENCES,
    ...data,
  };
}

/** Writes every format into the built site; returns format 1 (the site's citations use its version). */
export function writeBundle(d, outDir, site) {
  mkdirSync(join(outDir, "data"), { recursive: true });
  const [first] = BUNDLE_FORMATS.map((format) => {
    const bundle = makeBundle(d, site, format);
    writeFileSync(join(outDir, bundlePath(format)), JSON.stringify(bundle));
    return bundle;
  });
  return first;
}
