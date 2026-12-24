// Builds the static site into dist/: a page per lineage, person, curriculum and article, an index,
// and search.json for the search box. No framework: plain HTML strings, one stylesheet, one script.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { marked } from "marked";
import { loadData, ROOT, splitItem } from "./data.mjs";
import { writeBundle, BUNDLE_PATH, BUNDLE_FORMATS, bundlePath } from "./bundle.mjs";
import { readHistory } from "./history.mjs";
import { groupSources, isText } from "./sources.mjs";
import { writeHanFont } from "./fonts.mjs";
import { KINDS, FIELDS, WHO, WHO_ME, ABOUT, MAX } from "../worker/suggest.js";
import { EGG_PATH, EGG_SITE, FACTS } from "./easter-egg.mjs";

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const REPO = "https://github.com/lxgreen/ima-wiki";
const OUT = join(ROOT, "dist");
const d = loadData();
if (d.errors.length) throw new Error(d.errors.join("\n"));
const H = readHistory();

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, "site/assets"), join(OUT, "assets"), { recursive: true });
const hanFont = await writeHanFont(ROOT, join(OUT, "assets/fonts"));
writeFileSync(join(OUT, "assets/style.css"), readFileSync(join(ROOT, "site/style.css"), "utf8").replace("WenKaiTC.woff2", `WenKaiTC.woff2?v=${hanFont.v}`));
cpSync(join(ROOT, "site/app.js"), join(OUT, "assets/app.js"));
if (existsSync(join(ROOT, "data/photos"))) cpSync(join(ROOT, "data/photos"), join(OUT, "photos"), { recursive: true, filter: (f) => !f.endsWith(".md") });
const THEME_SCRIPT = `try{if(localStorage.getItem("theme")==="yin")document.documentElement.dataset.theme="yin"}catch(e){}`;
const ver = (f) => createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex").slice(0, 10);
const CSS_V = ver("site/style.css") + hanFont.v.slice(0, 4);
const JS_V = ver("site/app.js");
const themeHash = createHash("sha256").update(THEME_SCRIPT).digest("base64");
writeFileSync(join(OUT, "_headers"), readFileSync(join(ROOT, "site/_headers"), "utf8").replaceAll("sha256-INLINE", `sha256-${themeHash}`));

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
// The footer's copyright years: from the first record (2026) to the year of this build.
const COPYRIGHT_YEARS = ((y) => (y > 2026 ? `2026–${y}` : "2026"))(new Date().getFullYear());
const LICENCE = {
  "CC0-1.0": { name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
  "CC-BY-SA-4.0": { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
};

// ---- Pieces --------------------------------------------------------------------------------

// The page actions' icons: one line weight, drawn in the text colour, hidden from screen readers.
const icon = (d) => `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">${d}</svg>`;
const ICON = {
  edit: icon(`<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>`),
  // Quotation marks drawn solid (outlined they read as "99").
  cite: icon(`<path class="solid" d="M4 7.5A1.5 1.5 0 0 1 5.5 6h4A1.5 1.5 0 0 1 11 7.5V12c0 3.6-2 5.8-5.2 6.3l-.6-1.8c1.8-.5 2.8-1.9 2.9-4H5.5A1.5 1.5 0 0 1 4 11zM13 7.5A1.5 1.5 0 0 1 14.5 6h4A1.5 1.5 0 0 1 20 7.5V12c0 3.6-2 5.8-5.2 6.3l-.6-1.8c1.8-.5 2.8-1.9 2.9-4h-2.6A1.5 1.5 0 0 1 13 11z"/>`),
  download: icon(`<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>`),
};

const personUrl = (id) => `/people/${id}/`;
const personLink = (id) => `<a href="${personUrl(id)}">${esc(people.get(id)?.name ?? id)}</a>`;
// A year span: "1821–1901", "?–1882", "c. 1964–2000" (a birth year the source gives as about or
// an estimate, `bornPrecision`). Dates only; refs and readings never go into it.
const span = (x) => (x?.born || x?.died ? `${x.born && x.bornPrecision ? "c. " : ""}${x.born ?? "?"}–${x.died ?? ""}` : "");
// The years shown beside a name on a lineage chart: the person's own record first (the same years as
// their page), else what this lineage gives. Plain text: the person's page carries the sources.
const datesOf = (id, m = {}) => span(people.get(id)) || (m.years ? String(m.years) : span(m));
// What one lineage's sources say about the years, with refs: shown on the person's page only.
// A link the sources draw although the two people's years leave no room for it (`doubt: chronology`).
const doubtTag = (k) =>
  (k?.doubt ? `<span class="kind kind-uncertain">dates do not fit</span>` : "") +
  // A source names the student the teacher's successor; one of the link's own sources says it did not happen.
  (k?.succession ? `<span class="kind">named successor</span>` : "") +
  (Object.values(k?.stance ?? {}).includes("disputes") ? `<span class="kind kind-uncertain">disputed</span>` : "");
const lineageYears = (m, note) => (m.yearsNote ? note(m.yearsNote) : m.years ? esc(m.years) : span(m));

// Lineage notes cite sources inline: "[S11]", "[S10][S14]", "[S11, unchecked]", "[cdk-ben-lo]", a bare
// "S2 gives …", and lists of further sources: "Also: S14, S20." or "Also: xyq-lu-songgao (met him in
// Shanghai at 19), xyq-lineage." Readers never see these ids. refs(l, base) gives:
//   text(raw)          the text escaped, each ref a small link to its entry in the lineage's source
//                      list, labelled with that entry's number (bracketed: superscript; bare: "source 2")
//   note(raw, mainIds) the same, with every "Also:" list taken out: an annotated source keeps its words
//                      ("Met him in Shanghai at 19¹"), the rest join the link's own sources in one
//                      superscript at the end, without repeating a source the note already cites.
// base is "" on the lineage page, the lineage's URL elsewhere. A bracketed id that only another lineage
// lists links there. An id nobody lists stays plain text.
const REF = /(\s?)\[([^\]\s,]+)(,[^\]]*)?\]|\b([Ss]\d+[a-z]?|[a-z][a-z0-9]*(?:-[a-z0-9]+)+)(\.yaml)?\b/g;
const lineageSource = new Map();
for (const l of lineages)
  (l.sources ?? []).forEach((s, i) => {
    const k = String(s.id).toLowerCase();
    if (!lineageSource.has(k)) lineageSource.set(k, { s, n: i + 1, l });
  });
const refLink = (hit, label = String(hit.n)) =>
  `<a class="ref" href="${hit.href}#src-${esc(hit.s.id)}" title="${esc(hit.s.title)}" aria-label="source ${hit.n}: ${esc(hit.s.title)}">${esc(label)}</a>`;
const sup = (hits) => (hits.length ? `<sup class="refs">${hits.map((h) => refLink(h)).join(",")}</sup>` : "");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function refs(l, base = "") {
  const ids = new Map((l.sources ?? []).map((s, i) => [String(s.id).toLowerCase(), { s, n: i + 1, href: base }]));
  const find = (id, anyLineage) => {
    const k = String(id).toLowerCase();
    if (ids.has(k)) return ids.get(k);
    const far = anyLineage && !/^s\d/.test(k) ? lineageSource.get(k) : null;
    return far ? { ...far, href: `/lineages/${far.l.id}/` } : null;
  };
  // Escapes text and links its refs; returns the html and the sources it cited.
  // A person or lineage id in a note ("Told as pan-yuba teaching xie-zhongxiang", "See
  // drunken-boxing.yaml") reads as the person's name or the lineage's title, linked; "Li Zunsi
  // (li-zunsi)" loses the id.
  const named = (id, yaml) => {
    const lin = lineages.find((x) => x.id === id);
    if (lin && (yaml || !people.has(id))) return `<a href="/lineages/${lin.id}/">${esc(lin.title)}</a>`;
    return !yaml && people.has(id) ? personLink(id) : null;
  };
  const link = (raw) => {
    let text = String(raw);
    for (const m of [...text.matchAll(/ \(([a-z][a-z0-9]*(?:-[a-z0-9]+)+)\)/g)].reverse()) {
      const name = people.get(m[1])?.name;
      if (name && text.slice(0, m.index).endsWith(name))
        text = text.slice(0, m.index - name.length) + m[1] + text.slice(m.index + m[0].length);
    }
    const cited = [];
    let out = "";
    let at = 0;
    let lastSup = -1;
    for (const m of text.matchAll(REF)) {
      const hit = !m[5] && find(m[2] ?? m[4], !!m[2] || m[4].includes("-"));
      if (!hit) {
        const name = m[4] && named(m[4], !!m[5]);
        if (name) { out += esc(text.slice(at, m.index)) + name; at = m.index + m[0].length; }
        continue;
      }
      cited.push(hit);
      out += esc(text.slice(at, m.index));
      if (m[2] && m.index + m[1].length > 0) {
        const a = refLink(hit) + (m[3] ? `<span class="ref-note">${esc(m[3])}</span>` : "");
        if (lastSup === m.index && out.endsWith("</sup>")) out = `${out.slice(0, -6)},${a}</sup>`;
        else out += `<sup class="refs">${a}</sup>`;
        lastSup = m.index + m[0].length;
      } else {
        // A bare ref is part of the sentence ("S10 lists him …"): the word stays, the number is a superscript.
        const start = !out.trim() || /[.!?]["')]?\s*$/.test(out);
        out += `${start ? "Source" : "source"}<sup class="refs">${refLink(hit)}</sup>`;
      }
      at = m.index + m[0].length;
    }
    return { html: out + esc(text.slice(at)), cited };
  };
  // One "Also: a, b (words), c." list starting at i (just after "Also: "), or null if it is not one.
  const alsoList = (t, i) => {
    const items = [];
    for (;;) {
      const id = /^[A-Za-z0-9][\w-]*/.exec(t.slice(i))?.[0];
      const hit = id && find(id, true);
      if (!hit) return null;
      i += id.length;
      let words = "";
      if (/^\s*\(/.test(t.slice(i))) {
        const open = t.indexOf("(", i);
        let depth = 0;
        let j = open;
        for (; j < t.length; j++) {
          if (t[j] === "(") depth++;
          if (t[j] === ")" && --depth === 0) break;
        }
        if (j >= t.length) return null;
        words = t.slice(open + 1, j).trim();
        i = j + 1;
      }
      // "Also: id: what it says." or "Also: id, which says what."
      // "Also: a and b, as X." gives the words to every source of the list.
      const lead = !words && [": ", ", which says ", ", as "].find((x) => t.startsWith(x, i));
      if (lead) {
        const stop = t.slice(i).search(/\.(\s|$)/);
        if (stop < 0) return null;
        let said = t.slice(i + lead.length, i + stop).trim();
        if (lead === ", as ") said = `as ${said}`;
        return { items: [...items, { hit }].map((x) => ({ hit: x.hit, words: said })), end: i + stop + 1 };
      }
      items.push({ hit, words });
      if (t.startsWith(", ", i)) { i += 2; continue; }
      if (t.startsWith(" and ", i)) { i += 5; continue; }
      if (t[i] === "." || t[i] === ";") i++;
      else if (i < t.length && !/^\s/.test(t[i])) return null;
      return { items, end: i };
    }
  };
  const note = (raw, main = []) => {
    let t = String(raw ?? "");
    const also = [];
    for (let at = t.indexOf("Also: "); at >= 0; at = t.indexOf("Also: ", at + 1)) {
      const list = alsoList(t, at + 6);
      if (!list) continue;
      also.push(...list.items);
      t = (t.slice(0, at) + t.slice(list.end)).replace(/\s{2,}/g, " ");
      at -= 1;
    }
    const { html, cited } = link(t.trim());
    const seen = new Set(cited.map((h) => h.href + h.s.id));
    const byWords = new Map();
    for (const x of also.filter((y) => y.words)) {
      seen.add(x.hit.href + x.hit.s.id);
      byWords.set(x.words, [...(byWords.get(x.words) ?? []), x.hit]);
    }
    const said = [...byWords].map(([w, hits]) => `${link(cap(w)).html}${sup(hits)}.`);
    const rest = [...main.filter(Boolean), ...also.filter((x) => !x.words).map((x) => x.hit)].filter((h) => {
      const k = h.href + h.s.id;
      return seen.has(k) ? false : (seen.add(k), true);
    });
    return [html, ...said].filter(Boolean).join(" ") + sup(rest.sort((a, b) => a.n - b.n));
  };
  return { text: (raw) => link(raw).html, note, find };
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
// "Suggest a change": the form knows the page it came from by its address, so a link from a
// section opens it already pointed at that part (like a wiki's per-section edit link).
// Whatever else the page knows comes along too and fills the form's fields: the art (art), and
// whether a new name is a teacher or a student of this person (rel).
const suggestUrl = (path, name, { kind, part, art, rel } = {}) => {
  const q = new URLSearchParams(Object.entries({ page: path, name: path ? name : "", part, art, rel }).filter(([, v]) => v));
  return `/suggest/${kind ? `${kind}/` : ""}${q.size ? `?${q}` : ""}`.replace(/&/g, "&amp;");
};
const sectionLink = (path, name, kind, part, more = {}) =>
  ` <a class="sec-suggest" href="${suggestUrl(path, name, { kind, part, ...more })}" aria-label="Suggest a change: ${esc(part)}">✎ Suggest</a>`;
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...o }).replace(/</g, "\\u003c")}</script>`;

// ---- Citing ------------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (iso) => { const x = new Date(iso); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
const BUILT = new Date().toISOString();
const SHORT = H.head?.slice(0, 7);
/** "Cite this page": a plain citation and BibTeX, each with a Copy button. The address of a record never
 * changes (ids are stable; a merged id redirects); the version pins the data exactly as it was read. */
function citeBox(path, title, editFile) {
  const url = `${SITE}/${path}/`;
  const ver = H.head ? ` Data version ${SHORT}, ${longDate(H.headDate)}.` : "";
  const key = `neijia-${path.replace(/[^a-z0-9]+/gi, "-")}`;
  const bib = `@misc{${key},
  title        = {${esc(title)}},
  howpublished = {Neijia Wiki},
  url          = {${url}},${H.head ? `\n  note         = {Data version ${SHORT}, ${H.headDate.slice(0, 10)}},` : ""}
  urldate      = {<span data-today="iso">${BUILT.slice(0, 10)}</span>}
}`;
  const pinned = H.head && editFile ? ` <a href="${REPO}/blob/${H.head}/${editFile}">The data of this version</a> stays readable at its own address.` : "";
  return `
