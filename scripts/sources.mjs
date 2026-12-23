// Every source the data cites, grouped by kind and site, for "Where the data came from" on /about/.
// Built from the source records themselves, so the list never falls behind the data. A site missing
// from SITES still shows, under "Schools, associations and teachers' sites", by its address.

const KINDS = [
  ["charts", "Lineage charts and printed sources"],
  ["classics", "Classic texts and their translations"],
  ["reference", "Encyclopedias and open data"],
  ["studies", "Studies and journals"],
  ["writing", "Blogs, magazines and news"],
  ["forums", "Forums"],
  ["video", "Talks, podcasts and video"],
  ["schools", "Schools, associations and teachers' sites"],
];

// host (without www.) -> [kind, name]. `each`: list every page by its title (single articles, not sites).
const SITES = {
  "en.wikipedia.org": ["reference", "Wikipedia (English)"],
  "zh.wikipedia.org": ["reference", "Wikipedia (Chinese)"],
  "wikidata.org": ["reference", "Wikidata"],
  "en.everybodywiki.com": ["reference", "EverybodyWiki"],
  "wingchunpedia.org": ["reference", "Wingchunpedia"],
  "ihchina.cn": ["reference", "China Intangible Cultural Heritage Network (the national registry)"],
  "zh.wikisource.org": ["classics", "Wikisource (Chinese): original texts"],
  "brennantranslation.wordpress.com": ["classics", "Brennan Translation (Paul Brennan)"],
  "doi.org": ["studies", null, "each"],
  "orca.cardiff.ac.uk": ["studies", null, "each"],
  "jomar.dshs-koeln.de": ["studies", null, "each"],
  "tyxk.scnu.edu.cn": ["studies", null, "each"],
  "stxb.magtech.com.cn": ["studies", null, "each"],
  "cityu.edu.hk": ["studies", "City University of Hong Kong exhibition"],
  "cookdingskitchen.blogspot.com": ["writing", "Cook Ding's Kitchen (Rick Matz)"],
  "chinafrominside.com": ["writing", "China From Inside (Jarek Szymanski)"],
  "taoist-lifestyle.com": ["writing", "Taoist Lifestyle"],
  "chinesemartialstudies.com": ["writing", "Kung Fu Tea"],
  "way-of-needle.blogspot.com": ["writing", "Way of the Needle (Nitzan Oren, in Hebrew)"],
  "internalarts.weebly.com": ["writing", "internalarts.weebly.com (Nitzan Oren's older site, in Hebrew)"],
  "fitmultimedia.com.au": ["writing", "Blitz magazine"],
  "min.news": ["writing", "min.news"],
  "kungfutoday.com": ["writing", "Kung Fu Today"],
  "kungfumagazine.com": ["writing", "Kung Fu Magazine"],
  "plumpub.com": ["writing", "Plum Publications"],
  "qialance.com": ["writing", "Qialance"],
  "m.thepaper.cn": ["writing", "The Paper (澎湃新闻)"],
  "chinanews.com.cn": ["writing", "China News (中新网)"],
  "buddhistdoor.net": ["writing", "Buddhistdoor"],
  "english.henan.gov.cn": ["writing", "Henan provincial government (English)"],
  "tambulimedia.com": ["writing", "Tambuli Media"],
  "ryukyu-bugei.com": ["writing", "Ryukyu Bugei (Andreas Quast)"],
  "boulderinternalmartialarts.blogspot.com": ["writing", "Boulder Internal Arts blog"],
  "neilthekungfuguy.wordpress.com": ["writing", "Neil Ripski's blog"],
  "classicaltaichi.blogspot.com": ["writing", "Classical Tai Chi blog"],
  "randy-brown-ln28.squarespace.com": ["writing", "Randy Brown's research notes"],
  "melakawushu.blogspot.com": ["writing", "melakawushu blog"],
  "eagleclawlibrary.blogspot.com": ["writing", "Eagle Claw Library blog"],
  "ymaa.com": ["writing", "YMAA articles"],
  "ftp.ymaa.com": ["writing", "YMAA articles"],
  "sohu.com": ["writing", "Sohu (搜狐)"],
  "toutiao.com": ["writing", "Toutiao (今日头条)"],
  "blog.sina.com.cn": ["writing", "Sina blogs (新浪博客)"],
  "k.sina.cn": ["writing", "Sina (新浪)"],
  "news.hebccw.cn": ["writing", "Hebei Great Wall Net (长城网)"],
  "shaoerwushu.org": ["writing", "shaoerwushu.org (reposts of Hebei News)"],
  "163.com": ["writing", "NetEase (网易)"],
  "sports.cctv.com": ["writing", "CCTV Sports"],
  "epaper.gmw.cn": ["writing", "Guangming Daily (光明日报)"],
  "thepaper.cn": ["writing", "The Paper (澎湃新闻)"],
  "visitbeijing.com.cn": ["writing", "visitbeijing.com.cn"],
  "sport.gov.cn": ["writing", "General Administration of Sport of China"],
  "meipian.cn": ["writing", "Meipian (美篇)"],
  "taijiren.blogspot.com": ["writing", "Taijiren blog"],
  "max.book118.com": ["writing", "book118.com (book previews)"],
  "fy.szu.edu.cn": ["reference", "Chinese sports intangible heritage database (Shenzhen University)"],
  "rumsoakedfist.org": ["forums", "Rum Soaked Fist (internal martial arts forum)"],
  "martialtalk.com": ["forums", "MartialTalk"],
  "forum.kungfumagazine.com": ["forums", "Kung Fu Magazine forum"],
  "taiji-forum.com": ["forums", "Taiji Forum"],
  "keepingitrealwithkellie.substack.com": ["video", "Keeping It Real with Kellie (podcast)"],
};
// Sites under one address that are not one site: listed page by page.
const EACH_HOST = new Set(["sites.google.com", "web.archive.org"]);

