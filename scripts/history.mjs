// Reads the repository's history for the "Recently added" page, the Atom feed, the citation's data
// version and the contributors list. Each change merged into main is one entry: what it added
// (teachers, lineages, curricula, texts, bios) and which lineage, curriculum and text pages it changed.
// Built from git only, so contributors keep nothing by hand. Without git history (a shallow clone
// that cannot be deepened) it returns no entries, and the build still works.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { ROOT, hiddenIds } from "./data.mjs";

// People in data/hidden.yaml never show in the history either (not as added, not as a merged-away name).
const HIDDEN = hiddenIds();
// Their names (other than names a shown person also has): a change whose title names them is left out.
const HIDDEN_NAMES = (() => {
  try {
    const all = parse(readFileSync(join(ROOT, "data", "people.yaml"), "utf8"))?.people ?? [];
    const namesOf = (p) => [p.name, ...(p.alsoKnownAs ?? [])].filter(Boolean);
    const shown = new Set(all.filter((p) => !HIDDEN.has(p.id)).flatMap(namesOf));
    return all.filter((p) => HIDDEN.has(p.id)).flatMap(namesOf).filter((n) => n.length > 3 && !shown.has(n));
  } catch {
    return [];
  }
})();

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] });
const tryGit = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};

const KINDS = [
  ["lineages", "data/lineages/"],
  ["curricula", "data/curricula/"],
  ["books", "data/books/"],
  ["bios", "data/bios/"],
];

function idsAt(commit) {
  const out = { people: new Map() };
  const yaml = tryGit("show", `${commit}:data/people.yaml`);
  if (yaml) {
    try {
      for (const p of parse(yaml)?.people ?? []) if (p?.id && !HIDDEN.has(p.id)) out.people.set(p.id, p.name);
    } catch {}
  }
  const files = (tryGit("ls-tree", "-r", "--name-only", commit, "data/") ?? "").split("\n");
  for (const [kind, dir] of KINDS)
    out[kind] = new Set(files.filter((f) => f.startsWith(dir) && f.endsWith(".yaml")).map((f) => f.slice(dir.length, -5)));
  return out;
}

// A GitHub no-reply address carries the login ("123+login@users.noreply.github.com"); other
// addresses are never shown, only used to tell people apart.
const loginOf = (email) => /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/.exec(email)?.[1] ?? null;
const isBot = (name, email) => /noreply@anthropic\.com$|\[bot\]@|^github-actions/i.test(`${email}`) || /\[bot\]$/.test(name) || name === "Claude";

export function readHistory() {
  if (tryGit("rev-parse", "--is-shallow-repository")?.trim() === "true") tryGit("fetch", "--unshallow", "--quiet");
  // The data version: the last commit that changed data/, so a site-only change keeps citations the same.
  const head = tryGit("log", "-1", "--format=%H", "HEAD", "--", "data/")?.trim() || null;
  const headDate = head ? tryGit("show", "-s", "--format=%cI", head)?.trim() : null;
  const log = tryGit("log", "--first-parent", "--reverse", "--format=%H%x1f%cI%x1f%s%x1f%b%x1e", "HEAD");
  if (!head || !log || tryGit("rev-parse", "--is-shallow-repository")?.trim() === "true")
    return { head, headDate, entries: [], contributors: [], gone: new Map() };

  const commits = log.split("\x1e").map((r) => r.trim()).filter(Boolean).map((r) => {
    const [hash, date, subject, body] = r.split("\x1f");
    const pr = /^Merge pull request #(\d+)/.exec(subject);
    const title = pr ? `${(body ?? "").split("\n").find((x) => x.trim()) ?? subject} (#${pr[1]})` : subject;
    // A commit title may name a data id in brackets, "(kfil-poo-yee)": readers see no ids, so drop it.
    const clean = title.replace(/\s*\((?:[a-z0-9]+-)+[a-z0-9]+(?:,\s*(?:[a-z0-9]+-)+[a-z0-9]+)*\)/g, "");
    return { hash, date, title: clean.trim() };
  });

  const entries = [];
  const gone = new Map(); // person ids removed (merged into another record): id -> name they had
  let prev = { people: new Map(), lineages: new Set(), curricula: new Set(), books: new Set(), bios: new Set() };
  for (const c of commits) {
    const touched = (tryGit("diff", "--name-only", `${c.hash}^1`, c.hash, "--", "data/") ?? tryGit("show", "--name-only", "--format=", c.hash, "--", "data/") ?? "")
      .split("\n").filter(Boolean);
    if (!touched.length) continue;
    const now = idsAt(c.hash);
    const added = {
      people: [...now.people.keys()].filter((id) => !prev.people.has(id)),
      lineages: [...now.lineages].filter((id) => !prev.lineages.has(id)),
      curricula: [...now.curricula].filter((id) => !prev.curricula.has(id)),
      books: [...now.books].filter((id) => !prev.books.has(id)),
      bios: [...now.bios].filter((id) => !prev.bios.has(id)),
    };
    const changed = {};
    for (const [kind, dir] of KINDS)
      changed[kind] = touched.filter((f) => f.startsWith(dir) && f.endsWith(".yaml")).map((f) => f.slice(dir.length, -5)).filter((id) => now[kind].has(id) && !added[kind].includes(id));
    for (const [id, name] of prev.people) if (!now.people.has(id)) gone.set(id, name);
    for (const id of added.people) gone.delete(id);
    if (!HIDDEN_NAMES.some((n) => c.title.includes(n))) entries.push({ ...c, added, changed, people: touched.includes("data/people.yaml") });
    prev = now;
  }

  // Contributors: commit authors and Co-authored-by lines, people only, by GitHub login when known
// (the page shows the login, not the git name, which may be a real name the person never gave).
  const who = new Map();
  const add = (name, email, date) => {
    name = name.trim();
    email = email.trim().toLowerCase();
    if (!name || isBot(name, email)) return;
    const login = loginOf(email);
    const key = login ? `@${login.toLowerCase()}` : name.toLowerCase();
    const cur = who.get(key) ?? { name, login, first: date, count: 0 };
    cur.count++;
    if (date < cur.first) cur.first = date;
    who.set(key, cur);
  };
  // Suggested-by: someone who sent the change through the suggestion form, with no GitHub account:
  // "Suggested-by: Wang Lei (#61)", by the name they gave and nothing else.
  for (const r of (tryGit("log", "--format=%an%x1f%ae%x1f%cI%x1f%(trailers:key=Co-authored-by,valueonly,separator=%x1d)%x1f%(trailers:key=Suggested-by,valueonly,separator=%x1d)%x1e", "HEAD") ?? "").split("\x1e")) {
    const [name, email, date, co, sug] = r.trim().split("\x1f");
    if (!name) continue;
    add(name, email, date);
    for (const t of (co ?? "").split("\x1d")) {
      const m = /^(.*?)\s*<([^>]+)>/.exec(t.trim());
      if (m) add(m[1], m[2], date);
    }
    for (const t of (sug ?? "").split("\x1d")) {
      const n = t.replace(/\s*\(#\d+\)\s*$/, "").trim();
      if (n && !/^a reader$/i.test(n)) add(n, "", date);
    }
  }
  const contributors = [...who.values()].sort((a, b) => a.first.localeCompare(b.first));
  return { head, headDate, entries: entries.reverse(), contributors, gone };
}
