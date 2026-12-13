// The audit: what the data says when its records are set against each other (issue #114).
// `audit(d)` returns { errors, warnings, report }. Errors fail the data check (and so CI); warnings
// are leads for research, printed by `npm run audit`.
//
// Errors
//   - a teaching cycle (A taught B ... taught A) longer than two people;
//   - a student or disciple link whose student was born after the teacher died under every reading of
//     their years, unless the link is marked `doubt: chronology` (and says why in its note);
//   - a lineage's years for a person that differ from the person's own, with no `otherYears` entry
//     that names a source for them;
//   - the same teacher and student twice in one lineage on the same source;
//   - two people with the same Chinese name, unless each lists the other in `distinctFrom`.
// Warnings
//   - a link that fits only under some readings of the years, or leaves the student under ten;
//   - two people who taught each other (reviewed apart from cycles);
//   - a name in a book's or chart's claims that matches a person by its Chinese characters;
//   - links that rest only on forums and encyclopedias (a source that repeats another counts once);
//   - links that one of their own sources disputes (`stance`).
import { pathToFileURL } from "node:url";

export const LINE_KINDS = new Set(["student", "disciple"]);
/** What a source does with a link it mentions (`stance`): says it happened, says it did not, or only passes the story on. */
export const STANCES = ["supports", "disputes", "reports"];
/** The family tie a note opens with ("Family. Son."): format 2 says it outright as `family: true`. */
export const isFamily = (k) => /^Family\b/.test(String(k?.note ?? ""));
/** A student younger than this when the teacher died is worth a second look. */
export const YOUNGEST = 10;