<details class="kinds-box cite-box" id="cite"><summary><h2>Cite this page</h2></summary>
<p class="cite-text" id="cite-plain">“${esc(title)}.” <em>Neijia Wiki</em>. ${url}.${ver} Retrieved <span data-today="long">${longDate(BUILT)}</span>.</p>
<p><button type="button" class="copy" data-copy="cite-plain">Copy citation</button></p>
<pre class="cite-text" id="cite-bib">${bib}</pre>
<p><button type="button" class="copy" data-copy="cite-bib">Copy BibTeX</button></p>
<p class="sub">This address stays the same.${pinned} Free to reuse: data CC0, articles CC BY-SA 4.0, unless the page says otherwise.</p>
</details>`;
}

// Section pages under the start page, for the breadcrumb trail search engines show above a result.
const SECTION = Object.fromEntries(NAV.map(([href, label]) => [href.slice(1, -1), label]));
SECTION.books = "Classic texts";
SECTION.unverified = "Unverified";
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
function page(path, { title, fullTitle, body, editFile, description, ld, ogType = "website", noindex, file = "index.html", cite, tools = "", known = {} }) {
  const edit = editFile ? ` · <a href="${REPO}/blob/main/${editFile}">Data</a>` : "";
  const url = `${SITE}/${path ? `${path}/` : ""}`;
  const suggest = suggestUrl(path.startsWith("suggest") ? "" : path, title);
  // Record pages (a person, lineage, curriculum or text) get the tools row under the title and the
  // citation box at the end: stable address, data version, retrieval date.
  if (cite) {
    const row = `<p class="page-tools"><a class="suggest" href="${suggestUrl(path, title, known)}" aria-label="Edit: suggest a change to this page">${ICON.edit}Edit</a><a href="#cite" data-open="cite" aria-label="Cite this page">${ICON.cite}Cite</a>${tools}</p>`;
    body = body.replace(/(<h1 class="title"[\s\S]*?<\/h1>(?:\s*<p class="(?:aka|stats)">[\s\S]*?<\/p>)?)/, `$1\n${row}`) + citeBox(path, title, editFile);
  }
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
<link rel="alternate" type="application/atom+xml" href="/recent.xml" title="Neijia Wiki: recently added">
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
  <div class="search" role="search"><input type="search" placeholder="Search names and texts" aria-label="Search names and texts" autocomplete="off" aria-controls="search-results"><ul class="results" id="search-results" aria-label="Search results" hidden></ul><span class="sr" role="status" aria-live="polite"></span></div>
  <button type="button" class="theme-toggle" aria-pressed="false" aria-label="Yin theme (dark)" title="Switch Yin and Yang theme">${TAIJI}</button>
</header>
<main id="main" tabindex="-1">
${markChinese(body)}
</main>
<footer>
  <p><a href="${suggest}">Suggest a change</a>${edit} · <a href="/recent/">Recently added</a> · <a href="/contribute/">Contribute</a> · <a href="/license/">Licence</a></p>
  <p class="sub">© ${COPYRIGHT_YEARS} <a href="/contribute/#contributors">the Neijia Wiki contributors</a>. Data <a href="${LICENCE["CC0-1.0"].url}" rel="license">CC0</a>, articles <a href="${LICENCE["CC-BY-SA-4.0"].url}" rel="license">CC BY-SA 4.0</a>, except where a page says otherwise; photos keep the licence shown beside them. Every claim names its source; lineage claims are the source's, not the wiki's.</p>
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

// The tree as drawn: each person once, under the first teacher met when walking the data in its
// own order; under any other teacher a pointer (ghost). Then every branch is sorted by how many it
// holds below (leaves and sub-branches together), most first; ties keep the data's order. The page,
// the phone list and the SVG all draw this one tree. `starts` draws one line from its founders.
function treeOf(l, starts) {
  const links = new Map();
  const hasTeacher = new Set();
  for (const k of l.links ?? []) {
    if (!TREE_KINDS.has(k.kind) || k.teacher === k.student) continue;
    if (!links.has(k.teacher)) links.set(k.teacher, []);
    links.get(k.teacher).push(k);
    hasTeacher.add(k.student);
  }
  const placed = new Set();
  const place = (id) => {
    placed.add(id);
    for (const k of links.get(id) ?? []) if (!placed.has(k.student)) place(k.student);
  };
  const roots = [];
  for (const id of starts ?? (l.people ?? []).map((m) => m.id).filter((id) => !hasTeacher.has(id) && links.has(id))) {
    if (placed.has(id)) continue;
    roots.push(id);
    place(id);
  }
  // Placement again in the same order, now recording who is drawn where.
  const home = new Map();
  const kids = new Map();
  const walk = (id) => {
    const list = [];
    for (const k of links.get(id) ?? []) {
      const ghost = home.has(k.student) && home.get(k.student) !== k;
      if (!home.has(k.student)) home.set(k.student, k);
      list.push({ k, ghost });
      if (!ghost) walk(k.student);
    }
    kids.set(id, list);
  };
  for (const r of roots) { home.set(r, null); walk(r); }
  const size = new Map();
  const sizeOf = (id) => {
    if (!size.has(id)) size.set(id, (kids.get(id) ?? []).reduce((n, c) => n + (c.ghost ? 0 : 1 + sizeOf(c.k.student)), 0));
    return size.get(id);
  };
  const bySize = (a, b) => b.n - a.n;
  for (const [id, list] of kids)
    kids.set(id, list.map((c, i) => ({ ...c, i, n: c.ghost ? -1 : sizeOf(c.k.student) })).sort((a, b) => bySize(a, b) || a.i - b.i));
  roots.forEach((r) => sizeOf(r));
  const sortedRoots = roots.map((id, i) => ({ id, i, n: size.get(id) })).sort((a, b) => bySize(a, b) || a.i - b.i).map((x) => x.id);
  return { roots: sortedRoots, kids, size, count: home.size };
}

// The chart on a lineage page or a line page: a folding tree on wide screens, a step-by-step list
// on phones (built in app.js from the same markup).
const OPEN_DEPTH = 3;
function chartHtml(l, tree, what = "lineage") {
  const memberOf = new Map((l.people ?? []).map((m) => [m.id, m]));
  const srcNo = (k) => {
    const i = (l.sources ?? []).findIndex((x) => x.id === k.source);
    return i > 0 ? sup([{ s: l.sources[i], n: i + 1, href: "" }]) : "";
  };
  const node = (id, via, ghost, depth) => {
    const kind = via?.kind ?? "root";
    if (ghost)
      return `<li class="link-${esc(kind)}"><a class="node ghost" href="#p-${esc(id)}" data-jump="${esc(id)}">${esc(people.get(id)?.name ?? id)} <span class="sub" aria-hidden="true">↗</span><span class="sr">, drawn under another teacher: go there</span></a></li>`;
    const y = esc(datesOf(id, memberOf.get(id) ?? {}));
    const tag = via && via.kind !== "disciple" && via.kind !== "student" ? `<span class="kind kind-${esc(via.kind)}">${esc(via.kind)}</span>` : "";
    const conf = (via?.confidence ? `<span class="kind">${esc(via.confidence)} confidence</span>` : "") + doubtTag(via);
    const kids = tree.kids.get(id) ?? [];
    const n = tree.size.get(id) ?? 0;
    const open = depth < OPEN_DEPTH;
    const sc = via ? srcNo(via) : "";
    const name = esc(people.get(id)?.name ?? id);
    const card = `<div class="node" id="p-${esc(id)}"><span class="who">${personLink(id)}${y ? ` <span class="years">${y}</span>` : ""}</span>${tag || conf || sc ? `<span class="meta">${tag}${conf}${sc}</span>` : ""}${kids.length ? `<button type="button" class="fold" aria-expanded="${open}" aria-controls="u-${esc(id)}" data-n="${n}" data-name="${name}" aria-label="${n} below ${name}" title="${open ? "Fold" : "Show"} ${n} below">${open ? "−" : `+${n}`}</button>` : ""}</div>`;
    return `<li class="link-${esc(kind)}${kids.length && !open ? " folded" : ""}">${card}${kids.length ? `<ul id="u-${esc(id)}">${kids.map((c) => node(c.k.student, c.k, c.ghost, depth + 1)).join("")}</ul>` : ""}</li>`;
  };
  return `<div class="chart-tools"><button type="button" data-all="open">Unfold all</button><button type="button" data-all="fold">Fold to ${OPEN_DEPTH} generations</button><input type="search" class="find" placeholder="Find in this ${what}" aria-label="Find in this ${what}"><span class="sr find-status" role="status" aria-live="polite"></span><span class="legend">Links come from source<sup>1</sup> unless marked. <i class="l-disciple"></i>disciple <i class="l-student"></i>student <i class="l-legendary"></i>legend or disputed</span></div>
