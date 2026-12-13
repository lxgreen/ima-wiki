// The audit's rules on small made-up data, then the cases of issue #114 on the real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { audit, linkSources, readingsOf, independentSources, isFamily } from "./audit.mjs";
import { makeBundle } from "./bundle.mjs";
import { loadData } from "./data.mjs";

const data = (people, links, extra = {}) => ({
  peopleFile: "data/people.yaml",
  people,
  lineages: [{ file: "data/lineages/x.yaml", doc: { id: "x", sources: [{ id: "chart" }, { id: "book" }], people: people.map((p) => ({ id: p.id })), links, ...extra } }],
  books: [],
  unverified: [],
});
const P = (id, born, died, more = {}) => ({ id, name: id, ...(born ? { born } : {}), ...(died ? { died } : {}), yearsSource: "s", ...more });

test("a student born after the teacher died fails, unless the link is marked and says why", () => {
  const people = [P("a", 1600, 1650), P("b", 1700, 1760)];
  assert.match(audit(data(people, [{ teacher: "a", student: "b", kind: "disciple" }])).errors.join("\n"), /born after the teacher died/);
  assert.match(audit(data(people, [{ teacher: "a", student: "b", kind: "disciple", doubt: "chronology" }])).errors.join("\n"), /says in its note/);
  assert.deepEqual(audit(data(people, [{ teacher: "a", student: "b", kind: "disciple", doubt: "chronology", note: "The dates do not fit." }])).errors, []);
});

test("a legend or a disputed link is not held to the dates", () => {
  const people = [P("a", 1600, 1650), P("b", 1700, 1760)];
  for (const kind of ["legendary", "uncertain", "exchange"]) assert.deepEqual(audit(data(people, [{ teacher: "a", student: "b", kind }])).errors, []);
});

test("another reading of the years that fits turns the failure into a warning", () => {
  const people = [P("a", 1588, 1662, { otherYears: [{ born: 1602, died: 1683, sources: ["s2"] }] }), P("b", 1665, 1698)];
  const r = audit(data(people, [{ teacher: "a", student: "b", kind: "disciple" }]));
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings.join("\n"), /fits only under some readings/);
  assert.equal(r.report.chronology[0].status, "other-dates-only");
});

test("a student under ten at the teacher's death is a warning", () => {
  const r = audit(data([P("a", 1848, 1900), P("b", 1895, 1970)], [{ teacher: "a", student: "b", kind: "student" }]));
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings.join("\n"), /under 10/);
});

test("a lineage's own years must be one of the person's readings", () => {
  const d = data([P("a", 1836, 1906)], []);
  d.lineages[0].doc.people = [{ id: "a", born: 1849, died: 1913 }];
  assert.match(audit(d).errors.join("\n"), /otherYears/);
  d.people[0].otherYears = [{ born: 1849, died: 1913, sources: ["x/book"] }];
  assert.deepEqual(audit(d).errors, []);
});

test("a teaching cycle fails; two people who taught each other are only listed", () => {
  const people = [P("a"), P("b"), P("c")];
  const k = (teacher, student) => ({ teacher, student, kind: "student" });
  assert.match(audit(data(people, [k("a", "b"), k("b", "c"), k("c", "a")])).errors.join("\n"), /teaching cycle/);
  const r = audit(data(people, [k("a", "b"), k("b", "a")]));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.report.reciprocal, [["a", "b"]]);
});

test("the same pair twice needs two sources", () => {
  const people = [P("a"), P("b")];
  const ok = [{ teacher: "a", student: "b", kind: "disciple" }, { teacher: "a", student: "b", kind: "student", source: "book" }];
  assert.deepEqual(audit(data(people, ok)).errors, []);
  assert.equal(audit(data(people, ok)).report.repeated.length, 1);
  assert.match(audit(data(people, [ok[0], { ...ok[1], source: "chart" }])).errors.join("\n"), /twice on the same source/);
});

test("two people with one Chinese name are merged or declared distinct", () => {
  const a = P("a", 0, 0, { alsoKnownAs: ["李永光"] });
  const b = P("b", 0, 0, { alsoKnownAs: ["李永光"] });
  assert.match(audit(data([a, b], [])).errors.join("\n"), /share the name/);
  assert.deepEqual(audit(data([{ ...a, distinctFrom: ["b"] }, { ...b, distinctFrom: ["a"] }], [])).errors, []);
});

test("a link's sources: its own or the first listed, then those its note cites", () => {
  const l = { sources: [{ id: "chart" }, { id: "book" }, { id: "s2" }] };
  assert.deepEqual(linkSources(l, { note: "Also: S2, book (his son)." }), { source: "chart", cited: ["s2", "book"] });
  assert.deepEqual(linkSources(l, { source: "book", note: "As the book has it [chart]." }), { source: "book", cited: ["chart"] });
});

test("a source that repeats another counts once", () => {
  const l = { sources: [{ id: "chart" }, { id: "redrawn", derivedFrom: ["chart"] }, { id: "book" }] };
  assert.deepEqual(independentSources(l, ["redrawn", "chart", "book"]), ["chart", "book"]);
  assert.deepEqual(independentSources(l, ["redrawn", "book"]), ["redrawn", "book"]);
});

test("a link a source disputes is listed; family comes from the note", () => {
  const people = [P("a"), P("b")];
  const r = audit(data(people, [{ teacher: "a", student: "b", kind: "student", stance: { chart: "supports", book: "disputes" }, note: "Also: book." }]));
  assert.deepEqual(r.report.disputed, [{ lineage: "x", teacher: "a", student: "b", sources: ["book"] }]);
  assert.ok(isFamily({ note: "Family. Son." }) && !isFamily({ note: "Not family." }));
});