const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return null; } };
const plain = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const names = (x) => (Array.isArray(x) ? x.join(", ") : plain(x));

/** All cited sources: [{url?, title, by?, published?, id?, where}] from people, lineages, bios, curricula
 * and books (their sources and their reading links), plus the free reading list. */
export function collectSources(d) {
  const out = [];
  const add = (s, where) => out.push({ url: s.url ?? s.foundAt, title: plain(s.title), by: names(s.creators ?? s.by), published: plain(s.published), id: s.id, file: s.file, where });
  d.peopleSources.forEach((s) => add(s, "people"));
  for (const k of ["lineages", "bios", "curricula", "books", "unverified"]) for (const f of d[k]) (f.doc.sources ?? []).forEach((s) => add(s, `${k}/${f.slug}`));
  for (const b of d.books) (b.doc.read ?? []).forEach((s) => add(s, `books/${b.slug}`));
  for (const r of d.reading) (r.links ?? []).forEach((s) => add(s, "reading"));
  return out;
}

/** { kind -> [{name, url, pages, title?}] } plus the total of distinct pages. */
export function groupSources(d) {
  const all = collectSources(d);
  const groups = new Map(KINDS.map(([k]) => [k, new Map()]));
  const pages = new Set();
  for (const s of all) {
    // A chart or a book read from a file or from print: listed by itself, whatever page it was found on.
    if (!s.url && /^r\//.test(s.by)) {
      const g = groups.get("forums");
      if (!g.has(s.by)) g.set(s.by, { name: `${s.title} (${s.by}, Reddit)`, url: null, pages: new Set([s.by]) });
      pages.add(s.by);
      continue;
    }
    if (s.file || !s.url) {
      const key = `${s.title}|${s.by}`;
      const g = groups.get("charts");
      if (!g.has(key)) g.set(key, { name: s.title, by: s.by, published: s.published, url: s.file ? s.url : null, chart: !!s.file, pages: new Set([key]) });
      pages.add(key);
      continue;
    }
    const host = hostOf(s.url);
    if (!host) continue;
    pages.add(s.url);
    let [kind, name, each] = SITES[host] ?? ["schools", host];
    if (host === "youtube.com") [kind, name] = s.id?.startsWith("daoi-") ? ["video", "DAOI Talks (YouTube)"] : ["video", "YouTube"];
    each = each || EACH_HOST.has(host);
    const key = each ? s.url : name;
    const g = groups.get(kind);
    if (!g.has(key)) g.set(key, { name: each ? (EACH_HOST.has(host) ? `${s.title}, ${host}` : s.title) : name, url: each ? s.url : `https://${host}/`, pages: new Set() });
    g.get(key).pages.add(s.url);
  }
  // Video sites link to a talk rather than a channel address the wiki has not checked.
  for (const e of groups.get("video").values()) if (e.url === "https://youtube.com/") e.url = [...e.pages][0];
  return { kinds: KINDS.filter(([k]) => groups.get(k).size).map(([k, label]) => ({ kind: k, label, entries: [...groups.get(k).values()].sort((a, b) => b.pages.size - a.pages.size || a.name.localeCompare(b.name)) })), total: pages.size };
}

// A printed book, chapter or manual named in a source, for the name search ("texts"). Curriculum
// sources say so by their `kind`; lineage sources have none, so a source counts as a text when it is
// read from print (no address, and not a message), on a classics site (Wikisource, Brennan), or when
// its title or publication names a publisher, an ISBN or a book's chapter. Forums and encyclopedias
// that only talk about books are not texts.
const PRINTED = /ISBN|出版社|书店|書店|\bPress\b|Publishing|\bBooks\b|^Chapter \d+ of/;
export function isText(s) {
  if (s.kind) return s.kind === "book" || s.kind === "classic";
  if (s.file) return false;
  const u = s.url ?? s.foundAt;
  if (!u) return !/\bmessage\b|\bletter\b|e-?mail|conversation/i.test(`${s.title} ${s.published ?? ""}`);
  const kind = SITES[hostOf(u)]?.[0];
  if (kind === "classics") return true;
  if (kind === "forums" || kind === "reference" || /Baidu Baike|Wikipedia|index page/.test(s.title)) return false;
  return PRINTED.test(`${plain(s.title)} ${plain(s.published)}`);
}
