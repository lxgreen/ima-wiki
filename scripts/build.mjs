// Builds the static site into dist/: a page per lineage, person, curriculum and article, an index,
// and search.json for the search box. No framework: plain HTML strings, one stylesheet, one script.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { marked } from "marked";
import { loadData, ROOT, splitItem } from "./data.mjs";
import { writeBundle, BUNDLE_PATH } from "./bundle.mjs";

const REPO = "https://github.com/lxgreen/ima-wiki";
const OUT = join(ROOT, "dist");
const d = loadData();
if (d.errors.length) throw new Error(d.errors.join("\n"));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, "site/assets"), join(OUT, "assets"), { recursive: true });
cpSync(join(ROOT, "site/style.css"), join(OUT, "assets/style.css"));
cpSync(join(ROOT, "site/app.js"), join(OUT, "assets/app.js"));
if (existsSync(join(ROOT, "data/photos"))) cpSync(join(ROOT, "data/photos"), join(OUT, "photos"), { recursive: true, filter: (f) => !f.endsWith(".md") });
const THEME_SCRIPT = `try{if(localStorage.getItem("theme")==="yin")document.documentElement.dataset.theme="yin"}catch(e){}`;
const ver = (f) => createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex").slice(0, 10);
const CSS_V = ver("site/style.css");
const JS_V = ver("site/app.js");
const themeHash = createHash("sha256").update(THEME_SCRIPT).digest("base64");
writeFileSync(join(OUT, "_headers"), readFileSync(join(ROOT, "site/_headers"), "utf8").replace("sha256-INLINE", `sha256-${themeHash}`));

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---- Indexes -------------------------------------------------------------------------------

const people = new Map(d.people.map((p) => [p.id, p]));
const lineages = d.lineages.map((l) => l.doc);
const lineageFile = new Map(d.lineages.map((l) => [l.doc.id, l.file]));
/** person id -> [{ lineage, member }] */
const memberships = new Map();
for (const l of lineages)
  for (const m of l.people ?? []) {
    if (!memberships.has(m.id)) memberships.set(m.id, []);
    memberships.get(m.id).push({ lineage: l, member: m });
  }
/** person id -> curricula placed under them */
const curriculaUnder = new Map();
for (const { doc } of d.curricula)
  for (const t of doc.taughtIn ?? [])
    if (t.person) curriculaUnder.set(t.person, [...(curriculaUnder.get(t.person) ?? []), doc]);

const peopleSource = new Map(d.peopleSources.map((s) => [s.id, s]));
const sourceOf = (key) => {
  if (peopleSource.has(key)) return peopleSource.get(key);
  const [lin, sid] = key.split("/");
  return lineages.find((l) => l.id === lin)?.sources?.find((s) => s.id === sid);
};

const bios = new Map(d.bios.map((b) => [b.doc.id, b]));

const licenceOf = (l) => l.license ?? "CC0-1.0";
const LICENCE = {
  "CC0-1.0": { name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
  "CC-BY-SA-4.0": { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
};

// ---- Pieces --------------------------------------------------------------------------------

const personUrl = (id) => `/people/${id}/`;
const personLink = (id) => `<a href="${personUrl(id)}">${esc(people.get(id)?.name ?? id)}</a>`;
const years = (x, text = esc) =>
  x.years ? text(x.years) : x.born || x.died ? `${x.born ?? "?"}–${x.died ?? ""}` : "";

// Lineage notes cite sources inline: "[S11]", "[S10][S14]", "[S11, unchecked]", "[cdk-ben-lo]" or a
// bare "Also: S14, S20". refText(l, base) escapes such a text and turns each ref that names one of the
// lineage's sources into a small link to that entry of its source list (base: "" on the lineage page,
// the lineage's URL elsewhere); a bracketed id that only another lineage lists links there. Brackets
// become a superscript; a bare ref stays a word in the sentence. Anything else stays plain text.
const REF = /(\s?)\[([^\]\s,]+)(,[^\]]*)?\]|\b([Ss]\d+[a-z]?)\b/g;
const refLink = (s, label, href) =>
  `<a class="ref" href="${href}#src-${esc(s.id)}" title="${esc(s.title)}" aria-label="source ${esc(label)}">${esc(label)}</a>`;
const lineageSource = new Map();
for (const l of lineages)
  for (const s of l.sources ?? []) if (!lineageSource.has(s.id.toLowerCase())) lineageSource.set(s.id.toLowerCase(), { s, l });
// True when a note already cites source sid inline, so the link's own source mark would repeat it.
const citesInline = (note, sid) =>
  !!note && !!sid && [...String(note).matchAll(REF)].some((m) => (m[2] ?? m[4]).toLowerCase() === String(sid).toLowerCase());
function refText(l, base = "") {
  const ids = new Map((l.sources ?? []).map((s) => [String(s.id).toLowerCase(), s]));
  const find = (id, bracketed) => {
    const k = id.toLowerCase();
    if (ids.has(k)) return { s: ids.get(k), href: base };
    const far = bracketed && !/^s\d/.test(k) ? lineageSource.get(k) : null;
    return far ? { s: far.s, href: `/lineages/${far.l.id}/` } : null;
  };
  return (raw) => {
    const text = String(raw);
    let out = "";
    let at = 0;
    let lastSup = -1;
    for (const m of text.matchAll(REF)) {
      const hit = find(m[2] ?? m[4], !!m[2]);
      if (!hit) continue;
      out += esc(text.slice(at, m.index));
      if (m[2] && m.index + m[1].length > 0) {
        const link = refLink(hit.s, m[2], hit.href) + (m[3] ? `<span class="ref-note">${esc(m[3])}</span>` : "");
        if (lastSup === m.index && out.endsWith("</sup>")) out = `${out.slice(0, -6)},${link}</sup>`;
        else out += `<sup class="refs">${link}</sup>`;
        lastSup = m.index + m[0].length;
      } else out += m[2] ? refLink(hit.s, m[2], hit.href) : refLink(hit.s, m[4], hit.href);
      at = m.index + m[0].length;
    }
    return out + esc(text.slice(at));
  };
}