// ---- The real data: the cases the audit of 2026-12 found stay decided.
const d = loadData();
const real = audit(d);
const lineage = (id) => d.lineages.find((l) => l.doc.id === id).doc;
const link = (l, teacher, student) => lineage(l).links.filter((k) => k.teacher === teacher && k.student === student);

test("the data passes the audit", () => assert.deepEqual(real.errors, []));

test("Cao Jiwu: the three links whose dates do not fit are kept and marked", () => {
  for (const student of ["dai-longbang", "ma-xueli", "dai-erlu"]) {
    const [k] = link("xingyi-xinyi", "cao-jiwu", student);
    assert.equal(k.doubt, "chronology", student);
    assert.match(k.note, /dates do not fit/);
  }
  assert.equal(real.report.chronology.find((c) => c.teacher === "cao-jiwu" && c.student === "dai-erlu").status, "impossible");
  // Ji Longfeng's other years (1602–1683) allow the first link: no mark, a warning only.
  assert.equal(link("xingyi-xinyi", "ji-longfeng", "cao-jiwu")[0].doubt, undefined);
  assert.equal(real.report.chronology.find((c) => c.teacher === "ji-longfeng" && c.student === "cao-jiwu").status, "other-dates-only");
});

test("people with rival years carry each reading with its source", () => {
  const ids = ["cao-jiwu", "ji-longfeng", "chan-wah-shun", "dai-longbang", "hao-weizhen", "leung-bik", "li-yiyu", "shi-suxi", "sun-lutang", "tit-kiu-saam", "wong-kei-ying", "wu-taikwei", "wu-yinghua", "zhou-jingxuan"];
  for (const id of ids) {
    const rs = readingsOf(d.people.find((p) => p.id === id));
    assert.ok(rs.length >= 2, id);
    for (const r of rs) assert.ok(r.sources.length, id);
  }
});

test("Sun Lutang's Bagua manual names Song Yongxiang and Feng Junyi by id", () => {
  const book = d.books.find((b) => b.doc.id === "sun-lutang-baguaquan-xue").doc;
  const has = (teacher, student) => book.claims.some((k) => k.teacher.id === teacher && k.student.id === student);
  assert.ok(has("dong-haichuan", "song-yongxiang"));
  assert.ok(has("cheng-tinghua", "feng-junyi"));
  assert.ok(!real.report.matches.some((m) => /sun-lutang-baguaquan-xue/.test(m.file)));
});

test("the two Li Yongguang stay two people", () => {
  assert.deepEqual(real.report.namesakes.find((n) => n.han === "李永光").ids, ["li-yongguang", "li-yongguang-wudang"]);
});

test("the seven Baguazhang links of the national heritage registry are in", () => {
  for (const s of ["zhuang-hui", "shang-yu", "han-yanwu", "ren-shouran"]) assert.equal(link("baguazhang", "liu-jingnru", s)[0]?.source, "ihchina-liu-jingru", s);
  for (const s of ["sun-huixiang", "wang-deming", "ge-chunyan"]) assert.equal(link("baguazhang", "sun-zhijun", s)[0]?.source, "ihchina-sun-zhijun", s);
});

test("the data file: format 1 keeps its shape, format 2 names every source", () => {
  const v1 = makeBundle(d, "https://example.org", 1);
  const v2 = makeBundle(d, "https://example.org", 2);
  const linkKeys = new Set(["teacher", "student", "kind", "confidence", "source", "note"]);
  for (const l of v1.lineages) for (const k of l.links) for (const key of Object.keys(k)) assert.ok(linkKeys.has(key), `v1 link field ${key}`);
  for (const p of v1.people.people) assert.ok(!("otherYears" in p) && !("distinctFrom" in p) && !("bornSource" in p));
  for (const l of v2.lineages) {
    const ids = new Set(l.sources.map((s) => s.id));
    for (const k of l.links) {
      assert.ok(ids.has(k.source), `${l.id}: ${k.teacher} -> ${k.student} has no source`);
      for (const c of k.cited ?? []) assert.ok(ids.has(c));
    }
  }
  // The chart's 359 links say so themselves, and the chart's credit and licence travel with them.
  const xy = v2.lineages.find((l) => l.id === "xingyi-xinyi");
  assert.ok(xy.links.filter((k) => k.source === "xingyi-lineage-chart").length >= 359);
  assert.equal(xy.license, "CC-BY-SA-4.0");
  assert.deepEqual(xy.sources[0].creators, ["Nitzan Oren", "Jonathan Bluestein"]);
  assert.equal(xy.links.find((k) => k.teacher === "cao-jiwu" && k.student === "dai-erlu").doubt, "chronology");
  assert.equal(v2.people.people.find((p) => p.id === "cao-jiwu").otherYears.length, 3);
});

test("format 2 says what each source does with a link, successions and family ties", () => {
  const v2 = makeBundle(d, "https://example.org", 2);
  const links = (id) => v2.lineages.find((l) => l.id === id).links;
  const xy = links("xingyi-xinyi");
  assert.equal(xy.find((k) => k.teacher === "li-kuiyuan" && k.student === "sun-lutang").stance["brennan-qyz"], "supports");
  assert.equal(xy.find((k) => k.teacher === "cao-jiwu" && k.student === "dai-longbang").stance["enwp-cao-jiwu"], "disputes");
  assert.equal(links("taijiquan").find((k) => k.teacher === "tian-zhaolin" && k.student === "tian-yingjia").succession, true);
  assert.equal(links("taijiquan").find((k) => k.teacher === "tian-zhaolin" && k.student === "tian-yingjia").family, true);
  assert.ok(real.report.successions >= 14);
});
