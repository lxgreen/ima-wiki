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
| `lines` | `[{id, name, startsAt: [person ids]}]`, named lines and where they start |
| `people` | members by id, with what this lineage's sources say: `born`, `died`, `years`, `generation`, `note` |
| `links` | `[{teacher, student, kind, source?, confidence?, note?}]`; no `source` = the first listed |

Link kinds: `disciple` and `student` make a line; `legendary` is a traditional attribution;
`uncertain` is disputed; `informal`, `exchange` and `other-art` are ties that are not teaching in
this art. A lineage is a graph: a person may have several teachers. No one is their own teacher.

## `curricula/<id>.yaml`: an outline of what an art teaches

| Field | Meaning |
|---|---|
| `id`, `name`, `hanzi`, `alsoKnownAs`, `family`, `summary` | what the art is called and where it is listed |
| `taughtIn` | `[{lineage, line}]` or `[{lineage, person}]`: where the outline applies |
| `sources` | `[{title, by, url?, year?}]` |
| `sections` | `[{name, note?, items}]`; an item is `"Name"`, `"Name \| 漢字"`, `{name, hanzi?, note?}` or a group `{name, items}` |

No amounts: no counts, durations, sets or weights. A name appears once in a curriculum.

## `books/<id>.yaml`: a classic text (planned)

Title (with Chinese), author, year, where the original can be read (public domain scans or
Wikisource), translations by link only, and the lineage and curriculum claims the book makes, each
with the chapter it is read from.