function sourceCite(s) {
  if (!s) return "";
  const who = s.creators?.length ? `${esc(s.creators.join(", "))}, ` : s.by ? `${esc(s.by)}, ` : "";
  const title = s.foundAt || s.url ? `<a href="${esc(s.foundAt ?? s.url)}" rel="nofollow">${esc(s.title)}</a>` : esc(s.title);
  const extra = [s.published, s.year].filter(Boolean).map(esc).join(", ");
  return `${who}${title}${extra ? `, ${extra}` : ""}`;
}

const TAIJI = `<svg viewBox="-52 -52 104 104" width="26" height="26" aria-hidden="true" focusable="false"><circle r="50" class="taiji-yang"/><path class="taiji-yin" d="M0,-50 A50,50 0 0,1 0,50 A25,25 0 0,1 0,0 A25,25 0 0,0 0,-50 Z"/><circle cy="-25" r="7" class="taiji-yin"/><circle cy="25" r="7" class="taiji-yang"/><circle r="50" class="taiji-rim"/></svg>`;

const PRESS = `<svg class="relief-defs" width="0" height="0" aria-hidden="true"><filter id="press" x="-10%" y="-20%" width="120%" height="140%"><feOffset in="SourceAlpha" dy="1.5" result="dn"/><feComposite in="dn" in2="SourceAlpha" operator="out" result="lipShape"/><feGaussianBlur in="lipShape" stdDeviation="0.4" result="lipSoft"/><feFlood style="flood-color:var(--relief-hi)"/><feComposite in2="lipSoft" operator="in" result="lip"/><feOffset in="SourceAlpha" dy="-1" result="up"/><feComposite in="up" in2="SourceAlpha" operator="out" result="rimShape"/><feFlood style="flood-color:var(--relief-shade);flood-opacity:.35"/><feComposite in2="rimShape" operator="in" result="rim"/><feMerge><feMergeNode in="lip"/><feMergeNode in="rim"/><feMergeNode in="SourceGraphic"/></feMerge></filter></svg>`;

const paintings = readdirSync(join(ROOT, "site/assets/art/season")).filter((f) => f.endsWith(".webp")).sort();
const moons = readdirSync(join(ROOT, "site/assets/art/moon")).filter((f) => f.endsWith(".webp")).sort();

let pageCount = 0;
const SITE = "https://neijia-wiki.org";
const SITE_NAME = "Neijia Wiki";
// Cloudflare Web Analytics (no cookies, no cross-site tracking). The site token is public: it is
// printed in every page. Without it, turning on "automatic setup" in Cloudflare injects the same beacon.
const CF_ANALYTICS_TOKEN = process.env.CF_ANALYTICS_TOKEN ?? "";
const BEACON = /^[a-f0-9]{32}$/.test(CF_ANALYTICS_TOKEN)
  ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${CF_ANALYTICS_TOKEN}"}'></script>\n`
  : "";
// Search engine ownership checks (Google Search Console, Bing Webmaster Tools), printed on the
// start page only. Each is the content value of the tag the tool shows; set them in the Cloudflare
// build settings. Not needed when the site is verified through DNS.
const token = (v) => (/^[A-Za-z0-9_-]{8,100}$/.test(v ?? "") ? v : "");
const VERIFY = [
  ["google-site-verification", token(process.env.GOOGLE_SITE_VERIFICATION)],
  ["msvalidate.01", token(process.env.BING_SITE_VERIFICATION)],
].filter(([, v]) => v).map(([n, v]) => `<meta name="${n}" content="${v}">\n`).join("");
const OG_IMAGE = `${SITE}/assets/og.jpg`;
const NAV = [
  ["/lineages/", "Lineages"],
  ["/curricula/", "Curricula"],
  ["/books/", "Texts"],
  ["/people/", "Teachers"],
  ["/about/", "About"],
];

// Chinese characters inside English text get lang="zh", so screen readers and fonts pick them up
// as Chinese. Only text between tags is touched, never attributes.
const HAN = /[\p{Script=Han}][\p{Script=Han}\u3000-\u303f\uff00-\uffef·]*/gu;
// Hebrew (names and titles from Hebrew sources) gets lang="he" and dir="rtl" the same way.
const HEB = /[\u05D0-\u05EA](?:[\u0590-\u05FF-]|&#39;|'|\s(?=[\u05D0-\u05EA]))*/gu;
const markChinese = (html) =>
  html.replace(/>([^<]+)</g, (m, t) => `>${t.replace(HAN, (x) => `<span lang="zh">${x}</span>`).replace(HEB, (x) => `<span lang="he" dir="rtl">${x}</span>`)}<`);
const shorten = (s, n = 160) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…`);
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...o }).replace(/</g, "\\u003c")}</script>`;

// Section pages under the start page, for the breadcrumb trail search engines show above a result.
const SECTION = Object.fromEntries(NAV.map(([href, label]) => [href.slice(1, -1), label]));
SECTION.books = "Classic texts";
const crumbs = (path, title) => {
  const [sec, ...rest] = path.split("/");
  if (!path || !rest.length || !SECTION[sec]) return "";
  return jsonLd({
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: SECTION[sec], item: `${SITE}/${sec}/` },
      { "@type": "ListItem", position: 3, name: title, item: `${SITE}/${path}/` },
    ],
  });
};

/**
 * Writes one page. path is the URL path without slashes ("" for the start page); fullTitle
 * replaces the "<title> · Neijia Wiki" pattern; ld is schema.org data; noindex keeps it out of search.
 */
