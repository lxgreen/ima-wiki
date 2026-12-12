# Data schema

Plain YAML, checked by `scripts/check.mjs`. People are stored once; lineages hold only links between
their ids.

## `people.yaml`: everyone, each once

| Field | Meaning |
|---|---|
| `id` | lowercase-hyphenated, unique across the wiki |
| `name` | one name, as the main source spells it |
| `alsoKnownAs` | other spellings, Chinese characters, titles |
| `kind` | `institution` for a temple, school or association; absent for a person |
| `born`, `died`, `yearsSource` | years, with the source that states them (only for people known to be dead) |
| `facts` | `[{text, sources: [ids]}]`, short facts in our own words |

`sources:` at the top lists sources used by people's facts and years. A fact may also name a lineage
source as `<lineage id>/<source id>`.

## `bios/<id>.yaml`: a short life and a photo

One file per person, named by the person's id, kept apart from `people.yaml` so that a bio can be
edited on its own. Only for people known to be dead: either `people.yaml` gives a year of death, or
the file says `deceased: {source}`. Someone who may be alive gets no bio and no photo, unless they
opt in themselves: `consent: {by, via}` names the teacher and links where they gave it (their own
pull request, or a written request kept with the maintainer).

| Field | Meaning |
|---|---|
| `id` | the person's id in `people.yaml` |
| `deceased` | `{source}`, when `people.yaml` has no year of death |
| `consent` | `{by, via}`, a living teacher's own opt-in: who gave it and a link to where |
| `bio` | `[{text, sources: [ids]}]`, a few sentences in our own words, each with its sources |
| `sources` | `[{id, title, url, read?}]`, sources used only here; `people.yaml` and lineage sources may be cited too |
| `photo` | `{file, width, height, caption, author, license, licenseTag?, licenseUrl?, source, alt?}`; the image is `data/photos/<file>`, `source` its page on Wikimedia Commons |

Accepted photo licences: public domain, CC0, CC BY, CC BY-SA (a CC licence needs `licenseUrl`).

## `lineages/<id>.yaml`: one lineage

| Field | Meaning |
|---|---|
| `id`, `title` | the file name is the id |
| `license` | absent = CC0-1.0; `CC-BY-SA-4.0` where the source demands it |
| `sources` | `[{id, title, creators?, withHelpOf?, published?, foundAt?, file?, changes?}]` |
| `linkKinds` | what each kind of link means in this lineage |
| `lines` | `[{id, name, startsAt: [person ids], within?}]`, named lines and where they start; `within` (a line's id) makes it a branch of that line, listed under it with its own page (a branch may hold branches of its own: Shanxi Xingyi > Che style); `kind` (art, style, line, branch) says what it is: `art` where the lineage joins several arts |
| `people` | members by id, with what this lineage's sources say: `born`, `died`, `years`, `generation`, `note` |

Dates hold dates only (checked in CI). `born` and `died` are whole years. A member's `years` is a short
span shown beside the name on the chart when `people.yaml` gives no years: `1826–1901`, `c. 1800`,
`died 1980s`, `founded 495`, `active 1821–1850`, `1907 or 1908–1983`. Readings that differ, with their
refs, go in `yearsNote` (`"1826–1901 [S6]; 1821 or 1826 to 1901 [S7]"`), shown on the person's page.
Where nothing is known, leave the field out.

A source's `changes` is the research log: how and when it was read. It stays in the data and is never
shown, except on the licensed work a non-CC0 lineage is drawn from (CC BY-SA asks that changes be
stated). Shown text never says how or where data was read (a page's infobox or body, whose browser,
a saved copy, the research notes); the build fails if it does.
| `links` | `[{teacher, student, kind, source?, confidence?, note?}]`; no `source` = the first listed |

Link kinds: `disciple` and `student` make a line; `legendary` is a traditional attribution;
`uncertain` is disputed; `informal`, `exchange` and `other-art` are ties that are not teaching in
this art. A lineage is a graph: a person may have several teachers. No one is their own teacher.

## `curricula/<id>.yaml`: an outline of what an art teaches

| Field | Meaning |
|---|---|
| `id`, `name`, `hanzi`, `alsoKnownAs`, `family`, `summary` | what the art is called and where it is listed |
| `taughtIn` | `[{lineage, line}]` or `[{lineage, person}]`: where the outline applies |
| `sources` | `[{kind, title, by, url?, year?}]` |
| `sections` | `[{name, sources?, note?, items}]`; an item is `"Name"`, `"Name \| 漢字"`, `{name, hanzi?, note?}` or a group `{name, items}` |

No amounts: no counts, durations, sets or weights. A name appears once in a curriculum.

A source's `kind` says what it is, so a reader can tell an old manual from a school's own list:

| `kind` | What it is |
|---|---|
| `classic` | a manual written by a master of the art up to 1980 (`year` required), the original or a translation |
| `book` | any other published book, or its table of contents |
| `reference` | an encyclopedia, a public register or a list of books (Wikipedia, Baidu Baike, Wingchunpedia) |
| `article` | an article by a researcher, a journal, a magazine or a newspaper |
| `school` | a school's, club's, association's or teacher's own site, syllabus, course or blog |
| `forum` | a forum thread or community post |
| `video` | a video, a disc or a catalogue of discs |

A section's `sources` (numbers into the curriculum's `sources`, from 1) names the sources its names
were read from, when the section's note or the reading says so. A section without it is read from the
curriculum's sources as a whole. The page shows these numbers as references.

## `books/<id>.yaml`: a classic text (planned)

Title (with Chinese), author, year, where the original can be read (public domain scans or
Wikisource), translations by link only, and the lineage and curriculum claims the book makes, each
with the chapter it is read from.

## `unverified/<id>.yaml`: a chart nobody has checked yet

A whole chart kept as it draws its links, for charts with no author or sources (for example an
anonymous web page). Fields: `id`, `title`, `hanzi`, `author`, `year` with `yearSource`, `summary`,
`history` (`{text, source}`: where the chart appeared and when, in the wiki's own words), `read`
(links to the original, never a copy), `sources`, and `claims` shaped like a book's
(`{teacher, student, kind, note, source}`, a person by `id` or by `name` and `hanzi`). Shown at
`/unverified/<id>/`, each link set against every lineage. A link moves into a lineage only when
another source says the same; it then cites the chart with "Also:".