<div class="stepper"></div>
<div class="chart-wrap"><ul class="chart">${tree.roots.map((r) => node(r, null, false, 0)).join("")}</ul></div>`;
}

const chartHelp = (l, kinds) => `<details class="kinds-box chart-help"><summary><h3>How to browse the lineage</h3></summary><p class="how">Each link carries the source that states it. Tap − or + to fold a branch. Branches with the most people below come first. Someone with several teachers is drawn under the first; under the others a small ↗ card leads to them.</p>${kinds ? `<h4>Kinds of link</h4><dl class="kinds">${kinds}</dl>` : ""}</details>`;
const lineUrl = (l, x) => `/lineages/${l.id}/${x.id}/`;

function lineagePage({ doc: l, file }) {
  const R = refs(l);
  const ref = R.text;
  const firstSrc = l.sources?.[0]?.id;
  const linkNote = (k) => R.note(k.note, [R.find(k.source ?? firstSrc)]);
  const tree = chartHtml(l, treeOf(l));
  const other = (l.links ?? []).filter((k) => !TREE_KINDS.has(k.kind));
  const lic = LICENCE[licenceOf(l)];
  // Lines, each with its branches (a line entry with `within`) listed under it.
  const lineItem = (x) => {
    const sub = branchesOf(l, x);
    return `<li><a href="${lineUrl(l, x)}"><strong>${esc(x.name)}</strong></a>, drawn from ${(x.startsAt ?? []).map(personLink).join(" and ")} <span class="sub">${plural(treeOf(l, x.startsAt).count, "teacher", "teachers")}</span>${sub.length ? `<ul>${sub.map(lineItem).join("")}</ul>` : ""}</li>`;
  };
  const lines = (l.lines ?? []).filter((x) => !x.within).map(lineItem).join("");
  const curr = d.curricula.filter((c) => (c.doc.taughtIn ?? []).some((t) => t.lineage === l.id));
  const kinds = Object.entries(l.linkKinds ?? {})
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
    .join("");
  const body = `
<p class="page-kind">Lineage</p>
<h1 class="title">${esc(l.title)}</h1>
<p class="stats"><span class="chip">${plural((l.people ?? []).length, "teacher", "teachers")}</span><span class="chip">${plural((l.links ?? []).length, "link", "links")}</span></p>
${l.license && l.license !== "CC0-1.0" ? `<p class="note">This lineage is under <a href="${lic.url}">${lic.name}</a>, not CC0. Credit: ${(l.sources ?? []).filter((s) => s.creators).slice(0, 1).map(sourceCite).join("")}${l.sources?.[0]?.withHelpOf ? `, with the help of ${esc(l.sources[0].withHelpOf.join(", "))}` : ""}.</p>` : ""}
${lines ? `<h2>${(l.lines ?? []).filter((x) => !x.within).every((x) => kindOf(x) === "art") ? "Arts" : (l.lines ?? []).filter((x) => !x.within).every((x) => kindOf(x) === "style") ? "Styles" : "Lines"}</h2><ul>${lines}</ul>` : ""}
<h2>Who taught whom</h2>
${chartHelp(l, kinds)}
${tree}
${other.length ? `<h2>Other ties</h2><ul>${other.map((k) => `<li>${personLink(k.teacher)} and ${personLink(k.student)}: <span class="kind">${esc(k.kind)}</span>${doubtTag(k)} ${linkNote(k)}</li>`).join("")}</ul>` : ""}
${curr.length ? `<h2>Curricula taught in this lineage</h2><ul>${curr.map((c) => `<li><a href="/curricula/${c.doc.id}/">${esc(c.doc.name)}</a></li>`).join("")}</ul>` : ""}
<h2>Sources</h2>
<ol class="sources">${/* A source's changes field is the research log (how and when it was read): kept in the data,
    never shown, except the changes made to a licensed work (CC BY-SA asks that they be stated). */ ""}${(l.sources ?? []).map((s, i) => `<li id="src-${esc(s.id)}">${sourceCite(s)}${i === 0 && licenceOf(l) !== "CC0-1.0" && s.changes ? `<br><span class="sub">${ref(s.changes)}</span>` : ""}</li>`).join("")}</ol>`;
  page(`lineages/${l.id}`, { cite: true, tools: `<a href="/lineages/${l.id}/chart.svg" download="${l.id}-lineage.svg" aria-label="Chart: download it as an image">${ICON.download}Chart</a>`, known: { art: lineageArt(l) }, title: l.title, fullTitle: `${l.title} lineage: who taught whom · ${SITE_NAME}`, body, editFile: file, description: `Who taught whom in ${l.title}: ${(l.people ?? []).length} names and ${(l.links ?? []).length} teacher and student links, each with the source that states it.`,
    ld: { "@type": "WebPage", name: l.title, license: lic.url, isPartOf: { "@type": "WebSite", name: SITE_NAME, url: `${SITE}/` } } });
}

// What a line is: an art the lineage joins, a style, a branch (`within` another line) or just a line.
const kindOf = (x) => x.kind ?? (x.within ? "branch" : "line");
const an = (w) => (/^[aeiou]/.test(w) ? `an ${w}` : `a ${w}`);
// A line's branches: the lines whose `within` names it.
const branchesOf = (l, x) => (l.lines ?? []).filter((y) => y.within === x.id);
// The art a page is about, to fill the suggestion form's "In which art?". A lineage that joins
// several arts (lines of kind art) names no single art; one that joins none is its own art.
const artLines = (l) => (l.lines ?? []).filter((x) => kindOf(x) === "art");
const lineArt = (l, x) => {
  for (let up = x, seen = 0; up && seen < 20; up = (l.lines ?? []).find((y) => y.id === up.within), seen++) if (kindOf(up) === "art") return up.name;
  return artLines(l).length ? "" : l.title;
};
const lineageArt = (l) => (artLines(l).length ? "" : l.title);
// A person's art in a lineage: the art whose founder is nearest above them (or they themselves),
// going up the teacher links. Li Luoneng learned Dai Xin Yi Quan, yet his students are Xing Yi Quan.
const personArt = (l, id) => {
  const arts = artLines(l);
  if (!arts.length) return l.title;
  const up = new Map();
  for (const k of l.links ?? []) if (TREE_KINDS.has(k.kind)) up.set(k.student, [...(up.get(k.student) ?? []), k.teacher]);
  const seen = new Set([id]);
  for (let row = [id]; row.length; ) {
    const hit = arts.filter((x) => row.some((y) => (x.startsAt ?? []).includes(y)));
    if (hit.length) return hit.map((x) => x.name).join(", ");
    row = row.flatMap((y) => up.get(y) ?? []).filter((y) => !seen.has(y) && seen.add(y));
  }
  return "";
};

// A line's own page: the same chart, drawn only from the line's founders down. A branch is a line
// inside a line (`within`): its page says which line it belongs to; a line's page lists its branches.
function linePage({ doc: l, file }, x) {
  const parent = x.within ? (l.lines ?? []).find((y) => y.id === x.within) : null;
  const branches = branchesOf(l, x);
  const t = treeOf(l, x.startsAt ?? []);
  const kinds = Object.entries(l.linkKinds ?? {}).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  const lic = LICENCE[licenceOf(l)];
  const curr = d.curricula.filter((c) => (c.doc.taughtIn ?? []).some((w) => w.lineage === l.id && w.line === x.id));
  // Way back up, as the phone chart's path does: lineage, then each line the branch sits in.
  const ancestors = [];
  for (let up = parent; up && !ancestors.includes(up); up = up.within ? (l.lines ?? []).find((y) => y.id === up.within) : null) ancestors.unshift(up);
  const trail = [`<a href="/lineages/${l.id}/">${esc(l.title)}</a>`, ...ancestors.map((y) => `<a href="${lineUrl(l, y)}">${esc(y.name)}</a>`)];
  const body = `
