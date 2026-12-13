# Photos

Portraits of people known to be dead, only from open sources (today all from Wikimedia Commons:
public domain, CC0, CC BY-SA 3.0 or 4.0; never NonCommercial or NoDerivatives). Each photo is described in the person's `data/bios/<id>.yaml` under `photo:` with its
author, licence, the Commons licence tag and the Commons page it came from. Files are scaled copies.

Not CC0 by our choice: a photo keeps the status its source gives it. Never add a photo of someone
who may be alive, a photo from a school or blog site, or one whose Commons page gives no source or
date. A Commons tag alone is not enough: check that the picture shows the person named (a file
called "Yin Fu.jpg" on Commons turned out to show someone else).

Also left out on purpose (checked 2026-12-07): files whose Commons page names no real source, only a
blog or a search engine, or no date; "own work" claims on photos far older than the uploader's account
could be (Yin Fu, Gu Ruzhang); a CC licence put on someone else's photo or painting (Wong Kei-ying, Ip
Man); GFDL-only files (Yang Zhenduo); a statue (Chen Wangting); a photo only "alleged" to show the
person (Wong Fei-hung); a page giving a website but no date (Huo Yuanjia, Chen Fake); and a two-person
photo where the page does not say who is who (James Cama).

Checked 2026-12-13 and left out for the same reasons: Hong Yixiang, Wu Daxin, Kanbun Uechi, Leung
Sheung and Yuen Chai-wan ("own work" or "self-published" on photos the uploader did not take, or no
source); Chan Tai San (a public-domain claim by the person who scanned a photo he was given); Zhang
Qinlin, Hao Weizhen, Leung Jan, Chen Changxing, Dong Yingjie, Wang Xiangzhai, Cheng Tinghua and Gao
Yisheng (no source, or only a website, and no date); Lam Cho (a magazine website and "before 1960"
only); Sum Nung (a newspaper photo under CC with no permission from the paper); Xie Bingcan (the page
does not say which man is he); Wang Yongquan (the Commons file shows a namesake, the politician).

## Non-free portraits (`nonfree/`)

Decided 2026-12-13 by the maintainer: where a master who is dead has no free photo, a portrait that
Chinese Wikipedia shows under fair use (合理使用) may be shown here too, on these terms:

- only of someone known to be dead, and only when no free photo of them is known;
- scaled to at most 300 px on the long side;
- marked in the bio as `license: "Non-free (fair use)"` with `nonFree: {rationale, from}` and the page
  it came from as `source`;
- shown on the wiki's pages only. These files are **not** CC0 and **not** under any open licence: they
  are left out of the data files (`/data/v1.json`, `/data/v2.json`), and Gong or anyone reusing the
  wiki's data must not take them. `npm run check` enforces all of this.

A file uploaded to zh.wikipedia under fair use is not free just because Wikipedia shows it; a file
that Chinese Wikipedia takes from Wikimedia Commons is free and goes in this folder's main part.