function page(path, { title, fullTitle, body, editFile, description, ld, ogType = "website", noindex, file = "index.html" }) {
  const edit = editFile
    ? `<a href="${REPO}/edit/main/${editFile}">Suggest an edit</a> · <a href="${REPO}/blob/main/${editFile}">Data</a> · `
    : "";
  const url = `${SITE}/${path ? `${path}/` : ""}`;
  const here = `/${path.split("/")[0]}/`;
  const head = fullTitle ?? `${title} · ${SITE_NAME}`;
  const desc = description ? shorten(description) : "";
  const meta = noindex
    ? `<meta name="robots" content="noindex">`
    : `<link rel="canonical" href="${url}">
${desc ? `<meta name="description" content="${esc(desc)}">\n` : ""}<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:type" content="${ogType}">
<meta property="og:title" content="${esc(title ?? head)}">
${desc ? `<meta property="og:description" content="${esc(desc)}">\n` : ""}<meta property="og:url" content="${url}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Neijia Wiki 內家, ink brush lettering on rice paper">
<meta property="og:locale" content="en">
<meta name="twitter:card" content="summary_large_image">
${path === "" ? VERIFY : ""}${ld ? jsonLd({ url, ...ld }) : ""}${crumbs(path, title)}`;
  const html = `<!doctype html>
<html lang="en" data-theme="yang">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(head)}</title>
${meta}
<script>${THEME_SCRIPT}</script>
<link rel="stylesheet" href="/assets/style.css?v=${CSS_V}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="sitemap" href="/sitemap.xml" type="application/xml">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${PRESS}
<div class="day-art" aria-hidden="true" data-paintings="${paintings.join(",")}" data-moons="${moons.join(",")}"></div>
<header class="top">
  <a class="wordmark" href="/"${path === "" && !noindex ? ' aria-current="page"' : ""}>Neijia Wiki</a>
  <nav class="nav" aria-label="Sections">
    ${NAV.map(([href, label]) => `<a href="${href}"${href === here ? ` aria-current="${`${path}/` === href.slice(1) ? "page" : "true"}"` : ""}>${label}</a>`).join("\n    ")}
  </nav>
  <div class="search" role="search"><input type="search" placeholder="Search names" aria-label="Search names" autocomplete="off" aria-controls="search-results"><ul class="results" id="search-results" aria-label="Search results" hidden></ul><span class="sr" role="status" aria-live="polite"></span></div>
  <button type="button" class="theme-toggle" aria-pressed="false" aria-label="Yin theme (dark)" title="Switch Yin and Yang theme">${TAIJI}</button>
</header>
<main id="main" tabindex="-1">
${markChinese(body)}
</main>
<footer>
  <p>${edit}<a href="${REPO}/issues/new">Report a problem</a> · <a href="/contribute/">Contribute</a> · <a href="/license/">Licence</a></p>
  <p class="sub">Data CC0, articles CC BY-SA 4.0, except where a page says otherwise. Every claim names its source; lineage claims are the source's, not the wiki's.</p>
</footer>
<script src="/assets/app.js?v=${JS_V}" defer></script>
${noindex ? "" : BEACON}</body>
</html>`;
  const dir = join(OUT, path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), html);
  if (file === "index.html") pageCount++;
}

// ---- Lineage pages -------------------------------------------------------------------------

const TREE_KINDS = new Set(["disciple", "student", "legendary", "uncertain"]);

function lineagePage({ doc: l, file }) {
  const srcIds = new Map((l.sources ?? []).map((s) => [s.id, s]));
  const firstSrc = l.sources?.[0]?.id;
  const ref = refText(l);
  const cite = (k) => {
    const s = srcIds.get(k.source ?? firstSrc);
    return s && !citesInline(k.note, s.id) ? `<sup class="refs">${refLink(s, s.id, "")}</sup>` : "";
  };
  const memberOf = new Map((l.people ?? []).map((m) => [m.id, m]));
  const children = new Map();
  const hasTeacher = new Set();
  for (const k of l.links ?? []) {
    if (!TREE_KINDS.has(k.kind)) continue;
    if (!children.has(k.teacher)) children.set(k.teacher, []);
    children.get(k.teacher).push(k);
    hasTeacher.add(k.student);
  }
  const roots = (l.people ?? []).map((m) => m.id).filter((id) => !hasTeacher.has(id) && children.has(id));
  // The chart: each person once, under their first teacher; under any other teacher a small
  // pointer node that jumps to them. Subtrees fold; deep levels start folded.
  const OPEN_DEPTH = 3;
  const shown = new Set();
  const count = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    let n = 0;
    for (const k of children.get(id) ?? []) if (!seen.has(k.student)) n += 1 + count(k.student, seen);
    return n;
  };
  const node = (id, via, depth) => {
    const m = memberOf.get(id) ?? {};
    const y = years(m, ref);
    const kind = via?.kind ?? "root";
    const tag = via && via.kind !== "disciple" && via.kind !== "student" ? `<span class="kind kind-${esc(via.kind)}">${esc(via.kind)}</span>` : "";
    const conf = via?.confidence ? `<span class="kind">${esc(via.confidence)} confidence</span>` : "";
    if (shown.has(id))
      return `<li class="link-${esc(kind)}"><a class="node ghost" href="#p-${esc(id)}" data-jump="${esc(id)}">${esc(people.get(id)?.name ?? id)} <span class="sub" aria-hidden="true">↗</span><span class="sr">, drawn under another teacher: go there</span></a></li>`;
    shown.add(id);
    const kids = (children.get(id) ?? []).filter((k) => k.student !== id);
    const n = kids.length ? count(id) : 0;
    const open = depth < OPEN_DEPTH;
    const srcNo = (k) => {
      const i = (l.sources ?? []).findIndex((x) => x.id === k.source);
      return i > 0 ? `<a class="cite" href="#src-${esc(k.source)}" title="${esc(l.sources[i].title)}">[${i + 1}]</a>` : "";
    };
    const sc = via ? srcNo(via) : "";
    const card = `<div class="node" id="p-${esc(id)}"><span class="who">${personLink(id)}${y ? ` <span class="years">${y}</span>` : ""}</span>${tag || conf || sc ? `<span class="meta">${tag}${conf}${sc}</span>` : ""}${kids.length ? `<button type="button" class="fold" aria-expanded="${open}" aria-controls="u-${esc(id)}" data-n="${n}" data-name="${esc(people.get(id)?.name ?? id)}" aria-label="${n} below ${esc(people.get(id)?.name ?? id)}" title="${open ? "Fold" : "Show"} ${n} below">${open ? "−" : `+${n}`}</button>` : ""}</div>`;
    return `<li class="link-${esc(kind)}${kids.length && !open ? " folded" : ""}">${card}${kids.length ? `<ul id="u-${esc(id)}">${kids.map((k) => node(k.student, k, depth + 1)).join("")}</ul>` : ""}</li>`;
  };
  const tree = `<div class="chart-tools"><button type="button" data-all="open">Unfold all</button><button type="button" data-all="fold">Fold to ${OPEN_DEPTH} generations</button><input type="search" class="find" placeholder="Find in this lineage" aria-label="Find in this lineage"><span class="sr find-status" role="status" aria-live="polite"></span><span class="legend">Links come from source [1] unless marked. <i class="l-disciple"></i>disciple <i class="l-student"></i>student <i class="l-legendary"></i>legend or disputed</span></div>
<div class="stepper"></div>
<div class="chart-wrap"><ul class="chart">${roots.map((r) => node(r, null, 0)).join("")}</ul></div>`;
  const other = (l.links ?? []).filter((k) => !TREE_KINDS.has(k.kind));
  const lic = LICENCE[licenceOf(l)];
  const lines = (l.lines ?? [])
    .map((x) => `<li><strong>${esc(x.name)}</strong>, drawn from ${(x.startsAt ?? []).map(personLink).join(" and ")}</li>`)
    .join("");
  const curr = d.curricula.filter((c) => (c.doc.taughtIn ?? []).some((t) => t.lineage === l.id));
  const kinds = Object.entries(l.linkKinds ?? {})
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
    .join("");
  const body = `
<h1 class="title">${esc(l.title)}</h1>
<p class="lead">${(l.people ?? []).length} teachers and ${(l.links ?? []).length} links, each link with the source that states it. Tap − or + to fold a branch. Someone with several teachers is drawn under the first; under the others a small ↗ card leads to them.</p>
${l.license && l.license !== "CC0-1.0" ? `<p class="note">This lineage is under <a href="${lic.url}">${lic.name}</a>, not CC0. Credit: ${(l.sources ?? []).filter((s) => s.creators).slice(0, 1).map(sourceCite).join("")}${l.sources?.[0]?.withHelpOf ? `, with the help of ${esc(l.sources[0].withHelpOf.join(", "))}` : ""}.</p>` : ""}
${lines ? `<h2>Lines</h2><ul>${lines}</ul>` : ""}
<h2>Who taught whom</h2>
${tree}
${other.length ? `<h2>Other ties</h2><ul>${other.map((k) => `<li>${personLink(k.teacher)} and ${personLink(k.student)}: <span class="kind">${esc(k.kind)}</span>${k.note ? ` ${ref(k.note)}` : ""}${cite(k)}</li>`).join("")}</ul>` : ""}
${curr.length ? `<h2>Curricula taught in this lineage</h2><ul>${curr.map((c) => `<li><a href="/curricula/${c.doc.id}/">${esc(c.doc.name)}</a></li>`).join("")}</ul>` : ""}
<details class="kinds-box"><summary><h2>Kinds of link</h2></summary><dl class="kinds">${kinds}</dl></details>
<h2>Sources</h2>
<ol class="sources">${(l.sources ?? []).map((s) => `<li id="src-${esc(s.id)}"><span class="sid">${esc(s.id)}</span> ${sourceCite(s)}${s.changes ? `<br><span class="sub">${esc(s.changes)}</span>` : ""}</li>`).join("")}</ol>`;
  page(`lineages/${l.id}`, { title: l.title, fullTitle: `${l.title} lineage: who taught whom · ${SITE_NAME}`, body, editFile: file, description: `Who taught whom in ${l.title}: ${(l.people ?? []).length} names and ${(l.links ?? []).length} teacher and student links, each with the source that states it.`,
    ld: { "@type": "WebPage", name: l.title, license: lic.url, isPartOf: { "@type": "WebSite", name: SITE_NAME, url: `${SITE}/` } } });
}