<nav class="page-crumbs" aria-label="Breadcrumb">${trail.join('<span class="sep" aria-hidden="true">›</span>')}</nav>
<p class="page-kind">${parent ? `${cap(kindOf(x))} of ${an(kindOf(parent))}` : `${cap(kindOf(x))} in a lineage`}</p>
<h1 class="title">${esc(x.name)}</h1>
<p class="lead">${parent ? `${cap(an(kindOf(x)))} of <a href="${lineUrl(l, parent)}">${esc(parent.name)}</a>, ${an(kindOf(parent))} in the <a href="/lineages/${l.id}/">${esc(l.title)}</a> lineage` : kindOf(x) === "art" ? `One of the arts the <a href="/lineages/${l.id}/">${esc(l.title)}</a> lineage brings together` : `${cap(an(kindOf(x)))} of the <a href="/lineages/${l.id}/">${esc(l.title)}</a> lineage`}, drawn from ${(x.startsAt ?? []).map(personLink).join(" and ")}.</p>
<p class="stats"><span class="chip">${plural(t.count, "teacher", "teachers")}</span></p>
${l.license && l.license !== "CC0-1.0" ? `<p class="note">This lineage is under <a href="${lic.url}">${lic.name}</a>, not CC0. Credit: ${(l.sources ?? []).filter((s) => s.creators).slice(0, 1).map(sourceCite).join("")}${l.sources?.[0]?.withHelpOf ? `, with the help of ${esc(l.sources[0].withHelpOf.join(", "))}` : ""}.</p>` : ""}
<h2>Who taught whom</h2>
${chartHelp(l, kinds)}
${chartHtml(l, t, "line")}
${branches.length ? `<h2>${branches.every((y) => kindOf(y) === "line") ? "Lines" : "Branches"} in this ${kindOf(x)}</h2><ul>${branches.map((y) => `<li><a href="${lineUrl(l, y)}"><strong>${esc(y.name)}</strong></a>, drawn from ${(y.startsAt ?? []).map(personLink).join(" and ")} <span class="sub">${plural(treeOf(l, y.startsAt).count, "teacher", "teachers")}</span></li>`).join("")}</ul>` : ""}
${curr.length ? `<h2>Curricula taught in this ${kindOf(x)}</h2><ul>${curr.map((c) => `<li><a href="/curricula/${c.doc.id}/">${esc(c.doc.name)}</a></li>`).join("")}</ul>` : ""}
<h2>Sources</h2>
<ol class="sources">${(l.sources ?? []).map((s) => `<li id="src-${esc(s.id)}">${sourceCite(s)}</li>`).join("")}</ol>`;
  page(`lineages/${l.id}/${x.id}`, { cite: true, tools: `<a href="${lineUrl(l, x)}chart.svg" download="${l.id}-${x.id}-line.svg" aria-label="Chart: download it as an image">${ICON.download}Chart</a>`, known: { art: lineArt(l, x) }, title: `${x.name}`, fullTitle: `${x.name}, ${an(kindOf(x))} in ${l.title}: who taught whom · ${SITE_NAME}`, body, editFile: file, description: `Who taught whom in the ${x.name} ${kindOf(x)} of ${l.title}, from ${(x.startsAt ?? []).map((id) => people.get(id)?.name ?? id).join(" and ")}: ${t.count} names, each link with the source that states it.`,
    ld: { "@type": "WebPage", name: `${x.name} (${l.title})`, license: lic.url, isPartOf: { "@type": "WebSite", name: SITE_NAME, url: `${SITE}/` } } });
}

// ---- Person pages --------------------------------------------------------------------------

// The person's own English Wikipedia article, when their years, facts or bio cite it.
function wikipediaOf(p, bio) {
  const names = new Set([p.name, ...(p.alsoKnownAs ?? [])].map((n) => n.toLowerCase()));
  const keys = [p.bornSource, p.yearsSource, ...(p.otherYears ?? []).flatMap((o) => o.sources ?? []), ...(p.facts ?? []).flatMap((f) => f.sources ?? []), ...(bio?.bio ?? []).flatMap((b) => b.sources ?? [])].filter(Boolean);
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
      const R = refs(l, `/lineages/${l.id}/`);
      const ref = R.text;
      // One row for each person; a tie that several sources draw keeps each source's kind and words.
      const said = (k) => `<span class="kind">${esc(k.kind)}</span>${doubtTag(k)} <span class="sub">${R.note(k.note, [R.find(k.source ?? l.sources?.[0]?.id)])}</span>`;
      const rows = (links, who) => {
        const by = new Map();
        for (const k of links) by.set(k[who], [...(by.get(k[who]) ?? []), k]);
        return [...by].map(([other, ks]) => `<li>${personLink(other)} ${ks.map(said).join("; ")}</li>`).join("");
      };
      const teachers = (l.links ?? []).filter((k) => k.student === p.id);
      const students = (l.links ?? []).filter((k) => k.teacher === p.id);
      const y = lineageYears(m, R.note);
      return `<section class="in-lineage">
