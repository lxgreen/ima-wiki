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
| `bornPrecision` | `circa` or `estimate` when the source gives the birth year as about or as its own estimate (shown "c. 1964–2000") |
| `bornSource` | the source of `born` when a different source than `yearsSource` gives it (`yearsSource` then covers `died`) |
| `otherYears` | `[{born?, died?, precision?, sources: [ids]}]`: every other reading of the years, each with the sources that give it; `precision` is `circa` or `estimate` when the source says so |
| `distinctFrom` | `[ids]`: people of the same Chinese name who are someone else (each lists the other); the reason goes in a lineage note |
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
| `sources` | `[{id, title, creators?, withHelpOf?, published?, foundAt?, file?, changes?, derivedFrom?}]`; `derivedFrom` lists the sources this one repeats (a chart redrawn from a book), so a copy is not counted as a second witness |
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
| `links` | `[{teacher, student, kind, source?, confidence?, doubt?, stance?, succession?, note?}]`; no `source` = the first listed |

Link kinds: `disciple` and `student` make a line; `legendary` is a traditional attribution;
`uncertain` is disputed; `informal`, `exchange` and `other-art` are ties that are not teaching in
this art. A lineage is a graph: a person may have several teachers. No one is their own teacher.

How to read a link as evidence. Its `source` states it; sources named in its note after "Also:" say
the same, and a source in brackets is cited for the words beside it. `disciple` is formal discipleship
as a source states it; `student` is being taught, with "Family." in the note for teaching inside a
family; `legendary` only reports a tradition; `uncertain` is a claim that sources dispute. A chain of
names on a school's page is that page's claim, not proof that each taught the next in person.

`stance` says what each of the link's own sources (its `source` or one named in its note) does with it:
`supports` (says it happened), `disputes` (says it did not), `reports` (passes the story on and takes
no side). Leave it out when every source simply states the link. A link a source disputes shows
"disputed" beside it. `succession: true` marks a `student` or `disciple` link whose sources name the
student the teacher's successor or heir; it shows "named successor". The kinds of tie, in short:
formal discipleship `disciple`; direct study `student`; succession `succession: true`; family
"Family." at the start of the note; influence or pointers without teaching in this art `informal`;
institutional membership is not a link (a school or association is named in the note). A disciple
accepted after the teacher's death is not in the data yet; it would be `informal` with a note.

`doubt: chronology` marks a `student` or `disciple` link that the sources draw although the two
people's years leave no room for it (the teacher died before the student was born or grown). The link
stays, because the wiki records what sources say; its note says what does not fit. Years are compared
under every reading (`otherYears`), so a link fails the check only when no reading allows it.

## The audit

`npm run audit` (`scripts/audit.mjs`) sets the records against each other. `npm run check` fails on:
a teaching cycle; a student born after the teacher died with no `doubt` mark; a lineage's years for a
person that are not among the person's readings; the same teacher and student twice on one source;
two people sharing a Chinese name who are not declared `distinctFrom` each other. It only reports:
links that fit under some readings of the years, students under ten at a teacher's death, two people
drawn as each other's teacher, a name in a book that matches a person by its characters, how many
links have no dates to compare, links that rest only on forums and encyclopedias (a source that
repeats another by `derivedFrom` counts once), links one of their own sources disputes, and how many
links are marked as a succession.

## The data file

`/data/v1.json` is frozen in shape: readers check it strictly. `/data/v2.json` holds every field
above, and each link in it names its `source` outright and lists the sources its note cites (`cited`);
it carries `doubt`, `stance` and `succession`, and `family: true` for a link whose note opens "Family.".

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

A chart's links as it draws them, for charts with no author or sources (for example an
anonymous web page). Fields: `id`, `title`, `hanzi`, `author`, `year` with `yearSource`, `summary`,
`history` (`{text, source}`: where the chart appeared and when, in the wiki's own words), `read`
(links to the original, never a copy), `sources`, and `claims` shaped like a book's
(`{teacher, student, kind, note, source}`, a person by `id` or by `name` and `hanzi`). Shown at
`/unverified/<id>/`, each link set against every lineage. A link moves into a lineage only when
another source says the same; it then cites the chart with "Also:" (an open source only, never a
members-only one) and is removed from the chart's file.

## `hidden.yaml`: people kept in the data but not shown

`hidden: [{id, since, reason}]`. A listed person keeps their record and links in `people.yaml` and the
lineage files, but the build leaves them out of everything: no page, no search entry, no place on a
chart, not in `/data/v1.json` or `/data/v2.json`, `/recent/` or the sitemap. Every link that names
them goes with them, and so does a source that backed only those links. `scripts/check-text.mjs`
fails if a built page or data file still names them. Removing the entry brings them back unchanged.
Used while a person's request (a correction, a removal) is being settled with the maintainer.
