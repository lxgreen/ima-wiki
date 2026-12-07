// Draws the link preview picture, site/assets/og.jpg (1200 × 630), from the site's own paper,
// painting and fonts. Run by hand after a change to the look: `node scripts/og.mjs`.
// Needs Playwright with Chromium (`npx playwright install chromium`); the build does not run it.
import { writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { ROOT } from "./data.mjs";
import { HAN_FONT } from "./fonts.mjs";

const require = createRequire(join(process.cwd(), "package.json"));
let chromium;
try { ({ chromium } = require("playwright")); } catch {
  console.error("Playwright is not installed: npm i --no-save playwright && npx playwright install chromium");
  process.exit(1);
}

const url = (p) => pathToFileURL(p).href;
const A = join(ROOT, "site/assets");
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Yuji; src: url(${url(join(A, "fonts/YujiSyuku_400Regular.woff2"))}); }
@font-face { font-family: Noto; src: url(${url(join(A, "fonts/NotoSans_400Regular.woff2"))}); }
@font-face { font-family: WenKai; src: url(${url(HAN_FONT.bold)}); }
html, body { margin: 0; }
.og { position: relative; width: 1200px; height: 630px; overflow: hidden; background: #f3efe7 url(${url(join(A, "art/paper-light.png"))}); background-size: 600px; }
.art { position: absolute; right: -90px; top: 70px; width: 520px; opacity: .38; }
.han { position: absolute; right: 112px; top: 62px; font: 118px/1 WenKai; color: #b8162c; letter-spacing: 4px; }
h1 { position: absolute; left: 96px; top: 262px; margin: 0; font: 400 86px Yuji; letter-spacing: 8px; color: #161412; }
p { position: absolute; left: 97px; top: 404px; margin: 0; width: 820px; font: 31px/1.4 Noto; color: #5e5a55; }
.rule { position: absolute; left: 97px; top: 542px; width: 120px; height: 3px; background: #b8162c; }
</style></head><body><div class="og">
<img class="art" src="${url(join(A, "art/season/spring-02b.webp"))}" alt="">
<div class="han" lang="zh">內家</div>
<h1>Neijia Wiki</h1>
<p>Lineages, classic texts and curricula of the internal martial arts. Every claim with its source.</p>
<div class="rule"></div>
</div></body></html>`;

const tmp = join(ROOT, "dist-og.html");
writeFileSync(tmp, html);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(url(tmp));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(A, "og.jpg"), type: "jpeg", quality: 88 });
} finally {
  await browser.close();
  rmSync(tmp, { force: true });
}
console.log("Wrote site/assets/og.jpg");
