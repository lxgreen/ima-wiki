// Chinese text on the site (names, titles, the 內家 wordmark) is set in one font, LXGW WenKai TC
// (SIL OFL 1.1), so the characters of a name never come from two different fonts. The site's
// brush fonts cover only about 7,000 mostly simplified characters and lack many traditional ones
// (內 among them), which made a browser mix fonts inside one word.
// Each build cuts the font down to the Han characters the data and articles use, so it stays
// small and never misses a character a new record brings.
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import subsetFont from "subset-font";

const require = createRequire(import.meta.url);
const FONT_DIR = join(require.resolve("@expo-google-fonts/lxgw-wenkai-tc/package.json"), "..");
export const HAN_FONT = {
  regular: join(FONT_DIR, "400Regular/LXGWWenKaiTC_400Regular.ttf"),
  bold: join(FONT_DIR, "700Bold/LXGWWenKaiTC_700Bold.ttf"),
};

const HAN = /[\p{Script=Han}　-〿！-｠]/gu;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const f = join(dir, name);
    if (statSync(f).isDirectory()) yield* files(f);
    else if (/\.(ya?ml|md|mjs|json)$/.test(name)) yield f;
  }
}

/** Every Han character (and CJK punctuation) in the given folders and files, sorted. */
export function hanChars(root, paths) {
  const set = new Set();
  for (const p of paths) {
    const full = join(root, p);
    for (const f of statSync(full).isDirectory() ? files(full) : [full])
      for (const c of readFileSync(f, "utf8").match(HAN) ?? []) set.add(c);
  }
  return [...set].sort().join("");
}

/** Writes the cut font as woff2 into dir; returns its short content hash for cache busting. */
export async function writeHanFont(root, dir) {
  const text = hanChars(root, ["data", "articles", "scripts/build.mjs"]);
  const woff2 = await subsetFont(readFileSync(HAN_FONT.regular), text, { targetFormat: "woff2" });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "WenKaiTC.woff2"), woff2);
  return { chars: text.length, bytes: woff2.length, v: createHash("sha256").update(woff2).digest("hex").slice(0, 10) };
}
