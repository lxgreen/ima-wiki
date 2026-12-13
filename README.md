# Neijia Wiki

Live: https://neijia-wiki.org/ (until the domain is attached: https://ima-wiki.alxgreen.workers.dev/)

Open, sourced records of the internal martial arts: who taught whom, what each art teaches, and the
classic texts behind them. Every claim names its source. Data is CC0, articles are CC BY-SA 4.0.

- `data/people.yaml`: everyone, each once.
- `data/lineages/*.yaml`: one file per lineage, links between people with their sources.
- `data/curricula/*.yaml`: outlines of what an art teaches (names and grouping, no amounts).
- `data/books/`: classic texts (planned).
- `articles/`: prose pages (Markdown).
- `scripts/check.mjs`: data checks. `scripts/build.mjs`: the static site. `scripts/fonts.mjs`: cuts the
  Chinese font to the characters in use. `scripts/og.mjs`: draws the link preview picture (run by hand).

```sh
npm install
npm run build     # checks the data, writes dist/
npm run serve     # preview
```

Every build also writes `dist/data/v1.json` (served at https://neijia-wiki.org/data/v1.json): the
whole data set as one JSON file for reuse, from `scripts/bundle.mjs`. `v2.json` beside it adds what
format 1 has no place for: each link's source and cited sources by id, links whose dates do not fit,
every reading of a person's years. `format` is its shape (a new
shape gets a new file, v1 stays); `version` is a hash of the data; each lineage carries `license`;
`bios` hold each bio with its photo's address (`photo.url`) and licence.

How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md). Licences: [LICENSE.md](LICENSE.md).
Agent instructions: [CLAUDE.md](CLAUDE.md).

## Hosting

Cloudflare (Workers static assets), built from `main` at https://ima-wiki.alxgreen.workers.dev/:
build command `npm run build`, output directory `dist`, environment variable `NODE_VERSION=22`.
Optional build variables: `CF_ANALYTICS_TOKEN` (Cloudflare Web Analytics beacon),
`GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION` (the `content` value of each tool's
verification meta tag, printed on the start page; not needed when the domain is verified through DNS).
Note: `ima-wiki.pages.dev` belongs to someone else and is not this wiki.