const HAN = /^[\p{Script=Han}·]+$/u;
const FORUM = /(^|\.)(rumsoakedfist\.org|martialtalk\.com|forum\.kungfumagazine\.com|taiji-forum\.com|reddit\.com)$/;
const ENCYCLOPEDIA = /(^|\.)(wikipedia\.org|wikidata\.org|baike\.baidu\.com|everybodywiki\.com)$/;
const hostOf = (u) => { try { return new URL(u).host; } catch { return ""; } };
/** forum, encyclopedia or other: what kind of testimony a source is. */
export const sourceClass = (s) => {
  const h = hostOf(s?.foundAt ?? s?.url ?? "");
  if (FORUM.test(h) || /^r\//.test(String(s?.creators ?? ""))) return "forum";
  return ENCYCLOPEDIA.test(h) ? "encyclopedia" : "other";
};

/** Every reading of a person's years: their own, then `otherYears`. [{born?, died?, sources}] */
export function readingsOf(p) {
  const out = [];
  if (p?.born || p?.died) out.push({ born: p.born, died: p.died, sources: [p.bornSource, p.yearsSource].filter(Boolean) });
  for (const o of p?.otherYears ?? []) out.push({ born: o.born, died: o.died, precision: o.precision, sources: o.sources ?? [] });
  return out;
}

/** The sources a link names: its own (or the lineage's first), then every source its note cites. */
export function linkSources(l, k) {
  const ids = new Map((l.sources ?? []).map((s) => [String(s.id).toLowerCase(), s.id]));
  const main = k.source ?? l.sources?.[0]?.id;
  const cited = [];
  for (const m of String(k.note ?? "").matchAll(/[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*/g)) {
    const id = ids.get(m[0].toLowerCase());
    // "S2" and "cfi-dai-history" are ids; a plain word that happens to be an id ("wikidata") counts too.
    if (id && id !== main && !cited.includes(id)) cited.push(id);
  }
  return { source: main, cited };
}

/** The ids left when a source that repeats another (`derivedFrom`) given in the same list is dropped. */
export function independentSources(l, ids) {
  const by = new Map((l.sources ?? []).map((s) => [s.id, s]));
  return ids.filter((id) => !(by.get(id)?.derivedFrom ?? []).some((from) => from !== id && ids.includes(from)));
}

export function audit(d) {
  const errors = [];
  const warnings = [];
  const people = new Map(d.people.map((p) => [p.id, p]));
  const name = (id) => people.get(id)?.name ?? id;

  // ---- Years: every reading has a source; a lineage's own years are one of the readings.
  for (const { file, doc: l } of d.lineages) {
    for (const m of l.people ?? []) {
      const p = people.get(m.id);
      if (!p || (m.born == null && m.died == null)) continue;
      const rs = readingsOf(p);
      if (!rs.length) continue; // the lineage's years are the only ones: shown as this lineage's
      // A reading that lacks a year does not contradict a lineage that gives it.
      const fits = rs.some((r) => (m.born == null || r.born == null || r.born === m.born) && (m.died == null || r.died == null || r.died === m.died));
      if (!fits)
        errors.push(`${file}: ${m.id}: years ${m.born ?? "?"}–${m.died ?? "?"} differ from ${d.peopleFile} (${rs.map((r) => `${r.born ?? "?"}–${r.died ?? "?"}`).join(", ")}); add them to the person's otherYears with their source`);
    }
  }

  // ---- Chronology of teaching links.
  const chronology = [];
  let dated = 0;
  let line = 0;
  for (const { file, doc: l } of d.lineages) {
    const members = new Map((l.people ?? []).map((m) => [m.id, m]));
    const deaths = (id) => [...new Set([...readingsOf(people.get(id)).map((r) => r.died), members.get(id)?.died].filter((y) => y != null))];
    const births = (id) => [...new Set([...readingsOf(people.get(id)).map((r) => r.born), members.get(id)?.born].filter((y) => y != null))];
    for (const k of l.links ?? []) {
      if (!LINE_KINDS.has(k.kind)) continue;
      line++;
      const td = deaths(k.teacher);
      const sb = births(k.student);
      if (!td.length || !sb.length) continue;
      dated++;
      const first = td[0] - sb[0]; // the people's own years, as their pages show them
      const best = Math.max(...td) - Math.min(...sb);
      if (first >= YOUNGEST && best >= YOUNGEST) continue;
      const at = `${file}: ${k.teacher} -> ${k.student}`;
      const years = `${name(k.teacher)} died ${td.join(" or ")}, ${name(k.student)} born ${sb.join(" or ")}`;
      const status = best < 0 ? "impossible" : first < 0 ? "other-dates-only" : "young";
      chronology.push({ lineage: l.id, teacher: k.teacher, student: k.student, status, gap: first, best, doubt: k.doubt ?? null });
      if (status === "impossible" && k.doubt !== "chronology")
        errors.push(`${at}: the student was born after the teacher died (${years}). Check the people and the years; if the sources do say so, keep the link, mark it \`doubt: chronology\` and say in its note what does not fit`);
      else if (status === "other-dates-only" && !k.doubt) warnings.push(`${at}: fits only under some readings of the years (${years})`);
      else if (status === "young" && !k.doubt) warnings.push(`${at}: the student was under ${YOUNGEST} when the teacher died (${years})`);
    }
  }
  for (const { file, doc: l } of d.lineages)
    for (const k of l.links ?? []) {
      if (k.doubt == null) continue;
      const at = `${file}: ${k.teacher} -> ${k.student}`;
      if (k.doubt !== "chronology") errors.push(`${at}: doubt must be "chronology"`);
      if (!k.note) errors.push(`${at}: a doubted link says in its note what does not fit`);
    }

  // ---- Teaching cycles, over every lineage together. Two people who taught each other are listed apart.
  const next = new Map();
  for (const { doc: l } of d.lineages)
    for (const k of l.links ?? []) {
      if (!LINE_KINDS.has(k.kind) || k.teacher === k.student) continue;
      if (!next.has(k.teacher)) next.set(k.teacher, new Set());
      next.get(k.teacher).add(k.student);
    }
  const reciprocal = [];
  for (const [a, set] of next) for (const b of set) if (a < b && next.get(b)?.has(a)) reciprocal.push([a, b]);
  for (const [a, b] of reciprocal) warnings.push(`${a} and ${b} are each drawn as the other's teacher: review (an exchange link has no direction)`);
  const isReciprocal = (a, b) => next.get(b)?.has(a);
  const state = new Map(); // 1 = on the path, 2 = done
  const cycles = [];
  const walk = (id, path) => {
    state.set(id, 1);
    path.push(id);
    for (const s of next.get(id) ?? []) {
      if (isReciprocal(id, s)) continue;
      if (state.get(s) === 1) cycles.push([...path.slice(path.indexOf(s)), s]);
      else if (!state.has(s)) walk(s, path);
    }
    path.pop();
    state.set(id, 2);
  };
  for (const id of next.keys()) if (!state.has(id)) walk(id, []);
  for (const c of cycles) errors.push(`a teaching cycle: ${c.join(" -> ")}`);

  // ---- The same pair twice in one lineage: each time on a source of its own.
  const repeated = [];
  for (const { file, doc: l } of d.lineages) {
    const seen = new Map();
    for (const k of l.links ?? []) {
      const key = `${k.teacher} -> ${k.student}`;
      seen.set(key, [...(seen.get(key) ?? []), k.source ?? l.sources?.[0]?.id]);
    }
    for (const [key, srcs] of seen) {
      if (srcs.length < 2) continue;
      repeated.push({ lineage: l.id, pair: key, sources: srcs });
      if (new Set(srcs).size < srcs.length) errors.push(`${file}: ${key} is drawn twice on the same source; keep one link`);
    }
  }

  // ---- Namesakes: the same Chinese name on two people.
  const byHan = new Map();
  for (const p of d.people) for (const a of new Set(p.alsoKnownAs ?? [])) if (HAN.test(a)) byHan.set(a, [...(byHan.get(a) ?? []), p.id]);
  const namesakes = [];
  for (const [han, ids] of byHan) {
    if (ids.length < 2) continue;
    namesakes.push({ han, ids });
    for (const a of ids) for (const b of ids)
      if (a !== b && !(people.get(a).distinctFrom ?? []).includes(b))
        errors.push(`${d.peopleFile}: ${a} and ${b} share the name ${han}: merge them if sources show one person, or list each in the other's distinctFrom`);
  }
  for (const p of d.people) for (const o of p.distinctFrom ?? []) {
    if (!people.has(o)) errors.push(`${d.peopleFile}: ${p.id}: distinctFrom names unknown person ${o}`);
    else if (!(people.get(o).distinctFrom ?? []).includes(p.id)) errors.push(`${d.peopleFile}: ${p.id}: distinctFrom ${o} is not answered by ${o}`);
  }

  // ---- Names in books and unverified charts that match a person by their Chinese characters.
  const matches = [];
  for (const kind of ["books", "unverified"])
    for (const { file, doc } of d[kind] ?? [])
      for (const k of doc.claims ?? [])
        for (const x of [k.teacher, k.student])
          if (x && !x.id && x.hanzi && byHan.has(x.hanzi)) {
            matches.push({ file, name: x.name, han: x.hanzi, ids: byHan.get(x.hanzi) });
            warnings.push(`${file}: ${x.name} ${x.hanzi} may be ${byHan.get(x.hanzi).join(" or ")}: check the teacher, then use the id`);
          }

  // ---- Links that rest only on forums and encyclopedias.
  const thin = [];
  for (const { doc: l } of d.lineages) {
    const src = new Map((l.sources ?? []).map((s) => [s.id, s]));
    let n = 0;
    for (const k of l.links ?? []) {
      const { source, cited } = linkSources(l, k);
      if (independentSources(l, [source, ...cited]).every((id) => src.has(id) && sourceClass(src.get(id)) !== "other")) n++;
    }
    if (n) thin.push({ lineage: l.id, links: n, of: (l.links ?? []).length });
  }

  // ---- Links that one of their own sources disputes, and links marked as a succession.
  const disputed = [];
  let successions = 0;
  for (const { doc: l } of d.lineages)
    for (const k of l.links ?? []) {
      if (k.succession) successions++;
      const against = Object.entries(k.stance ?? {}).filter(([, v]) => v === "disputes").map(([id]) => id);
      if (against.length) {
        disputed.push({ lineage: l.id, teacher: k.teacher, student: k.student, sources: against });
        warnings.push(`${l.id}: ${k.teacher} -> ${k.student} is disputed by ${against.join(", ")}`);
      }
    }

  return {
    errors,
    warnings,
    report: { lineLinks: line, datedLinks: dated, chronology, reciprocal, repeated, namesakes, matches, thin, disputed, successions },
  };
}

// `node scripts/audit.mjs`: the whole report.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { loadData } = await import("./data.mjs");
  const { errors, warnings, report: r } = audit(loadData());
  const list = (title, rows) => console.log(`\n${title} (${rows.length})\n` + rows.map((x) => `  - ${x}`).join("\n"));
  console.log(`Teaching links: ${r.lineLinks}; with a teacher's death and a student's birth to compare: ${r.datedLinks} (${r.lineLinks - r.datedLinks} cannot be checked for dates).`);
  list("Chronology", r.chronology.map((c) => `${c.lineage}: ${c.teacher} -> ${c.student}: ${c.status}, ${c.gap} years${c.doubt ? `, marked doubt: ${c.doubt}` : ""}`));
  list("The same pair on several sources", r.repeated.map((x) => `${x.lineage}: ${x.pair} (${x.sources.join(", ")})`));
  list("Same Chinese name, kept apart", r.namesakes.map((x) => `${x.han}: ${x.ids.join(", ")}`));
  list("Links a source disputes", r.disputed.map((x) => `${x.lineage}: ${x.teacher} -> ${x.student} (${x.sources.join(", ")})`));
  console.log(`\nLinks marked as a succession: ${r.successions}`);
  list("Links resting only on forums and encyclopedias", r.thin.map((x) => `${x.lineage}: ${x.links} of ${x.of}`));
  list("Warnings", warnings);
  list("Errors", errors);
  process.exit(errors.length ? 1 : 0);
}