// ---- Person pages --------------------------------------------------------------------------

// The person's own English Wikipedia article, when their years, facts or bio cite it.
function wikipediaOf(p, bio) {
  const names = new Set([p.name, ...(p.alsoKnownAs ?? [])].map((n) => n.toLowerCase()));
  const keys = [p.yearsSource, ...(p.facts ?? []).flatMap((f) => f.sources ?? []), ...(bio?.bio ?? []).flatMap((b) => b.sources ?? [])].filter(Boolean);
  const local = new Map((bio?.sources ?? []).map((s) => [s.id, s]));
  const out = new Set();
  for (const k of keys) {
    const s = local.get(k) ?? sourceOf(k);
    const u = s?.foundAt ?? s?.url;
    const m = /^https:\/\/en\.wikipedia\.org\/wiki\/([^#?]+)$/.exec(u ?? "");
    if (m && names.has(decodeURIComponent(m[1]).replace(/_/g, " ").toLowerCase())) out.add(u);
  }
  return [...out];
}

function personPage(p) {
  const ms = memberships.get(p.id) ?? [];
  const blocks = ms
    .map(({ lineage: l, member: m }) => {
      const ref = refText(l, `/lineages/${l.id}/`);
      const c = (k) => {
        const sid = k.source ?? l.sources?.[0]?.id;
        const s = (l.sources ?? []).find((x) => x.id === sid);
        return s && !citesInline(k.note, s.id) ? `<sup class="refs">${refLink(s, s.id, `/lineages/${l.id}/`)}</sup>` : "";
      };
      const row = (other, k) =>
        `<li>${personLink(other)} <span class="kind">${esc(k.kind)}</span>${k.note ? ` <span class="sub">${ref(k.note)}</span>` : ""}${c(k)}</li>`;
      const teachers = (l.links ?? []).filter((k) => k.student === p.id);
      const students = (l.links ?? []).filter((k) => k.teacher === p.id);
      const y = years(m, ref);
      return `<section class="in-lineage">
<h2><a href="/lineages/${l.id}/">${esc(l.title)}</a></h2>
${y || m.generation != null || m.note ? `<p>${y ? `Years in this lineage's sources: ${y}. ` : ""}${m.generation != null ? `Generation row ${esc(m.generation)}. ` : ""}${m.note ? ref(m.note) : ""}</p>` : ""}
${teachers.length ? `<h3>Teachers</h3><ul>${teachers.map((k) => row(k.teacher, k)).join("")}</ul>` : ""}
${students.length ? `<h3>Students</h3><ul>${students.map((k) => row(k.student, k)).join("")}</ul>` : ""}
</section>`;
    })
    .join("");
  const bioFile = bios.get(p.id);
  const bio = bioFile?.doc;
  let lifeHtml = "";
  if (bio) {
    const local = new Map((bio.sources ?? []).map((s) => [s.id, { ...s, foundAt: s.url }]));
    const order = [];
    const num = (sid) => {
      if (!order.includes(sid)) order.push(sid);
      return order.indexOf(sid) + 1;
    };
    const text = (bio.bio ?? [])
      .map((b) => `${esc(b.text)}<sup class="fn">${b.sources.map((sid) => `<a href="#bio-${num(sid)}">${num(sid)}</a>`).join(",")}</sup>`)
      .join(" ");
    if (bio.deceased && !order.includes(bio.deceased.source)) num(bio.deceased.source);
    const ph = bio.photo;
    const photo = ph
      ? `<figure class="portrait"><img src="/photos/${esc(ph.file)}" alt="${esc(ph.alt ?? p.name)}" width="${esc(ph.width)}" height="${esc(ph.height)}" decoding="async">
<figcaption>${esc(ph.caption)}<br><span class="credit">${esc(ph.author)}, ${ph.licenseUrl ? `<a href="${esc(ph.licenseUrl)}" rel="license nofollow">${esc(ph.license)}</a>` : esc(ph.license)}, via <a href="${esc(ph.source)}" rel="nofollow">Wikimedia Commons</a></span></figcaption></figure>`
      : "";
    lifeHtml = `<section class="life">${photo}
${text ? `<h2>Life</h2><p class="bio">${text}</p>
<ol class="sources bio-sources">${order.map((sid, i) => `<li id="bio-${i + 1}">${sourceCite(local.get(sid) ?? sourceOf(sid))}</li>`).join("")}</ol>
<p class="sub">Written in the wiki's own words from the sources above. <a href="${REPO}/edit/main/${bioFile.file}">Suggest an edit to this bio</a>.</p>` : ""}
</section>`;
  }
  const facts = (bio?.bio?.length ? [] : p.facts ?? [])
    .map((f) => `<li>${esc(f.text)} ${(f.sources ?? []).map((s) => `<span class="cite">[${sourceCite(sourceOf(s))}]</span>`).join(" ")}</li>`)
    .join("");
  const curr = curriculaUnder.get(p.id) ?? [];
  const yrs = p.born || p.died ? `${p.born ?? "?"}–${p.died ?? ""}` : "";
  const body = `
<h1 class="title">${esc(p.name)}</h1>
${p.alsoKnownAs?.length ? `<p class="aka">${p.alsoKnownAs.map(esc).join(" · ")}</p>` : ""}
${yrs ? `<p>${yrs} <span class="cite">[${sourceCite(sourceOf(p.yearsSource))}]</span></p>` : ""}
${facts ? `<ul class="facts">${facts}</ul>` : ""}
${lifeHtml}
${curr.length ? `<p>Curricula placed under ${esc(p.name)}: ${curr.map((c) => `<a href="/curricula/${c.id}/">${esc(c.name)}</a>`).join(", ")}</p>` : ""}
${blocks}`;
  // Teachers and students in the summary and structured data: only links that make a line
  // (disciple, student). Legends, disputed links and other ties stay on the page, with their kind.
  const LINE = new Set(["disciple", "student"]);
  const allLinks = ms.flatMap(({ lineage: l }) => l.links ?? []);
  const teacherIds = [...new Set(allLinks.filter((k) => k.student === p.id && LINE.has(k.kind)).map((k) => k.teacher))];
  const studentIds = [...new Set(allLinks.filter((k) => k.teacher === p.id && LINE.has(k.kind)).map((k) => k.student))];
  const nameOf = (id) => people.get(id)?.name ?? id;
  const listed = (ids) => (ids.length > 4 ? `${ids.slice(0, 4).map(nameOf).join(", ")} and ${ids.length - 4} more` : ids.map(nameOf).join(", "));
  const hanziAka = (p.alsoKnownAs ?? []).find((a) => /\p{Script=Han}/u.test(a));
  const description = [
    `${p.name}${hanziAka ? ` ${hanziAka}` : ""}${yrs ? ` (${yrs})` : ""}.`,
    teacherIds.length ? ` Teachers: ${listed(teacherIds)}.` : "",
    studentIds.length ? ` Students: ${listed(studentIds)}.` : "",
    ms.length ? ` Lineage${ms.length > 1 ? "s" : ""}: ${ms.map(({ lineage: l }) => l.title).join("; ")}.` : "",
  ].join("");
  // Years only when the data carries them: someone who may be alive has none. Schema.org has no
  // teacher or student property, so each tie is a Role on "knows", named by the role the other
  // person plays. sameAs: the person's own Wikipedia article, only when one of their sources is it.
  const tie = (roleName) => (id) => ({ "@type": "Role", roleName, knows: { "@type": "Person", name: nameOf(id), url: `${SITE}${personUrl(id)}` } });
  const sameAs = wikipediaOf(p, bio);
  const ld = {
    "@type": "ProfilePage",
    mainEntity: {
      "@type": "Person",
      name: p.name,
      ...(p.alsoKnownAs?.length ? { alternateName: p.alsoKnownAs } : {}),
      ...(p.born ? { birthDate: String(p.born) } : {}),
      ...(p.died ? { deathDate: String(p.died) } : {}),
      description,
      url: `${SITE}${personUrl(p.id)}`,
      ...(sameAs.length ? { sameAs } : {}),
      ...(teacherIds.length || studentIds.length ? { knows: [...teacherIds.map(tie("teacher")), ...studentIds.filter((id) => !teacherIds.includes(id)).map(tie("student"))] } : {}),
    },
  };
  const hanzi = hanziAka ? ` ${hanziAka}` : "";
  const fullTitle = teacherIds.length || studentIds.length
    ? `${p.name}${hanzi}: ${[teacherIds.length && "teachers", studentIds.length && "students"].filter(Boolean).join(" and ")} · ${SITE_NAME}`
    : `${p.name}${hanzi} · ${SITE_NAME}`;
  page(`people/${p.id}`, { title: p.name, fullTitle, body, editFile: d.peopleFile, description, ld, ogType: "profile" });
}

// ---- Curriculum pages ----------------------------------------------------------------------

function curriculumPage({ doc: c, file }) {
  const item = (it) => {
    const { name, hanzi, note, items } = splitItem(it);
    const label = `${esc(name)}${hanzi ? ` <span class="hanzi">${esc(hanzi)}</span>` : ""}${note ? ` <span class="sub">${esc(note)}</span>` : ""}`;
    return items ? `<li class="group"><strong>${label}</strong><ul>${items.map(item).join("")}</ul></li>` : `<li>${label}</li>`;
  };
  const where = (c.taughtIn ?? [])
    .map((t) => {
      const l = lineages.find((x) => x.id === t.lineage);
      if (t.person) return `${personLink(t.person)} and those below, in <a href="/lineages/${t.lineage}/">${esc(l?.title)}</a>`;
      const line = l?.lines?.find((x) => x.id === t.line);
      return `the ${esc(line?.name ?? t.line)} line of <a href="/lineages/${t.lineage}/">${esc(l?.title)}</a>`;
    })
    .join("; ");
  const body = `
<h1 class="title">${esc(c.name)}${c.hanzi ? ` <span class="hanzi">${esc(c.hanzi)}</span>` : ""}</h1>
${c.alsoKnownAs?.length ? `<p class="aka">${c.alsoKnownAs.map(esc).join(" · ")}</p>` : ""}
<p class="lead">${esc(c.summary)}</p>
<p class="sub">An outline: names of practices and their grouping as the sources below give them. No counts or amounts. Branches differ.</p>
${where ? `<p>Taught in: ${where}.</p>` : ""}
${(c.sections ?? []).map((s) => `<h2>${esc(s.name)}</h2>${s.note ? `<p class="sub">${esc(s.note)}</p>` : ""}<ul class="items">${(s.items ?? []).map(item).join("")}</ul>`).join("")}
<h2>Sources</h2>
<ol class="sources">${(c.sources ?? []).map((s) => `<li>${sourceCite(s)}</li>`).join("")}</ol>`;
  page(`curricula/${c.id}`, { title: c.name, body, editFile: file, description: `${c.name}${c.hanzi ? ` ${c.hanzi}` : ""}: ${c.summary ?? "outline of the curriculum."} Names and grouping from named sources.` });
}


// ---- Book pages (classic texts) ------------------------------------------------------------

const books = d.books.filter((b) => b.doc.id).sort((a, b) => parseInt(a.doc.year.replace(/\D/g, "") || "0") - parseInt(b.doc.year.replace(/\D/g, "") || "0") || a.doc.year.localeCompare(b.doc.year));
const who = (x) => {
  if (x.gap) return `<span class="gap">${esc(x.gap)}</span>`;
  if (x.id && people.has(x.id)) return personLink(x.id);
  return `<span class="unrecorded" title="Not in the wiki yet">${esc(x.name ?? x.id)}</span>`;
};
const authorName = (a) => (a.id && people.has(a.id) ? personLink(a.id) : esc(a.name));
const hanziOf = (a) => (a.hanzi ? ` <span class="hanzi">${esc(a.hanzi)}</span>` : "");
const kKey = (x) => x.id ?? `~${x.name ?? x.gap}`;

function compare(book, k) {
  const l = lineages.find((x) => x.id === book.compareWith);
  if (!l || !k.teacher.id || !k.student.id) return null;
  const ls = (l.links ?? []).filter((x) => x.student === k.student.id);
  if (!ls.length) return { mark: "new", text: "not drawn in the wiki's lineage" };
  if (ls.some((x) => x.teacher === k.teacher.id)) return { mark: "same", text: "the lineage draws the same" };
  return { mark: "diff", text: `the lineage draws ${people.get(k.student.id)?.name} under ${ls.map((x) => `${personLink(x.teacher)}${x.kind !== "disciple" ? ` (${esc(x.kind)})` : ""}`).join(" and ")}` };
}

function bookPage({ doc: b, file }) {
  const srcNo = new Map((b.sources ?? []).map((s, i) => [s.id, i + 1]));
  const cite = (sid) => (sid && srcNo.has(sid) ? `<a class="cite" href="#src-${esc(sid)}">[${srcNo.get(sid)}]</a>` : "");
  const claims = b.claims ?? [];
  const kids = new Map();
  const hasT = new Set();
  for (const k of claims) {
    kids.set(kKey(k.teacher), [...(kids.get(kKey(k.teacher)) ?? []), k]);
    hasT.add(kKey(k.student));
  }
  const roots = [...new Set(claims.map((k) => kKey(k.teacher)))].filter((t) => !hasT.has(t));
  const lin = lineages.find((x) => x.id === b.compareWith);
  const tally = { same: 0, diff: 0, new: 0 };
  const node = (x, via) => {
    const c = via ? compare(b, via) : null;
    if (c) tally[c.mark]++;
    const tag = via && via.kind !== "student" && via.kind !== "disciple" ? ` <span class="kind kind-${esc(via.kind)}">${esc(via.kind)}</span>` : "";
    const head = `${who(x)}${tag}${via?.note ? ` <span class="sub">${esc(via.note)}</span>` : ""}${via ? ` ${cite(via.source)}` : ""}${c && c.mark !== "same" ? `<div class="cmp cmp-${c.mark}">${c.mark === "diff" ? "Differs: " : ""}${c.text}</div>` : ""}`;
    const ks = kids.get(kKey(x)) ?? [];
    return `<li class="${via ? `link-${esc(via.kind)}` : ""}${c ? ` m-${c.mark}` : ""}">${head}${ks.length ? `<ul>${ks.map((k) => node(k.student, k)).join("")}</ul>` : ""}</li>`;
  };
  const tree = roots.map((r) => node(claims.find((k) => kKey(k.teacher) === r).teacher)).join("");
  const item = (it) => {
    const { name, hanzi, note, items } = splitItem(it);
    const label = `${esc(name)}${hanzi ? ` <span class="hanzi">${esc(hanzi)}</span>` : ""}${note ? ` <span class="sub">${esc(note)}</span>` : ""}`;
    return items ? `<li class="group"><strong>${label}</strong><ul>${items.map(item).join("")}</ul></li>` : `<li>${label}</li>`;
  };
  const reads = (b.read ?? []).map((r) => `<li><span class="chip">${esc(r.kind)}</span> <a href="${esc(r.url)}" rel="nofollow">${esc(r.title)}</a></li>`).join("");
  const summaryCmp = lin && (tally.same + tally.diff + tally.new)
    ? `<p class="cmp-sum">Against the wiki's <a href="/lineages/${lin.id}/">${esc(lin.title)}</a>: <strong>${tally.same}</strong> links drawn the same, <strong class="red">${tally.diff}</strong> differ, <strong>${tally.new}</strong> not drawn there. The wiki keeps both readings and marks neither right.</p>`
    : "";
  const body = `
<p class="crumb"><a href="/books/">Classic texts</a></p>
<h1 class="title">${esc(b.title)}${b.hanzi ? ` <span class="hanzi">${esc(b.hanzi)}</span>` : ""}</h1>
<p class="byline">${authorName(b.author)}${hanziOf(b.author)} · <span class="year">${esc(b.year)}</span> ${cite(b.yearSource)}</p>
${b.partOf ? `<p class="sub">${esc(b.partOf)} ${cite(b.partOfSource)}</p>` : ""}
<p class="lead">${esc(b.summary)}</p>
<h2>Read it</h2>
<ul class="reads">${reads}</ul>
<p class="sub">Translations are linked, never copied. The wiki records facts the text states, in its own words.</p>
${claims.length ? `<h2>Who taught whom, as this text tells it</h2>${summaryCmp}<ul class="tree book-tree">${tree}</ul>` : ""}
${(b.claimNotes ?? []).length ? `<ul class="claim-notes">${b.claimNotes.map((n) => `<li>${esc(n.text)} ${cite(n.source)}</li>`).join("")}</ul>` : ""}
${(b.contents ?? []).length ? `<h2>What it teaches</h2><p class="sub">Names and grouping only, as the text orders them.</p>${b.contents.map((s) => `<h3>${esc(s.name)} ${cite(s.source)}</h3><ul class="items">${(s.items ?? []).map(item).join("")}</ul>`).join("")}` : ""}
<h2>Sources</h2>
<ol class="sources">${(b.sources ?? []).map((s) => `<li id="src-${esc(s.id)}">${sourceCite(s)}</li>`).join("")}</ol>`;
  page(`books/${b.id}`, { title: b.title, body, editFile: file, description: `${b.title}${b.hanzi ? ` ${b.hanzi}` : ""} (${b.year}): ${b.summary}`,
    ogType: "article",
    ld: {
      "@type": "WebPage",
      name: b.title,
      about: {
        "@type": "Book",
        name: b.title,
        ...(b.hanzi ? { alternateName: b.hanzi } : {}),
        inLanguage: "zh",
        ...(/^\d{3,4}$/.test(String(b.year)) ? { datePublished: String(b.year) } : {}),
        author: { "@type": "Person", name: b.author.name ?? people.get(b.author.id)?.name, ...(b.author.id && people.has(b.author.id) ? { url: `${SITE}${personUrl(b.author.id)}` } : {}) },
        ...((b.read ?? []).length ? { workExample: b.read.map((r) => ({ "@type": "CreativeWork", name: r.title, url: r.url })) } : {}),
      },
    } });
}

const bookCard = ({ doc: b }) => {
  const n = (b.claims ?? []).length;
  const m = (b.contents ?? []).reduce((a, s) => a + (s.items ?? []).length, 0);
  return `<li class="book-card"><a href="/books/${b.id}/"><span class="year">${esc(b.year)}</span><span class="bt">${b.hanzi ? `<span class="hanzi big">${esc(b.hanzi)}</span>` : ""}<span class="name">${esc(b.title)}</span><span class="sub">${esc(b.author.name ?? people.get(b.author.id)?.name)}</span></span><span class="chips">${n ? `<span class="chip">${n} lineage links</span>` : ""}${m ? `<span class="chip">${m} contents</span>` : ""}</span></a></li>`;
};
const bookList = `<ol class="books">${books.map(bookCard).join("")}</ol>`;
const bibList = d.bibliography
  .map((g) => `<h3>${esc(g.group)}</h3><ul class="reads biblio">${(g.items ?? []).map((b) => `<li>${esc(b.authors)}, <em>${esc(b.title)}</em>${b.hanzi ? ` <span class="hanzi">${esc(b.hanzi)}</span>` : ""}<br><span class="sub">${[[b.publisher, b.year].filter(Boolean).map(esc).join(", "), (b.isbn ?? []).length ? `ISBN ${b.isbn.map(esc).join(", ")}` : ""].filter(Boolean).join(" · ")} · <a href="${esc(b.checked)}" rel="nofollow">checked</a></span></li>`).join("")}</ul>`)
  .join("");
const freeReads = d.reading
  .map((r) => `<li><strong>${esc(r.title)}</strong>${r.hanzi ? ` <span class="hanzi">${esc(r.hanzi)}</span>` : ""} <span class="sub">${esc(r.author.name)}${hanziOf(r.author)}</span><ul>${r.links.map((l) => `<li><span class="chip">${esc(l.kind)}</span> <a href="${esc(l.url)}" rel="nofollow">${esc(l.title)}</a></li>`).join("")}</ul></li>`)
  .join("");

// ---- Articles (Markdown) -------------------------------------------------------------------

function articlePage(path, mdFile, editFile) {
  const md = readFileSync(join(ROOT, mdFile), "utf8");
  const title = md.match(/^#\s+(.+)$/m)?.[1] ?? path;
  const first = md.replace(/^#.*$/m, "").split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !x.startsWith("#"));
  const description = first?.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ");
  const html = marked.parse(md).replace(/<h1>/, '<h1 class="title">');
  page(path, { title, body: `<article class="prose">${html}</article>`, editFile, description, ogType: "article" });
}

// ---- Build ---------------------------------------------------------------------------------

d.lineages.forEach(lineagePage);
d.people.forEach(personPage);
d.curricula.forEach(curriculumPage);
books.forEach(bookPage);
page("books", { title: "Classic texts", description: "Old books and inscriptions behind the internal martial arts: what each says about who taught whom and what was taught, checked against the text.", body: `<h1 class="title">Classic texts</h1><p class="lead">Old books and inscriptions behind the arts: what each one says about who taught whom and what was taught, checked against the text and linked, never copied.</p>${bookList}<h2>Books about the arts</h2><p class="sub">Modern studies and translations that historians and teachers cite as standard references. Each was checked at the linked page.</p>${bibList}<h2>More to read, free</h2><p class="sub">Old texts the wiki has no page for yet, free to read online: originals and translations, linked, never copied.</p><ul class="reads free-reads">${freeReads}</ul><p class="sub">Next: Huang Baijia's Internal School boxing method, each added once checked against the original.</p>` });

const families = new Map();
for (const { doc } of d.curricula) families.set(doc.family ?? "Other", [...(families.get(doc.family ?? "Other") ?? []), doc]);
const famOrder = ["Internal arts", ...[...families.keys()].filter((f) => f !== "Internal arts").sort()];
const curriculaList = famOrder
  .filter((f) => families.has(f))
  .map((f) => `<h2>${esc(f)}</h2><ul class="cols">${families.get(f).sort((a, b) => a.name.localeCompare(b.name)).map((c) => `<li><a href="/curricula/${c.id}/">${esc(c.name)}</a>${c.hanzi ? ` <span class="hanzi">${esc(c.hanzi)}</span>` : ""}</li>`).join("")}</ul>`)
  .join("");
const lineageList = `<ul class="cols">${[...lineages].sort((a, b) => a.title.localeCompare(b.title)).map((l) => `<li><a href="/lineages/${l.id}/">${esc(l.title)}</a> <span class="sub">${(l.people ?? []).length} teachers</span></li>`).join("")}</ul>`;

page("lineages", { title: "Lineages", description: `Who taught whom in ${lineages.length} martial arts, art by art. Every teacher and student link names its source.`, body: `<h1 class="title">Lineages</h1><p class="lead">Who taught whom, art by art. Every link names its source.</p>${lineageList}` });
page("curricula", { title: "Curricula", description: `Outlines of what ${d.curricula.length} martial arts teach: names of practices in groups, from named sources.`, body: `<h1 class="title">Curricula</h1><p class="lead">Outlines of what each art teaches: names of practices in groups, from named sources, without amounts.</p>${curriculaList}` });

const byLetter = new Map();
for (const p of [...d.people].sort((a, b) => a.name.localeCompare(b.name))) {
  const k = p.name[0].toUpperCase();
  byLetter.set(k, [...(byLetter.get(k) ?? []), p]);
}
page("people", {
  title: "Teachers",
  description: `Index of the ${d.people.length} teachers in the lineages of the Neijia Wiki, each stored once, with their teachers, students and sources.`,
  body: `<h1 class="title">Teachers</h1><p class="lead">Everyone in the lineages, each stored once. ${d.people.length} teachers.</p>${[...byLetter].map(([k, ps]) => `<h2>${esc(k)}</h2><ul class="cols">${ps.map((p) => `<li>${personLink(p.id)}</li>`).join("")}</ul>`).join("")}`,
});

articlePage("about", "articles/about.md", "articles/about.md");
articlePage("contribute", "CONTRIBUTING.md", "CONTRIBUTING.md");
articlePage("license", "LICENSE.md", "LICENSE.md");

const links = lineages.reduce((n, l) => n + (l.links ?? []).length, 0);
page("", {
  title: SITE_NAME,
  fullTitle: "Neijia Wiki 內家: lineages, classic texts and curricula of the internal martial arts",
  description: "Open, sourced records of the internal martial arts: who taught whom, what each art teaches, and the classic texts behind them. Free to reuse.",
  ld: {
    "@graph": [
      { "@type": "WebSite", "@id": `${SITE}/#site`, name: SITE_NAME, alternateName: "內家", url: `${SITE}/`, inLanguage: "en" },
      {
        "@type": "Dataset",
        name: "Neijia Wiki lineage, curriculum and classic text data",
        description: "Teacher and student links of the internal and other Chinese martial arts, curriculum outlines and classic texts, each claim with its source. YAML files in a Git repository.",
        url: `${SITE}/`,
        license: LICENCE["CC0-1.0"].url,
        isAccessibleForFree: true,
        creator: { "@type": "Organization", name: `${SITE_NAME} contributors`, url: REPO },
        distribution: [{ "@type": "DataDownload", encodingFormat: "application/yaml", contentUrl: `${REPO}/tree/main/data` }],
      },
    ],
  },
  body: `
<h1 class="title home">Neijia Wiki <span class="hanzi">內家</span></h1>
<p class="lead">Open, sourced records of the internal martial arts: who taught whom, what each art teaches, and the classic texts behind them. Every claim names its source. Free to reuse.</p>
<p class="stats">${d.people.length} teachers · ${links} teacher and student links · ${lineages.length} lineages · ${d.curricula.length} curricula</p>
<h2>Lineages</h2>${lineageList}
<h2>Curricula</h2><p><a href="/curricula/">All ${d.curricula.length} curricula</a>, grouped by family.</p>
<h2>Classic texts</h2>${bookList}`,
});

page("", { title: "Not found", noindex: true, file: "404.html", body: '<h1 class="title">Not found</h1><p>No page lives at this address. Try the search above, or go <a href="/">back to the start</a>.</p>' });

const search = [
  ...d.people.map((p) => ({ n: p.name, a: (p.alsoKnownAs ?? []).join(" "), u: personUrl(p.id), k: "teacher" })),
  ...lineages.map((l) => ({ n: l.title, a: "", u: `/lineages/${l.id}/`, k: "lineage" })),
  ...books.map(({ doc: b }) => ({ n: b.title, a: [b.hanzi, b.author.name, b.year].filter(Boolean).join(" "), u: `/books/${b.id}/`, k: "text" })),
  ...d.curricula.map(({ doc: c }) => ({ n: c.name, a: [c.hanzi, ...(c.alsoKnownAs ?? [])].filter(Boolean).join(" "), u: `/curricula/${c.id}/`, k: "curriculum" })),
];
const urls = ["/", "/books/", ...books.map((b) => `/books/${b.doc.id}/`), "/lineages/", "/curricula/", "/people/", "/about/", "/contribute/", "/license/",
  ...lineages.map((l) => `/lineages/${l.id}/`), ...d.people.map((p) => personUrl(p.id)),
  ...d.curricula.map((c) => `/curricula/${c.doc.id}/`)];
writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${SITE}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync(join(OUT, "search.json"), JSON.stringify(search));
writeFileSync(join(OUT, "stats.json"), JSON.stringify({ pages: pageCount, people: d.people.length, links, lineages: lineages.length, curricula: d.curricula.length }, null, 2));
const bundle = writeBundle(d, OUT, SITE);
console.log(`Built ${pageCount} pages into dist/, and ${BUNDLE_PATH} (data version ${bundle.version}).`);
if (!existsSync(join(OUT, "index.html"))) process.exit(1);