<h2><a href="/lineages/${l.id}/">${esc(l.title)}</a></h2>
${y || m.generation != null || m.note ? `<p>${y ? `Years in this lineage's sources: ${y}. ` : ""}${m.generation != null ? `Generation row ${esc(m.generation)}. ` : ""}${m.note ? R.note(m.note) : ""}</p>` : ""}
${teachers.length ? `<h3>Teachers${sectionLink(`people/${p.id}`, p.name, "add", `Teachers in ${l.title}`, { art: personArt(l, p.id), rel: "teacher" })}</h3><ul>${rows(teachers, "teacher")}</ul>` : ""}
${students.length ? `<h3>Students${sectionLink(`people/${p.id}`, p.name, "add", `Students in ${l.title}`, { art: personArt(l, p.id), rel: "student" })}</h3><ul>${rows(students, "student")}</ul>` : ""}
</section>`;
    })
    .join("");
  const bioFile = bios.get(p.id);
  const bio = bioFile?.doc;
  // The page's own sources (years, facts, life) are numbered in the order they are cited, each a
  // superscript to one list: under the life story when there is one, else at the foot of the facts.
  const local = new Map((bio?.sources ?? []).map((s) => [s.id, { ...s, foundAt: s.url }]));
  const order = [];
  const num = (sid) => {
    if (!order.includes(sid)) order.push(sid);
    return order.indexOf(sid) + 1;
  };
  const fn = (sids) => {
    const list = sids.filter((sid) => sid && (local.has(sid) || sourceOf(sid)));
    return list.length ? `<sup class="fn">${list.map((sid) => `<a href="#bio-${num(sid)}">${num(sid)}</a>`).join(",")}</sup>` : "";
  };
  const yrs = span(p);
  const mainFn = yrs ? fn([p.bornSource, p.yearsSource]) : "";
  const other = (p.otherYears ?? []).map((o) => `${o.precision === "circa" ? "about " : ""}${span(o)}${o.precision === "estimate" ? " (an estimate)" : ""}${fn(o.sources ?? [])}`);
  const yrsHtml = yrs ? `<p>${yrs}${p.born && p.bornPrecision === "estimate" ? " (the birth year an estimate)" : ""}${mainFn}${other.length ? `. Other sources give ${other.join(", ")}.` : ""}</p>` : "";
  const facts = (bio?.bio?.length ? [] : p.facts ?? []).map((f) => `<li>${esc(f.text)}${fn(f.sources ?? [])}</li>`).join("");
  const sourceList = () => `<ol class="sources bio-sources">${order.map((sid, i) => `<li id="bio-${i + 1}">${sourceCite(local.get(sid) ?? sourceOf(sid))}</li>`).join("")}</ol>`;
  let lifeHtml = "";
  if (bio) {
    const text = (bio.bio ?? [])
      .map((b) => `${esc(b.text)}<sup class="fn">${b.sources.map((sid) => `<a href="#bio-${num(sid)}">${num(sid)}</a>`).join(",")}</sup>`)
      .join(" ");
    if (bio.deceased && !order.includes(bio.deceased.source)) num(bio.deceased.source);
    const ph = bio.photo;
    const photo = ph
      ? `<figure class="portrait"><img src="/photos/${esc(ph.file)}" alt="${esc(ph.alt ?? p.name)}" width="${esc(ph.width)}" height="${esc(ph.height)}" decoding="async">
<figcaption>${esc(ph.caption)}<br><span class="credit">${ph.nonFree
          ? `${esc(ph.author)}, non-free, shown under fair use (${esc(ph.nonFree.rationale)}), via <a href="${esc(ph.source)}" rel="nofollow">${esc(ph.nonFree.from)}</a>; not part of the wiki's open data`
          : `${esc(ph.author)}, ${ph.licenseUrl ? `<a href="${esc(ph.licenseUrl)}" rel="license nofollow">${esc(ph.license)}</a>` : esc(ph.license)}, via <a href="${esc(ph.source)}" rel="nofollow">Wikimedia Commons</a>`}</span></figcaption></figure>`
      : "";
    lifeHtml = `<section class="life">${photo}
${text ? `<h2>Life${sectionLink(`people/${p.id}`, p.name, "life", "Life")}</h2><p class="bio">${text}</p>
${sourceList()}
<p class="sub">Written in the wiki's own words from the sources above. <a href="${suggestUrl(`people/${p.id}`, p.name, { kind: "life", part: "Life" })}">Suggest a change to this life story</a>.</p>` : ""}
</section>`;
  }
  const curr = curriculaUnder.get(p.id) ?? [];
  const body = `
<h1 class="title">${esc(p.name)}</h1>
${p.alsoKnownAs?.length ? `<p class="aka">${p.alsoKnownAs.map(esc).join(" · ")}</p>` : ""}
${yrsHtml}
${facts ? `<ul class="facts">${facts}</ul>` : ""}
${lifeHtml}
${curr.length ? `<p>Curricula placed under ${esc(p.name)}: ${curr.map((c) => `<a href="/curricula/${c.id}/">${esc(c.name)}</a>`).join(", ")}</p>` : ""}
${blocks}
${order.length && !lifeHtml.includes("bio-sources") ? `<h2>Sources</h2>${sourceList()}` : ""}`;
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
      ...(p.born && !p.bornPrecision ? { birthDate: String(p.born) } : {}),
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
  const arts = [...new Set((memberships.get(p.id) ?? []).flatMap(({ lineage: l }) => personArt(l, p.id).split(", ")).filter(Boolean))];
  page(`people/${p.id}`, { cite: true, known: { art: arts.join(", ") }, title: p.name, fullTitle, body, editFile: d.peopleFile, description, ld, ogType: "profile" });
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
      return `the ${line ? `<a href="${lineUrl(l, line)}">${esc(line.name)}</a>` : esc(t.line)} ${line ? kindOf(line) : "line"} of <a href="/lineages/${t.lineage}/">${esc(l?.title)}</a>`;
    })
    .join("; ");
  // A section read from some of the sources names them, as numbers into the list at the foot.
  const sectionRefs = (s) =>
    s.sources?.length
      ? `<sup class="refs">${s.sources.map((n) => `<a class="ref" href="#src-${n}" title="${esc(c.sources[n - 1]?.title)}" aria-label="source ${n}: ${esc(c.sources[n - 1]?.title)}">${n}</a>`).join(",")}</sup>`
      : "";
  const body = `
<h1 class="title">${esc(c.name)}${c.hanzi ? ` <span class="hanzi">${esc(c.hanzi)}</span>` : ""}</h1>
${c.alsoKnownAs?.length ? `<p class="aka">${c.alsoKnownAs.map(esc).join(" · ")}</p>` : ""}
<p class="lead">${esc(c.summary)}</p>
<p class="sub">An outline: names of practices and their grouping as the sources below give them. No counts or amounts. Branches differ.</p>
${where ? `<p>Taught in: ${where}.</p>` : ""}
${(c.sections ?? []).map((s) => `<h2>${esc(s.name)}${sectionRefs(s)}${sectionLink(`curricula/${c.id}`, c.name, "", s.name)}</h2>${s.note ? `<p class="sub">${esc(s.note)}</p>` : ""}<ul class="items">${(s.items ?? []).map(item).join("")}</ul>`).join("")}
<h2>Sources</h2>
<ol class="sources">${(c.sources ?? []).map((s, i) => `<li id="src-${i + 1}">${sourceCite(s)}</li>`).join("")}</ol>`;
  page(`curricula/${c.id}`, { cite: true, title: c.name, body, editFile: file, description: `${c.name}${c.hanzi ? ` ${c.hanzi}` : ""}: ${c.summary ?? "outline of the curriculum."} Names and grouping from named sources.` });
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
  const cite = (sid) => (sid && srcNo.has(sid) ? sup([{ s: b.sources[srcNo.get(sid) - 1], n: srcNo.get(sid), href: "" }]) : "");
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
    const head = `${who(x)}${tag}${via?.note ? ` <span class="sub">${esc(via.note)}</span>` : ""}${via ? cite(via.source) : ""}${c && c.mark !== "same" ? `<div class="cmp cmp-${c.mark}">${c.mark === "diff" ? "Differs: " : ""}${c.text}</div>` : ""}`;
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
<p class="byline">${authorName(b.author)}${hanziOf(b.author)} · <span class="year">${esc(b.year)}</span>${cite(b.yearSource)}</p>
${b.partOf ? `<p class="sub">${esc(b.partOf)}${cite(b.partOfSource)}</p>` : ""}
<p class="lead">${esc(b.summary)}</p>
<h2>Read it</h2>
<ul class="reads">${reads}</ul>
<p class="sub">Translations are linked, never copied. The wiki records facts the text states, in its own words.</p>
${claims.length ? `<h2>Who taught whom, as this text tells it</h2>${summaryCmp}<ul class="tree book-tree">${tree}</ul>` : ""}
${(b.claimNotes ?? []).length ? `<ul class="claim-notes">${b.claimNotes.map((n) => `<li>${esc(n.text)}${cite(n.source)}</li>`).join("")}</ul>` : ""}
${(b.contents ?? []).length ? `<h2>What it teaches</h2><p class="sub">Names and grouping only, as the text orders them.</p>${b.contents.map((s) => `<h3>${esc(s.name)}${cite(s.source)}</h3><ul class="items">${(s.items ?? []).map(item).join("")}</ul>`).join("")}` : ""}
<h2>Sources</h2>
<ol class="sources">${(b.sources ?? []).map((s) => `<li id="src-${esc(s.id)}">${sourceCite(s)}</li>`).join("")}</ol>`;
  page(`books/${b.id}`, { cite: true, title: b.title, body, editFile: file, description: `${b.title}${b.hanzi ? ` ${b.hanzi}` : ""} (${b.year}): ${b.summary}`,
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
// Each book on /books/ gets an address of its own, so the name search can point at it.
const anchorIds = new Set();
const anchorOf = (prefix, title) => {
  const base = `${prefix}-${String(title).normalize("NFD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60).replace(/-$/, "") || "text"}`;
  let id = base;
  for (let n = 2; anchorIds.has(id); n++) id = `${base}-${n}`;
  anchorIds.add(id);
  return id;
};
for (const g of d.bibliography) for (const b of g.items ?? []) b.anchor = anchorOf("bib", b.title);
for (const r of d.reading) r.anchor = anchorOf("read", r.title);
const bibList = d.bibliography
  .map((g) => `<h3>${esc(g.group)}</h3><ul class="reads biblio">${(g.items ?? []).map((b) => `<li id="${b.anchor}">${esc(b.authors)}, <em>${esc(b.title)}</em>${b.hanzi ? ` <span class="hanzi">${esc(b.hanzi)}</span>` : ""}<br><span class="sub">${[[b.publisher, b.year].filter(Boolean).map(esc).join(", "), (b.isbn ?? []).length ? `ISBN ${b.isbn.map(esc).join(", ")}` : ""].filter(Boolean).join(" · ")} · <a href="${esc(b.checked)}" rel="nofollow">checked</a></span></li>`).join("")}</ul>`)
  .join("");
const freeReads = d.reading
  .map((r) => `<li id="${r.anchor}"><strong>${esc(r.title)}</strong>${r.hanzi ? ` <span class="hanzi">${esc(r.hanzi)}</span>` : ""} <span class="sub">${esc(r.author.name)}${hanziOf(r.author)}</span><ul>${r.links.map((l) => `<li><span class="chip">${esc(l.kind)}</span> <a href="${esc(l.url)}" rel="nofollow">${esc(l.title)}</a></li>`).join("")}</ul></li>`)
  .join("");


// ---- Unverified charts ---------------------------------------------------------------------
// A chart nobody has checked: every link as the chart draws it that no lineage confirms yet, each set
// against every lineage in the wiki. Nothing here enters a lineage without a second source.

const charts = d.unverified.filter((c) => c.doc.id);
const LBY = new Map();
for (const l of lineages) for (const x of l.links ?? []) LBY.set(x.student, [...(LBY.get(x.student) ?? []), { ...x, l }]);
function compareAll(k) {
  if (!k.teacher.id || !k.student.id) return { mark: "out", text: "" };
  const ls = LBY.get(k.student.id) ?? [];
  if (!ls.length) return { mark: "new", text: "not drawn in any lineage of the wiki" };
  const hit = ls.filter((x) => x.teacher === k.teacher.id);
  if (hit.length) {
    const ins = [...new Map(hit.map((x) => [x.l.id, x.l])).values()];
    return { mark: "same", text: `Confirmed: the ${ins.map((l) => `<a href="/lineages/${l.id}/">${esc(l.title)}</a>`).join(" and ")} lineage draws the same link from ${hit.some((x) => x.source || /Also: /.test(x.note ?? "")) ? "its own sources" : "its own source"}` };
  }
  const at = [...new Map(ls.map((x) => [x.teacher, x])).values()];
  return { mark: "diff", text: `the wiki draws ${people.get(k.student.id)?.name} under ${at.map((x) => `${personLink(x.teacher)}${x.kind !== "disciple" && x.kind !== "student" ? ` (${esc(x.kind)})` : ""}`).join(" and ")}` };
}
// Charts whose own sources a lineage cites beside its own ("Also: masters-chart.").
const citedCharts = new Set(charts.filter(({ doc: c }) => (c.sources ?? []).some((s) => lineages.some((l) => (l.links ?? []).some((x) => x.source === s.id || new RegExp(`\\b${s.id}\\b`).test(x.note ?? ""))))).map(({ doc: c }) => c.id));
const whoH = (x) => `${who(x)}${!x.id && x.hanzi && x.hanzi !== x.name ? ` <span class="hanzi">${esc(x.hanzi)}</span>` : ""}`;

function chartPage({ doc: c, file }) {
  const srcNo = new Map((c.sources ?? []).map((s, i) => [s.id, i + 1]));
  const cite = (sid) => (sid && srcNo.has(sid) ? sup([{ s: c.sources[srcNo.get(sid) - 1], n: srcNo.get(sid), href: "" }]) : "");
  const claims = c.claims ?? [];
  const kids = new Map();
  const hasT = new Set();
  for (const k of claims) {
    kids.set(kKey(k.teacher), [...(kids.get(kKey(k.teacher)) ?? []), k]);
    hasT.add(kKey(k.student));
  }
  const roots = [...new Set(claims.map((k) => kKey(k.teacher)))].filter((t) => !hasT.has(t));
  const tally = { same: 0, diff: 0, new: 0, out: 0 };
  const shown = new Set();
  const node = (x, via, up) => {
    const c2 = via ? compareAll(via) : null;
    if (c2) tally[c2.mark]++;
    const key = kKey(x);
    const tag = via && via.kind !== "student" && via.kind !== "disciple" ? ` <span class="kind kind-${esc(via.kind)}">${esc(via.kind)}</span>` : "";
    const ks = up.has(key) ? [] : kids.get(key) ?? [];
    const again = ks.length && shown.has(key);
    shown.add(key);
    const head = `${whoH(x)}${tag}${via?.note ? ` <span class="sub">${esc(via.note)}</span>` : ""}${via && (c.sources ?? []).length > 1 ? cite(via.source) : ""}${c2 && c2.text ? `<div class="cmp cmp-${c2.mark}">${c2.mark === "diff" ? "Differs: " : ""}${c2.text}</div>` : ""}${again ? `<div class="cmp">Students listed above, under the first teacher the chart gives.</div>` : ""}`;
    const sub = again ? "" : ks.map((k) => node(k.student, k, new Set([...up, key]))).join("");
    return `<li class="${via ? `link-${esc(via.kind)}` : ""}${c2 ? ` m-${c2.mark}` : ""}">${head}${sub ? `<ul>${sub}</ul>` : ""}</li>`;
  };
  const trees = roots.map((r) => {
    const top = claims.find((k) => kKey(k.teacher) === r).teacher;
    return `<ul class="tree book-tree">${node(top, null, new Set())}</ul>`;
  }).join("");
  const reads = (c.read ?? []).map((r) => `<li><span class="chip">${esc(r.kind)}</span> <a href="${esc(r.url)}" rel="nofollow">${esc(r.title)}</a></li>`).join("");
  const body = `
<p class="crumb"><a href="/unverified/">Unverified</a></p>
<h1 class="title">${esc(c.title)}${c.hanzi ? ` <span class="hanzi">${esc(c.hanzi)}</span>` : ""}</h1>
<p class="byline">${esc(c.author)} · <span class="year">${esc(c.year)}</span>${cite(c.yearSource)}</p>
<p class="chips"><span class="chip unv">Unverified</span> <span class="chip">${claims.length} links</span></p>
<p class="lead">${esc(c.summary)}</p>
<h2>History of the chart</h2>
<ul class="claim-notes">${(c.history ?? []).map((h) => `<li>${esc(h.text)}${cite(h.source)}</li>`).join("")}</ul>
<h2>See the original</h2>
<ul class="reads">${reads}</ul>
<p class="sub">The chart is linked, never copied. The tree below is the wiki's own, drawn from the links the chart gives.</p>
<p class="sub">This chart is not part of the wiki's data: it stays out of the downloadable data file, the name search and the lineages. Links that another source confirms have moved into the lineages${citedCharts.has(c.id) ? ", where each cites this chart beside its own sources," : ""} and are no longer listed here. A link marked Confirmed has just been matched and moves next.</p>
<h2>Who taught whom, as the chart tells it</h2>
<p class="cmp-sum">Against all lineages in the wiki: ${tally.same ? `<strong>${tally.same}</strong> links confirmed (drawn the same from other sources), ` : ""}<strong class="red">${tally.diff}</strong> differ, <strong>${tally.new}</strong> not drawn there, <strong>${tally.out}</strong> with a name the wiki has no page for. A link from this chart enters a lineage only when another source says the same.</p>
${trees}
<h2>Sources</h2>
<ol class="sources">${(c.sources ?? []).map((s) => `<li id="src-${esc(s.id)}">${sourceCite(s)}</li>`).join("")}</ol>`;
  page(`unverified/${c.id}`, { cite: true, title: `${c.title} (unverified chart)`, body, editFile: file, description: `${c.title} ${c.hanzi ?? ""}: ${c.summary}`, ogType: "article" });
}

// ---- Articles (Markdown) -------------------------------------------------------------------

function articlePage(path, mdFile, editFile, after = "", fill = {}) {
  const md = Object.entries(fill).reduce((m, [k, v]) => m.replace(`<!-- ${k} -->`, () => v), readFileSync(join(ROOT, mdFile), "utf8"));
  const title = md.match(/^#\s+(.+)$/m)?.[1] ?? path;
  const first = md.replace(/^#.*$/m, "").split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !x.startsWith("#"));
  const description = first?.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ");
  const html = marked.parse(md).replace(/<h1>/, '<h1 class="title">');
  page(path, { title, body: `<article class="prose">${html}${after}</article>`, editFile, description, ogType: "article" });
}

// ---- Build ---------------------------------------------------------------------------------

d.lineages.forEach(lineagePage);
for (const L of d.lineages) for (const x of L.doc.lines ?? []) linePage(L, x);
d.people.forEach(personPage);
d.curricula.forEach(curriculumPage);
books.forEach(bookPage);
charts.forEach(chartPage);
const chartList = `<ul class="reads">${charts.map(({ doc: c }) => `<li><a href="/unverified/${c.id}/">${esc(c.title)}</a>${c.hanzi ? ` <span class="hanzi">${esc(c.hanzi)}</span>` : ""} <span class="sub">${esc(c.author)}, ${esc(c.year)} · ${(c.claims ?? []).length} links</span></li>`).join("")}</ul>`;
page("unverified", { title: "Unverified", description: "Charts of who taught whom, with the links no second source has confirmed yet, their history and a comparison with the wiki's lineages.", body: `<h1 class="title">Unverified</h1><p class="lead">Charts of who taught whom that no second source has checked yet. Each keeps its history and the links no other source has confirmed yet, every one set against the wiki's lineages. A link enters a lineage only when another source says the same, and then leaves this list.</p><p class="sub">Unverified charts are shown here only: they are not in the downloadable data file, the name search or the lineages.</p>${chartList}` });
page("books", { title: "Classic texts", description: "Old books and inscriptions behind the internal martial arts: what each says about who taught whom and what was taught, checked against the text.", body: `<h1 class="title">Classic texts</h1><p class="lead">Old books and inscriptions behind the arts: what each one says about who taught whom and what was taught, checked against the text and linked, never copied.</p>${bookList}<h2>Books about the arts</h2><p class="sub">Modern studies and translations that historians and teachers cite as standard references. Each was checked at the linked page.</p>${bibList}<h2>More to read, free</h2><p class="sub">Old texts the wiki has no page for yet, free to read online: originals and translations, linked, never copied.</p><ul class="reads free-reads">${freeReads}</ul><p class="sub">Next: Huang Baijia's Internal School boxing method, each added once checked against the original.</p>` });

const families = new Map();
for (const { doc } of d.curricula) families.set(doc.family ?? "Other", [...(families.get(doc.family ?? "Other") ?? []), doc]);
const famOrder = ["Internal arts", ...[...families.keys()].filter((f) => f !== "Internal arts").sort()];
/** The style a curriculum is listed under: the topmost art its line sits in, else its lineage. A
 * curriculum placed only under a person of a lineage that joins several arts, or placed nowhere,
 * stands alone. Returns null to stand alone, else {key, name, url, own} (own: it outlines the style itself). */
const styleOf = (c) => {
  const byId = new Map(lineages.map((l) => [l.id, l]));
  const t = c.taughtIn ?? [];
  const e = t.find((x) => x.line) ?? t.find((x) => !x.person) ?? (byId.has(c.id) ? { lineage: c.id } : t[0]);
  const l = e && byId.get(e.lineage);
  if (!l) return null;
  const lines = new Map((l.lines ?? []).map((x) => [x.id, x]));
  const hasArts = (l.lines ?? []).some((x) => x.kind === "art");
  if (e.line) {
    let art = null;
    for (let x = lines.get(e.line); x; x = lines.get(x.within)) if (x.kind === "art") art = x;
    if (art) return { key: `${l.id}/${art.id}`, name: art.name, url: lineUrl(l, art), own: art.id === e.line };
  } else if (e.person && hasArts) return null;
  return { key: l.id, name: l.title, url: `/lineages/${l.id}/`, own: !e.line && !e.person };
};
const currLi = (c) => `<li><a href="/curricula/${c.id}/">${esc(c.name)}</a>${c.hanzi ? ` <span class="hanzi">${esc(c.hanzi)}</span>` : ""}</li>`;
const curriculaList = famOrder
  .filter((f) => families.has(f))
  .map((f) => {
    const groups = new Map();
    for (const c of families.get(f)) {
      const s = styleOf(c);
      const k = s?.key ?? `curriculum:${c.id}`;
      if (!groups.has(k)) groups.set(k, { style: s, items: [] });
      groups.get(k).items.push({ c, own: !!s?.own });
    }
    const entries = [...groups.values()].map((g) => {
      if (g.items.length === 1) return { label: g.items[0].c.name, html: currLi(g.items[0].c) };
      const items = g.items.sort((a, b) => b.own - a.own || a.c.name.localeCompare(b.c.name));
      return { label: g.style.name, html: `<li class="style"><a href="${g.style.url}">${esc(g.style.name)}</a><ul>${items.map((x) => currLi(x.c)).join("")}</ul></li>` };
    });
    return `<h2>${esc(f)}</h2><ul class="cols">${entries.sort((a, b) => a.label.localeCompare(b.label)).map((x) => x.html).join("")}</ul>`;
  })
  .join("");
const lineageList = `<ul class="cols">${[...lineages].sort((a, b) => a.title.localeCompare(b.title)).map((l) => `<li><a href="/lineages/${l.id}/">${esc(l.title)}</a> <span class="sub">${(l.people ?? []).length} teachers</span></li>`).join("")}</ul>`;

page("lineages", { title: "Lineages", description: `Who taught whom in ${lineages.length} martial arts, art by art. Every teacher and student link names its source.`, body: `<h1 class="title">Lineages</h1><p class="lead">Who taught whom, art by art. Every link names its source.</p>${lineageList}<h2>Unverified</h2><p class="sub">Charts no second source has checked yet: their unconfirmed links, set against these lineages.</p>${chartList}` });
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

// "Where the data came from": every cited site, from the source records, so it never falls behind.
const SRC = groupSources(d);
const srcEntry = (e) => {
  const name = e.url ? `<a href="${esc(e.url)}">${esc(e.name)}</a>` : esc(e.name);
  if (e.by !== undefined) return `<li>${name}${e.by ? `, ${esc(e.by)}` : ""}${e.published ? ` <span class="sub">(${esc(e.published)})</span>` : ""}${e.chart ? ` <span class="sub">CC BY-SA 4.0; the lineage drawn from it keeps that licence and their credit</span>` : ""}</li>`;
  return `<li>${name} <span class="sub">${plural(e.pages.size, "page", "pages")}</span></li>`;
};
const sourcesHtml = `<p class="sub">${plural(SRC.total, "source", "sources")} in all, from the data as it stands. The count is the number of pages, threads or books cited from each.</p>${SRC.kinds
  .map((k) => {
    const n = new Set(k.entries.flatMap((e) => [...e.pages])).size;
    return `<details class="kinds-box src-box"><summary><span><h3>${esc(k.label)}</h3> <span class="sub">${plural(n, "source", "sources")}${k.entries.length > 1 && k.kind !== "charts" ? `, ${plural(k.entries.length, "site", "sites")}` : ""}</span></span></summary><ul class="${k.kind === "charts" || k.entries.length < 4 ? "sources" : "cols sources"}">${k.entries.map(srcEntry).join("")}</ul></details>`;
  })
  .join("")}`;
articlePage("about", "articles/about.md", "articles/about.md", "", { sources: sourcesHtml });
// Everyone whose work is merged, from the repository's history (authors and Co-authored-by lines), by
// the name and GitHub account they chose. Never an email address.
const contributorsHtml = H.contributors.length
  ? `<h2 id="contributors">Contributors</h2><p>Everyone whose changes are in the wiki, in the order they first contributed, by their GitHub name. Taken from the repository's history, so a merged change adds its author here by itself.</p><ul class="contributors">${H.contributors.map((c) => `<li>${c.login ? `<a href="https://github.com/${esc(c.login)}">${esc(c.login)}</a>` : esc(c.name)} <span class="sub">since ${esc(longDate(c.first))}</span></li>`).join("")}</ul>`
  : "";
articlePage("contribute", "CONTRIBUTING.md", "CONTRIBUTING.md", contributorsHtml);
articlePage("license", "LICENSE.md", "LICENSE.md");

// ---- Suggest a change: a guided form, no account needed ---------------------------------------
// /suggest/ asks what kind of change; /suggest/<kind>/ asks a few plain questions. The page the
// form is about comes in the address (?page=…&name=…&part=…); the script fills it in. Sent forms go
// to the Worker (worker/index.js), which opens a GitHub issue for a person to check.
// The Turnstile site key is public; set TURNSTILE_SITE_KEY in the Cloudflare build settings. Without
// it, Cloudflare's test key (always passes) stands in, which the live Worker refuses.
const SITEKEY = /^[0-9A-Za-z_-]{10,60}$/.test(process.env.TURNSTILE_SITE_KEY ?? "") ? process.env.TURNSTILE_SITE_KEY : "1x00000000000000000000AA";
const fillSpans = (s) => esc(s).replace(/\{name\}/g, '<span data-fill="name">this person</span>').replace(/\{person\}/g, '<span data-fill="person">They</span>');
const optional = ' <span class="opt">(optional)</span>';
function fieldHtml(x, kind) {
  const id = `f-${x.id}`;
  const on = x.on ? ` data-on="${x.on}"` : "";
  const req = x.need ? " required" : "";
  const hint = x.hint ? `<span class="hint" id="${id}-hint">${fillSpans(x.hint)}</span>` : "";
  const desc = x.hint ? ` aria-describedby="${id}-hint"` : "";
  if (x.type === "radio")
    return `<fieldset class="field radios"${on} data-err="${esc(x.err ?? x.label)}"><legend>${fillSpans(x.label)}</legend>${x.options.map((o, i) => `<label><input type="radio" name="${x.id}" value="${esc(o)}"${req}${i === 0 && !x.need ? " checked" : ""}><span>${fillSpans(o)}</span></label>`).join("")}</fieldset>`;
  if (x.type === "check")
    return `<div class="field"${on}${kind === "me" ? ' data-when="want=add or correct my life story"' : ""}><label class="check"><input type="checkbox" name="${x.id}" id="${id}"> <span>${fillSpans(x.label)}</span></label></div>`;
  const input = x.type === "area"
    ? `<textarea id="${id}" name="${x.id}" maxlength="${MAX.area}" rows="${x.tall ? 7 : x.short ? 3 : 4}"${req}${desc}></textarea>`
    : `<input type="${x.type === "email" ? "email" : "text"}" id="${id}" name="${x.id}" maxlength="${MAX[x.type] ?? MAX.text}"${x.type === "email" ? ' autocomplete="email"' : x.id === "by" ? ' autocomplete="name"' : ""}${req}${desc}>`;
  return `<div class="field${x.id === "by" || x.id === "email" ? " half" : ""}"${on}${x.id === "about" ? " data-about" : ""}><label for="${id}">${fillSpans(x.label)}${x.need ? "" : optional}</label>${hint}${input}</div>`;
}
const backLink = `<p class="back" data-back hidden><a href="/">← Back to <span data-fill="name">the page</span></a></p>`;
const aboutLine = `<p class="about-page" data-about-line hidden>About the page <a href="/" data-fill-link><span data-fill="name"></span></a><span data-fill="part" class="part"></span></p>`;
const suggestHead = (h) => `<div class="suggest">${backLink}<h1 class="title">${h}</h1>${aboutLine}`;
page("suggest", {
  title: "Suggest a change",
  noindex: true,
  body: `${suggestHead("Suggest a change")}
<p class="lead">No account needed. Pick what you want to do; a few plain questions follow. A person checks every suggestion before the page changes.</p>
<ul class="choices">${KINDS.map((k) => `<li data-on="${k.on}"><a href="/suggest/${k.id}/" data-keep-query><b>${esc(k.label)}</b><span>${fillSpans(k.hint)}</span></a></li>`).join("")}</ul>
<p class="sub">Comfortable with GitHub? You can also change the data yourself: see <a href="/contribute/">Contribute</a>.</p></div>`,
});
for (const k of KINDS) {
  const fields = [ABOUT, ...FIELDS[k.id], ...(k.id === "me" ? WHO_ME : WHO)];
  const lead = k.id === "me"
    ? `<p class="lead">Living teachers get only their name and teacher links on the wiki, unless they ask for more themselves. Tell us what you would like.</p>`
    : "";
  page(`suggest/${k.id}`, {
    title: k.label,
    noindex: true,
    body: `${suggestHead(esc(k.label))}${lead}
<form class="form" method="post" action="/api/suggest" data-sitekey="${SITEKEY}" novalidate>
<div class="form-errors" role="alert" tabindex="-1" hidden></div>
<input type="hidden" name="kind" value="${k.id}"><input type="hidden" name="page"><input type="hidden" name="name"><input type="hidden" name="part">
<div class="hp" aria-hidden="true"><label>Leave this empty <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
${fields.map((x) => fieldHtml(x, k.id)).join("\n")}
<div class="send-row"><button type="submit" class="send">${k.id === "me" ? "Send" : "Send suggestion"}</button><div class="ts" aria-label="Check that you are a person"></div></div>
<noscript><p class="note">This form needs JavaScript for the check that you are a person.</p></noscript>
<p class="privacy">What you write (never your email) becomes a public note on the wiki's <a href="${REPO}/issues?q=label%3Asuggestion">GitHub page</a>, where others can see it. By sending, you agree that what you send may be used in the wiki under its open licences (data CC0, article text CC BY-SA 4.0), so anyone may reuse it, commercially or not, Gong included. You keep your copyright.</p>
</form></div>`,
  });
}
page("suggest/thanks", {
  title: "Thank you",
  noindex: true,
  body: `<div class="suggest done"><p class="seal" aria-hidden="true">謝</p><h1 class="title">Thank you</h1>
<p>Your suggestion has arrived<span data-about-line hidden> for <a href="/" data-fill-link><span data-fill="name"></span></a></span>. A person will check it against your source; when it is right, the page changes and your name joins the <a href="/contribute/#contributors">contributors</a>.</p>
<p data-issue hidden>You can follow it here: <a href="${REPO}/issues">suggestion <span data-fill="n"></span></a>. If you gave an email, we may write with a question.</p>
${backLink.replace(" hidden", "")}</div>`,
});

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

// The hidden joke page (see scripts/easter-egg.mjs): quoted jokes with links, not wiki data, not
// under the wiki's licences, not indexed, not in the sitemap or the search file.
page(EGG_PATH, {
  title: "Chuck Norris",
  noindex: true,
  body: `<article class="prose"><h1 class="title">Chuck Norris</h1>
<p>Chuck Norris facts are an internet joke that has run since the early 2000s: absurd, exaggerated claims about the toughness of the martial artist and actor Chuck Norris.<sup class="refs"><a class="ref" href="#src-1" title="Chuck Norris Facts" aria-label="source 1: Chuck Norris Facts">1</a></sup> Some of the best known:</p>
<ul>${FACTS.map(([, text], i) => `<li>${esc(text)}<sup class="refs"><a class="ref" href="#src-${i + 2}" title="Chuck Norris Facts" aria-label="source ${i + 2}: Chuck Norris Facts">${i + 2}</a></sup></li>`).join("")}</ul>
<h2>Sources</h2>
<ol class="sources"><li id="src-1"><a href="${EGG_SITE}/" rel="noopener">Chuck Norris Facts</a>, chucknorrisfacts.net, home page.</li>${FACTS.map(([id], i) => `<li id="src-${i + 2}"><a href="${EGG_SITE}/fact/${id}" rel="noopener">Chuck Norris Facts</a>, chucknorrisfacts.net, fact page.</li>`).join("")}</ol>
<p class="sub">The quoted lines belong to chucknorrisfacts.net and their authors and are not covered by the wiki's CC0 or CC BY-SA licences.</p></article>`,
});
pageCount--; // not one of the wiki's pages in stats.json
page("", { title: "Not found", noindex: true, file: "404.html", body: '<h1 class="title">Not found</h1><p>No page lives at this address. Try the search above, or go <a href="/">back to the start</a>.</p>' });

// ---- Recently added and the Atom feed ------------------------------------------------------

const KIND_PAGE = {
  people: { one: "teacher", many: "teachers", url: personUrl, name: (id) => people.get(id)?.name },
  lineages: { one: "lineage", many: "lineages", url: (id) => `/lineages/${id}/`, name: (id) => lineages.find((l) => l.id === id)?.title },
  curricula: { one: "curriculum", many: "curricula", url: (id) => `/curricula/${id}/`, name: (id) => d.curricula.find((c) => c.doc.id === id)?.doc.name },
  books: { one: "classic text", many: "classic texts", url: (id) => `/books/${id}/`, name: (id) => books.find((b) => b.doc.id === id)?.doc.title },
  bios: { one: "life story", many: "life stories", url: personUrl, name: (id) => people.get(id)?.name },
};
const SHOW = 24;
// Only what still exists today is linked; a teacher merged away since is left out.
function entryParts(e, abs = "") {
  const part = (verb, kind, ids) => {
    const k = KIND_PAGE[kind];
    const live = ids.filter((id) => k.name(id));
    if (!live.length) return null;
    const shown = live.slice(0, SHOW).map((id) => `<a href="${abs}${k.url(id)}">${esc(k.name(id))}</a>`).join(", ");
    return { verb, label: live.length === 1 ? k.one : `${live.length} ${k.many}`, html: `${shown}${live.length > SHOW ? ` and ${live.length - SHOW} more` : ""}` };
  };
  return [
    ...["lineages", "books", "curricula", "people", "bios"].map((k) => part("Added", k, e.added[k])),
    ...["lineages", "books", "curricula"].map((k) => part("Changed", k, e.changed[k])),
  ].filter(Boolean);
}
const recent = H.entries.filter((e) => entryParts(e).length || e.people);
const RECENT_N = 60;
const recentHtml = recent
  .slice(0, RECENT_N)
  .map((e) => {
    const parts = entryParts(e);
    return `<li class="change" id="c-${esc(e.hash.slice(0, 7))}"><p class="when"><time datetime="${esc(e.date)}">${esc(longDate(e.date))}</time> · <a href="${REPO}/commit/${esc(e.hash)}">${esc(e.title)}</a></p>${parts.length ? `<ul>${parts.map((x) => `<li><span class="chip">${x.verb} ${esc(x.label)}</span> ${x.html}</li>`).join("")}</ul>` : `<p class="sub">Corrections to teachers' records.</p>`}</li>`;
  })
  .join("");
page("recent", {
  title: "Recently added",
  description: "What was added to the Neijia Wiki lately: new teachers, lineages, classic texts and curricula, and the pages each change touched.",
  body: `<h1 class="title">Recently added</h1><p class="lead">Every change merged into the wiki, newest first: what it added and which pages it touched. Follow along with the <a href="/recent.xml">feed</a> in any feed reader.</p>${recent.length ? `<ol class="changes">${recentHtml}</ol>${recent.length > RECENT_N ? `<p class="sub">Older changes: <a href="${REPO}/commits/main/data">the full history</a>.</p>` : ""}` : `<p class="sub">The list of changes is not available in this build. See <a href="${REPO}/commits/main/data">the full history</a>.</p>`}`,
});
const xmlEsc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
writeFileSync(join(OUT, "recent.xml"), `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>Neijia Wiki: recently added</title>
<subtitle>New teachers, lineages, classic texts and curricula of the internal martial arts, each with its sources.</subtitle>
<link rel="alternate" type="text/html" href="${SITE}/recent/"/>
<link rel="self" type="application/atom+xml" href="${SITE}/recent.xml"/>
<id>${SITE}/recent/</id>
<updated>${new Date(recent[0]?.date ?? BUILT).toISOString()}</updated>
<rights>Data CC0 1.0, articles CC BY-SA 4.0</rights>
<icon>${SITE}/assets/favicon.svg</icon>
${recent.slice(0, 30).map((e) => {
  const parts = entryParts(e, SITE);
  const html = parts.length ? `<ul>${parts.map((x) => `<li>${x.verb} ${esc(x.label)}: ${x.html}</li>`).join("")}</ul>` : "<p>Corrections to teachers' records.</p>";
  return `<entry>
<title>${xmlEsc(e.title)}</title>
<id>${REPO}/commit/${e.hash}</id>
<link rel="alternate" type="text/html" href="${SITE}/recent/#c-${e.hash.slice(0, 7)}"/>
<updated>${new Date(e.date).toISOString()}</updated>
<author><name>Neijia Wiki contributors</name></author>
<content type="html">${xmlEsc(html)}</content>
</entry>`;
}).join("\n")}
</feed>
`);

// ---- Lineage charts to download (SVG) -------------------------------------------------------
// One picture per lineage, drawn as an outline: each generation one step to the right, each person
// once under their first teacher (as on the page), "see above" under any other. Printable, light
// paper colours, the address and licence on it, so a shared copy still says where it came from.
function chartSvg(l, line) {
  const tree = treeOf(l, line?.startsAt);
  const memberOf = new Map((l.people ?? []).map((m) => [m.id, m]));
  const rows = [];
  const walk = (id, depth, via, again, parentRow) => {
    const m = memberOf.get(id) ?? {};
    const row = { id, depth, kind: via?.kind ?? "root", again, parentRow, name: people.get(id)?.name ?? id, years: datesOf(id, m) };
    rows.push(row);
    if (!again) for (const c of tree.kids.get(id) ?? []) walk(c.k.student, depth + 1, c.k, c.ghost, row);
  };
  tree.roots.forEach((r) => walk(r, 0, null, false, null));
  const X = 22, Y = 22, TOP = 84, LEFT = 24;
  const maxDepth = Math.max(0, ...rows.map((r) => r.depth));
  const width = Math.max(720, LEFT * 2 + maxDepth * X + 340);
  const height = TOP + rows.length * Y + 70;
  rows.forEach((r, i) => (r.y = TOP + i * Y));
  const RED = "#b8162c", INK = "#161412", SUB = "#6a635b", LINE = "#a89f93";
  const lines = rows.filter((r) => r.parentRow).map((r) => {
    const px = LEFT + r.parentRow.depth * X + 4, x = LEFT + r.depth * X;
    const dash = r.kind === "legendary" || r.kind === "uncertain" ? ` stroke-dasharray="3 3" stroke="${RED}"` : "";
    return `<path d="M${px} ${r.parentRow.y + 5}V${r.y - 4}H${x - 3}"${dash}/>`;
  }).join("");
  const texts = rows.map((r) => {
    const x = LEFT + r.depth * X;
    const tag = r.kind === "legendary" ? " (legend)" : r.kind === "uncertain" ? " (disputed)" : "";
    return r.again
      ? `<text x="${x}" y="${r.y}" fill="${SUB}" font-style="italic">${esc(r.name)} ↑ see above</text>`
      : `<text x="${x}" y="${r.y}"><tspan fill="${INK}">${esc(r.name)}</tspan>${r.years ? `<tspan fill="${SUB}" font-size="11"> ${esc(r.years)}</tspan>` : ""}${tag ? `<tspan fill="${RED}" font-size="11">${tag}</tspan>` : ""}</text>`;
  }).join("\n");
  const lic = LICENCE[licenceOf(l)];
  const here = line ? lineUrl(l, line) : `/lineages/${l.id}/`;
  const credit = licenceOf(l) !== "CC0-1.0" ? ` Credit: ${(l.sources ?? []).filter((s) => s.creators).slice(0, 1).map((s) => s.creators.join(", ")).join("")}.` : "";
  return `<?xml version="1.0" encoding="utf-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="'Noto Sans', 'Helvetica Neue', Arial, 'PingFang SC', 'Noto Sans CJK SC', sans-serif" font-size="13" dominant-baseline="middle">
<title>${esc(line ? `${line.name}, ${an(kindOf(line))} in ${l.title}` : `${l.title} lineage`)}: who taught whom</title>
<rect width="100%" height="100%" fill="#f5f1ea"/>
<text x="${LEFT}" y="34" font-size="22" fill="${INK}">${esc(line ? `${line.name}, ${an(kindOf(line))} in ${l.title}` : `${l.title} lineage`)}</text>
<text x="${LEFT}" y="58" font-size="12" fill="${SUB}">Who taught whom, as the wiki's sources draw it. Each link's source: ${SITE}${here}</text>
<g fill="none" stroke="${LINE}" stroke-width="1">${lines}</g>
${texts}
<text x="${LEFT}" y="${height - 36}" font-size="11" fill="${SUB}">Dashed red: legend or disputed. A name drawn twice appears once in full; "see above" marks a second teacher.</text>
<text x="${LEFT}" y="${height - 18}" font-size="11" fill="${SUB}">Neijia Wiki, ${SITE}${here}${H.head ? `, data version ${SHORT}` : ""}. ${lic.name}.${esc(credit)}</text>
</svg>
`;
}
for (const l of lineages) {
  writeFileSync(join(OUT, "lineages", l.id, "chart.svg"), chartSvg(l));
  for (const x of l.lines ?? []) writeFileSync(join(OUT, "lineages", l.id, x.id, "chart.svg"), chartSvg(l, x));
}

// ---- Redirects: a teacher's old address when their record was merged into another -----------
// Found by the old record's name, which the merged record keeps among its other names.
const redirects = [];
for (const [id, name] of H.gone) {
  if (people.has(id)) continue;
  const to = d.people.filter((p) => [p.name, ...(p.alsoKnownAs ?? [])].some((n) => n.toLowerCase() === String(name).toLowerCase()));
  if (to.length === 1) redirects.push(`${personUrl(id)} ${personUrl(to[0].id)} 301`);
}
writeFileSync(join(OUT, "_redirects"), redirects.join("\n") + "\n");

const search = [
  ...d.people.map((p) => ({ n: p.name, a: (p.alsoKnownAs ?? []).join(" "), u: personUrl(p.id), k: "teacher" })),
  ...lineages.map((l) => ({ n: l.title, a: "", u: `/lineages/${l.id}/`, k: "lineage" })),
  ...books.map(({ doc: b }) => ({ n: b.title, a: [b.hanzi, b.author.name, b.year].filter(Boolean).join(" "), u: `/books/${b.id}/`, k: "text" })),
  ...d.curricula.map(({ doc: c }) => ({ n: c.name, a: [c.hanzi, ...(c.alsoKnownAs ?? [])].filter(Boolean).join(" "), u: `/curricula/${c.id}/`, k: "curriculum" })),
  ...textRows(),
];
// Texts the wiki names without a page of their own: the free reading list and the books about the arts
// on /books/, and the books and manuals that lineages and curricula cite, each found where it is listed.
function textRows() {
  const rows = [];
  const seen = new Set();
  const add = (n, a, u, k) => {
    const key = `${n}|${u.replace(/#.*/, "")}`;
    if (!seen.has(key)) rows.push({ n, a, u, k }), seen.add(key);
  };
  const who = (s) => [s.creators ?? s.by].flat().filter(Boolean).join(" ");
  for (const r of d.reading) add(r.title, [r.hanzi, r.author.name, r.author.hanzi].filter(Boolean).join(" "), `/books/#${r.anchor}`, "text, free to read");
  for (const g of d.bibliography) for (const b of g.items ?? []) add(b.title, [b.hanzi, b.authors].filter(Boolean).join(" "), `/books/#${b.anchor}`, "book about the arts");
  for (const l of lineages) for (const s of l.sources ?? []) if (isText(s)) add(s.title, [who(s), s.published].filter(Boolean).join(" "), `/lineages/${l.id}/#src-${s.id}`, `text, cited in ${l.title}`);
  for (const { doc: c } of d.curricula) (c.sources ?? []).forEach((s, i) => { if (isText(s)) add(s.title, [who(s), s.year].filter(Boolean).join(" "), `/curricula/${c.id}/#src-${i + 1}`, `text, cited in ${c.name}`); });
  return rows;
}
const urls = ["/", "/books/", ...books.map((b) => `/books/${b.doc.id}/`), "/unverified/", ...charts.map((c) => `/unverified/${c.doc.id}/`), "/lineages/", "/curricula/", "/people/", "/about/", "/contribute/", "/license/", "/recent/",
  ...lineages.flatMap((l) => [`/lineages/${l.id}/`, ...(l.lines ?? []).map((x) => lineUrl(l, x))]), ...d.people.map((p) => personUrl(p.id)),
  ...d.curricula.map((c) => `/curricula/${c.doc.id}/`)];
writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${SITE}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync(join(OUT, "search.json"), JSON.stringify(search));
writeFileSync(join(OUT, "stats.json"), JSON.stringify({ pages: pageCount, people: d.people.length, links, lineages: lineages.length, curricula: d.curricula.length }, null, 2));
const bundle = writeBundle(d, OUT, SITE);
// Unverified charts stay out of the data file (and so out of Gong and every reuser): only the site shows them.
for (const f of [...BUNDLE_FORMATS.map(bundlePath), "search.json"]) {
  const out = readFileSync(join(OUT, f), "utf8");
  for (const { doc: c } of charts) if (out.includes(JSON.stringify(c.summary)) || (c.history ?? []).some((h) => out.includes(JSON.stringify(h.text)))) {
    console.error(`${f}: holds the unverified chart "${c.title}"; it must stay out of the data file.`);
    process.exit(1);
  }
}
// The joke page stays out of everything a reader or reuser gets as data: the data files, the search
// file, the stats, the sitemap and the /recent/ list and feed (which read only data/ history).
for (const f of [...BUNDLE_FORMATS.map(bundlePath), "search.json", "stats.json", "sitemap.xml", "recent.xml", "recent/index.html"]) {
  if (!existsSync(join(OUT, f))) continue;
  const out = readFileSync(join(OUT, f), "utf8");
  if (out.includes(`/${EGG_PATH}/`) || FACTS.some(([, text]) => out.includes(text))) {
    console.error(`${f}: mentions the hidden joke page; it must stay out of the data, search, stats, sitemap and recent list.`);
    process.exit(1);
  }
}
console.log(`Chinese font cut to ${hanFont.chars} characters (${Math.round(hanFont.bytes / 1024)} KB).`);
console.log(`Built ${pageCount} pages into dist/, and ${BUNDLE_PATH} (data version ${bundle.version}).`);
if (!existsSync(join(OUT, "index.html"))) process.exit(1);
