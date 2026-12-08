// Theme switch, the day's art, and the name search. No libraries.
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const glide = () => (calm() ? "auto" : "smooth");
(() => {
  const root = document.documentElement;
  const art = document.querySelector(".day-art");
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);

  function drawArt() {
    if (!art) return;
    const yin = root.dataset.theme === "yin";
    const list = (yin ? art.dataset.moons : art.dataset.paintings).split(",").filter(Boolean);
    if (!list.length) return;
    const file = list[day % list.length];
    art.innerHTML = `<img alt="" src="/assets/art/${yin ? "moon" : "season"}/${file}">`;
  }
  drawArt();

  const toggle = document.querySelector(".theme-toggle");
  const syncToggle = () => toggle?.setAttribute("aria-pressed", String(root.dataset.theme === "yin"));
  syncToggle();
  toggle?.addEventListener("click", () => {
    const next = root.dataset.theme === "yin" ? "yang" : "yin";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) {}
    syncToggle();
    drawArt();
  });

  const input = document.querySelector(".search input");
  const out = document.querySelector(".search .results");
  const status = document.querySelector(".search [role=status]");
  if (!input || !out) return;
  const showList = (on) => { out.hidden = !on; };
  let index = null;
  const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s'’-]/g, "");
  async function load() {
    if (index) return index;
    const rows = await (await fetch("/search.json")).json();
    index = rows.map((r) => ({ ...r, key: norm(`${r.n} ${r.a}`) }));
    return index;
  }
  input.addEventListener("focus", load, { once: true });
  input.addEventListener("input", async () => {
    const q = norm(input.value);
    if (!q) { showList(false); if (status) status.textContent = ""; return; }
    const rows = (await load()).filter((r) => r.key.includes(q)).slice(0, 30);
    out.innerHTML = rows.length
      ? rows.map((r) => `<li><a href="${r.u}">${r.n.replace(/[<>&]/g, "")}<span class="k">, ${r.k}</span></a></li>`).join("")
      : `<li class="sub none">Nothing found</li>`;
    showList(true);
    if (status) status.textContent = rows.length ? `${rows.length}${rows.length === 30 ? " or more" : ""} found, arrow down to pick` : "Nothing found";
  });
  // Arrow keys walk from the box into the results and back; Escape closes them.
  const links = () => [...out.querySelectorAll("a")];
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") out.querySelector("a")?.click();
    if (e.key === "ArrowDown" && !out.hidden && links()[0]) { e.preventDefault(); links()[0].focus(); }
    if (e.key === "Escape") { showList(false); }
  });
  out.addEventListener("keydown", (e) => {
    const all = links();
    const i = all.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); all[Math.min(i + 1, all.length - 1)]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); (i > 0 ? all[i - 1] : input).focus(); }
    if (e.key === "Escape") { showList(false); input.focus(); }
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".search")) showList(false); });
  document.addEventListener("focusin", (e) => { if (!e.target.closest(".search")) showList(false); });
})();

// Lineage chart: fold and unfold branches, jump to a person drawn under another teacher, find a name.
(() => {
  const chart = document.querySelector(".chart");
  if (!chart) return;
  const setOpen = (li, open) => {
    const b = li.querySelector(":scope > .node > .fold");
    if (!b) return;
    li.classList.toggle("folded", !open);
    b.setAttribute("aria-expanded", String(open));
    b.textContent = open ? "−" : `+${b.dataset.n}`;
    b.title = `${open ? "Fold" : "Show"} ${b.dataset.n} below`;
  };
  const openPath = (el) => {
    for (let li = el.closest("li"); li; li = li.parentElement.closest("li")) setOpen(li, true);
  };
  const show = (node) => {
    openPath(node);
    node.scrollIntoView({ behavior: glide(), block: "center", inline: "center" });
    node.classList.remove("flash"); void node.offsetWidth; node.classList.add("flash");
    node.querySelector(".who a")?.focus({ preventScroll: true });
  };
  chart.addEventListener("click", (e) => {
    const fold = e.target.closest(".fold");
    if (fold) { const li = fold.closest("li"); setOpen(li, li.classList.contains("folded")); return; }
    const jump = e.target.closest("[data-jump]");
    if (jump) { e.preventDefault(); const t = document.getElementById(`p-${jump.dataset.jump}`); if (t) show(t); }
  });
  const depthOf = (li) => { let d = 0; for (let p = li.parentElement.closest("li"); p; p = p.parentElement.closest("li")) d++; return d; };
  document.querySelectorAll("[data-all]").forEach((b) =>
    b.addEventListener("click", () => {
      const all = b.dataset.all === "open";
      chart.querySelectorAll("li").forEach((li) => setOpen(li, all || depthOf(li) < 3));
    }),
  );
  const find = document.querySelector(".chart-tools .find");
  const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const findStatus = document.querySelector(".chart-tools .find-status");
  find?.addEventListener("input", () => {
    chart.querySelectorAll(".hit").forEach((n) => n.classList.remove("hit"));
    const q = norm(find.value.trim());
    if (findStatus) findStatus.textContent = "";
    if (q.length < 2) return;
    const hits = [...chart.querySelectorAll(".node:not(.ghost)")].filter((n) => norm(n.querySelector(".who")?.textContent ?? "").includes(q));
    hits.forEach((n) => { openPath(n); n.classList.add("hit"); });
    if (hits[0]) hits[0].scrollIntoView({ behavior: glide(), block: "center", inline: "center" });
    if (findStatus && chart.offsetParent) findStatus.textContent = hits.length ? `${hits.length} found, marked in the chart` : "Nothing found";
  });
  if (location.hash.startsWith("#p-")) { const t = document.getElementById(location.hash.slice(1)); if (t) show(t); }
})();

// Phones: walk the same tree one generation at a time, built from the chart's own markup.
(() => {
  const chart = document.querySelector(".chart");
  const box = document.querySelector(".stepper");
  if (!chart || !box) return;
  const kidsOf = (ul) => (ul ? [...ul.children] : []);
  const nodeOf = (li) => li.querySelector(":scope > .node");
  const kindOf = (li) => [...li.classList].find((c) => c.startsWith("link-"))?.slice(5) ?? "root";
  const nameOf = (li) => (nodeOf(li).querySelector(".who a") ?? nodeOf(li).querySelector(".who"))?.textContent.trim() ?? nodeOf(li).textContent.replace("↗", "").trim();
  const yearsOf = (li) => nodeOf(li).querySelector(".years")?.textContent ?? "";
  const countOf = (li) => li.querySelectorAll(":scope > ul .node:not(.ghost)").length;
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  let path = []; // li elements from a root down to the current person
  let hit = null;
  const row = (li, i) => {
    const n = nodeOf(li);
    const ghost = n.classList.contains("ghost");
    const k = kindOf(li);
    const c = ghost ? 0 : countOf(li);
    const meta = [yearsOf(li), k !== "disciple" && k !== "root" ? k : ""].filter(Boolean).join(" · ");
    return `<li class="${li === hit ? "hit" : ""}"><button type="button" data-i="${i}"><span class="line l-${k}"></span><span class="who">${esc(nameOf(li))}${meta ? `<small>${esc(meta)}</small>` : ""}</span>${ghost ? `<span class="more" aria-hidden="true">↗</span><span class="sr">, drawn under another teacher: go there</span>` : c ? `<span class="more" aria-hidden="true">${c} ›</span><span class="sr">, ${c} below</span>` : ""}</button></li>`;
  };
  let rows = [];
  function render() {
    const cur = path[path.length - 1];
    rows = cur ? kidsOf(cur.querySelector(":scope > ul")) : kidsOf(chart);
    const crumbs = path.length
      ? `<nav class="crumbs"><button type="button" data-up="0">Start</button>${path.slice(0, -1).map((li, i) => `<span class="sep">›</span><button type="button" data-up="${i + 1}">${esc(nameOf(li))}</button>`).join("")}</nav>`
      : "";
    const here = cur
      ? `<div class="here"><div class="name" tabindex="-1">${nodeOf(cur).querySelector(".who a")?.outerHTML ?? esc(nameOf(cur))}</div><div class="info">${esc(yearsOf(cur))} ${nodeOf(cur).querySelector(".meta")?.innerHTML ?? ""}</div></div>`
      : "";
    box.innerHTML = `${crumbs}${here}<div class="steps-title" tabindex="-1">${cur ? (rows.length ? `Students (${rows.length})` : "No students recorded") : "Where it starts"}</div><ul class="steps">${rows.map(row).join("")}</ul>`;
  }
  const pathTo = (li) => { const p = []; for (let x = li; x; x = x.parentElement.closest("li")) p.unshift(x); return p; };
  box.addEventListener("click", (e) => {
    const up = e.target.closest("[data-up]");
    if (up) { path = path.slice(0, +up.dataset.up); hit = null; render(); focusHere(); return; }
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const li = rows[+b.dataset.i];
    const ghost = nodeOf(li).classList.contains("ghost");
    if (ghost) {
      const t = document.getElementById(`p-${nodeOf(li).dataset.jump}`)?.closest("li");
      if (t) { hit = t; path = pathTo(t).slice(0, -1); render(); }
    } else if (countOf(li) || li.querySelector(":scope > ul")) { path = [...path, li]; hit = null; render(); }
    else location.href = nodeOf(li).querySelector(".who a").href;
    box.scrollIntoView({ block: "start", behavior: glide() });
    focusHere();
  });
  // After a step, keyboard and screen reader users land on the new person, not on a vanished button.
  const focusHere = () => (box.querySelector(".here .name") ?? box.querySelector(".steps-title"))?.focus({ preventScroll: true });
  const find = document.querySelector(".chart-tools .find");
  const findStatus = document.querySelector(".chart-tools .find-status");
  const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  find?.addEventListener("input", () => {
    const q = norm(find.value.trim());
    if (q.length < 2) return;
    const n = [...chart.querySelectorAll(".node:not(.ghost)")].find((x) => norm(x.querySelector(".who")?.textContent ?? "").includes(q));
    if (!n) return;
    hit = n.closest("li"); path = pathTo(hit).slice(0, -1); render();
    if (findStatus && box.offsetParent) findStatus.textContent = `Found ${nameOf(hit)}, shown below`;
  });
  render();
})();

// A source link (#src-…, #bio-…) lands on its entry and keeps it in view: the browser's own jump can
// miss when the page grows after it (the phone stepper, web fonts, Firefox on Android), so jump again
// once the page has settled, unless the reader has scrolled away since. Same-page links glide there.
(() => {
  const target = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    return id && !id.startsWith("p-") ? document.getElementById(id) : null;
  };
  const go = (how = "auto") => target()?.scrollIntoView({ behavior: how, block: "center" });
  let moved = false;
  const mark = () => { moved = true; };
  if (target()) {
    go();
    target().classList.add("flash");
    ["wheel", "touchmove", "keydown"].forEach((e) => window.addEventListener(e, mark, { once: true, passive: true }));
    const again = () => { if (!moved) go(); };
    window.addEventListener("load", again, { once: true });
    document.fonts?.ready.then(again);
    setTimeout(again, 600);
  }
  // After a jump, a floating ↑ button leads back to the ref the reader clicked, while that ref is out
  // of view. A ref on this page: scroll back to it. A ref on another page (a teacher page pointing
  // at a lineage's sources): go back in history, which restores the place there.
  const KEY = "neijia-ref-from";
  let from = null;
  let btn = null;
  let watch = null;
  const hide = () => { watch?.disconnect(); watch = null; btn?.remove(); btn = null; };
  const offer = (back) => {
    hide();
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "back-to-ref";
    btn.setAttribute("aria-label", "Back to where you were reading");
    btn.title = "Back to where you were reading";
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    btn.addEventListener("click", back);
    document.body.append(btn);
  };
  const offerLocal = (link) => {
    offer(() => {
      hide();
      link.scrollIntoView({ behavior: glide(), block: "center" });
      link.focus({ preventScroll: true });
      const at = link.closest("sup") ?? link;
      at.classList.remove("flash"); void at.offsetWidth; at.classList.add("flash");
    });
    // Shown only while the ref is out of view; gone once the reader is back there.
    let seenAway = false;
    watch = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) { seenAway = true; if (btn) btn.hidden = false; }
      else if (seenAway) hide();
      else if (btn) btn.hidden = true;
    });
    watch.observe(link);
  };
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a.ref, .fn a");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const url = new URL(a.href, location.href);
    if (url.pathname === location.pathname) from = a;
    else try { sessionStorage.setItem(KEY, JSON.stringify({ from: location.href, to: url.href })); } catch (err) {}
  });
  window.addEventListener("hashchange", () => {
    const t = target();
    if (!t) return;
    go(glide());
    t.classList.remove("flash"); void t.offsetWidth; t.classList.add("flash");
    if (from) { offerLocal(from); from = null; }
  });
  try {
    const came = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (came && came.to === location.href && target()) offer(() => history.back());
    sessionStorage.removeItem(KEY);
  } catch (err) {}
})();

// Cite this page: today's date as the retrieval date, Copy buttons, and "Cite this page" opens the box.
(() => {
  const box = document.getElementById("cite");
  if (!box) return;
  const now = new Date();
  const long = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  box.querySelectorAll("[data-today]").forEach((el) => { el.textContent = el.dataset.today === "iso" ? iso : long; });
  const open = () => { box.open = true; box.scrollIntoView({ behavior: glide(), block: "start" }); box.querySelector("summary")?.focus(); };
  document.querySelectorAll('[data-open="cite"]').forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); open(); history.replaceState(null, "", "#cite"); }));
  if (location.hash === "#cite") open();
  window.addEventListener("hashchange", () => { if (location.hash === "#cite") open(); });
  box.querySelectorAll("button.copy").forEach((b) => {
    const label = b.textContent;
    b.addEventListener("click", async () => {
      const text = document.getElementById(b.dataset.copy)?.textContent.trim() ?? "";
      try {
        await navigator.clipboard.writeText(text);
        b.textContent = "Copied";
      } catch (e) {
        const r = document.createRange();
        r.selectNodeContents(document.getElementById(b.dataset.copy));
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        b.textContent = "Selected: press Ctrl+C or ⌘C";
      }
      setTimeout(() => { b.textContent = label; }, 2500);
    });
  });
})();

// Suggest a change: the form learns its page from the address, shows only the questions that fit
// it, gets the Cloudflare check that a person is sending, and sends without leaving the page.
(() => {
  const box = document.querySelector(".suggest");
  if (!box) return;
  const q = new URLSearchParams(location.search);
  const ctx = { page: (q.get("page") ?? "").replace(/[^a-z0-9/-]/g, ""), name: q.get("name") ?? "", part: q.get("part") ?? "", n: /^\d{1,7}$/.test(q.get("n") ?? "") ? q.get("n") : "" };
  const sec = /^(people|lineages|curricula|books)\//.exec(ctx.page)?.[1] ?? "";
  const fill = (key, text) => box.querySelectorAll(`[data-fill="${key}"]`).forEach((el) => { el.textContent = text; });
  if (ctx.name) fill("name", ctx.name);
  if (ctx.part) fill("part", ctx.part);
  if (ctx.n) {
    fill("n", ctx.n);
    box.querySelectorAll("[data-issue]").forEach((el) => { el.hidden = false; const a = el.querySelector("a"); a.href = `${a.href.replace(/\/issues.*$/, "/issues")}/${ctx.n}`; });
  }
  if (ctx.page && ctx.name) {
    box.querySelectorAll("[data-fill-link], [data-back] a").forEach((a) => { a.href = `/${ctx.page}/`; });
    box.querySelectorAll("[data-about-line], [data-back]").forEach((el) => { el.hidden = false; });
    box.querySelectorAll("[data-about]").forEach((el) => el.remove());
  }
  // Only what fits the page: a lineage gets "who taught them", a person "taught Sun Lutang".
  box.querySelectorAll("[data-on]").forEach((el) => {
    const on = el.dataset.on.split(" ");
    const field = !el.matches(".choices li");
    if (on.includes("any") || on.includes(sec || (field ? "people" : "")) || (!sec && !field)) return;
    el.remove();
  });
  box.querySelectorAll("a[data-keep-query]").forEach((a) => { a.search = new URLSearchParams(Object.entries({ page: ctx.page, name: ctx.name, part: ctx.part }).filter(([, v]) => v)).toString(); });

  const form = box.querySelector("form");
  if (!form) return;
  for (const k of ["page", "name", "part"]) form.elements[k].value = ctx[k];
  const person = form.elements.person;
  person?.addEventListener("input", () => fill("person", person.value.trim() || "They"));
  // The consent box shows only for the choice it is about.
  const when = [...form.querySelectorAll("[data-when]")];
  const syncWhen = () => when.forEach((el) => {
    const [name, value] = el.dataset.when.split("=");
    el.hidden = form.elements[name]?.value !== value;
  });
  form.addEventListener("change", syncWhen);
  syncWhen();

  // Cloudflare Turnstile, drawn in the wiki's theme once its script has loaded.
  const ts = form.querySelector(".ts");
  let widget = null;
  const s = document.createElement("script");
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  s.async = true;
  s.onload = () => {
    widget = window.turnstile.render(ts, { sitekey: form.dataset.sitekey, theme: document.documentElement.dataset.theme === "yin" ? "dark" : "light", size: "flexible" });
  };
  document.head.append(s);

  const errors = form.querySelector(".form-errors");
  const showErrors = (list) => {
    errors.innerHTML = `<p>Not sent yet:</p><ul>${list.map((e) => `<li>${e.replace(/[<>&]/g, "")}</li>`).join("")}</ul>`;
    errors.hidden = false;
    errors.focus();
    errors.scrollIntoView({ behavior: glide(), block: "center" });
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    // First the browser's own check of required fields, said in plain words.
    const missing = [...form.querySelectorAll("[required]")].filter((el) => el.closest("[hidden]") === null && (el.type === "radio" ? !form.elements[el.name].value : !el.value.trim()));
    form.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
    const bad = [];
    for (const el of missing) {
      el.setAttribute("aria-invalid", "true");
      const label = el.type === "radio" ? el.closest("fieldset").dataset.err : form.querySelector(`label[for="${el.id}"]`).textContent;
      if (!bad.includes(label)) bad.push(label);
    }
    if (bad.length) return showErrors(bad.map((l) => `Please fill in “${l.trim()}”.`));
    const button = form.querySelector(".send");
    button.disabled = true;
    try {
      const res = await fetch(form.action, { method: "POST", body: new FormData(form), headers: { accept: "application/json" } });
      const data = await res.json().catch(() => ({ errors: ["The suggestion could not be sent. Please try again later."] }));
      if (data.ok) {
        location.href = `/suggest/thanks/?${new URLSearchParams(Object.entries({ n: data.number ?? "", page: ctx.page, name: ctx.name }).filter(([, v]) => v))}`;
        return;
      }
      showErrors(data.errors ?? ["The suggestion could not be sent. Please try again later."]);
    } catch (err) {
      showErrors(["No connection to the wiki just now. What you wrote is still here; please try again."]);
    }
    button.disabled = false;
    if (widget !== null) window.turnstile.reset(widget);
  });
})();

// A ref opens its source in a small card at the bottom of the screen, as Wikipedia does, instead of
// jumping away: the reader stays in the sentence. The card holds the source's own entry (its title
// links out) and a link to the entry in the full list. Same-page entries are copied; an entry on
// another page (a teacher page citing a lineage's sources) is fetched once and kept.
(() => {
  const pages = new Map();
  const entryOf = async (url) => {
    const id = decodeURIComponent(url.hash.slice(1));
    if (url.pathname === location.pathname) return document.getElementById(id);
    if (!pages.has(url.pathname)) pages.set(url.pathname, fetch(url.pathname).then((r) => (r.ok ? r.text() : "")).then((t) => new DOMParser().parseFromString(t, "text/html")).catch(() => null));
    return (await pages.get(url.pathname))?.getElementById(id) ?? null;
  };
  let card = null;
  let opener = null;
  const close = (back = true) => {
    if (!card) return;
    card.remove(); card = null;
    opener?.classList.remove("ref-open");
    if (back) opener?.focus({ preventScroll: true });
    opener = null;
  };
  const place = () => {
    if (!card || !card.classList.contains("near")) return;
    const r = opener.getBoundingClientRect();
    const w = card.offsetWidth, h = card.offsetHeight;
    const x = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), innerWidth - w - 12);
    const above = r.top - h - 10 > 8;
    card.style.left = `${x}px`;
    card.style.top = `${above ? r.top - h - 10 : r.bottom + 10}px`;
    card.dataset.side = above ? "above" : "below";
    card.style.setProperty("--tip", `${r.left + r.width / 2 - x}px`);
  };
  const open = async (a) => {
    const url = new URL(a.href, location.href);
    const entry = await entryOf(url);
    if (!entry) return false;
    close(false);
    opener = a;
    a.classList.add("ref-open");
    const n = a.textContent.trim();
    const far = url.pathname !== location.pathname;
    const where = far ? (entry.ownerDocument.querySelector("h1")?.textContent.trim() ?? "") : "";
    const style = document.documentElement.dataset.refpop ?? "card";
    card = document.createElement("div");
    card.className = `ref-card ${style === "sheet" && matchMedia("(min-width: 701px)").matches ? "near" : style}`;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", `Source ${n}`);
    card.innerHTML = `<div class="ref-head"><span class="ref-n">Source ${n}</span><button type="button" class="ref-x" aria-label="Close">×</button></div><div class="ref-body"></div><a class="ref-all" href="${url.href}">${far ? `In the sources of ${where.replace(/[<>&]/g, "")}` : "In the list of sources"} <span aria-hidden="true">↓</span></a>`;
    card.querySelector(".ref-body").innerHTML = entry.innerHTML;
    card.querySelector(".ref-body").querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    card.querySelector(".ref-x").addEventListener("click", () => close());
    card.querySelector(".ref-all").addEventListener("click", () => close(false));
    document.body.append(card);
    place();
    card.querySelector(".ref-body a, .ref-x").focus({ preventScroll: true });
    return true;
  };
  document.addEventListener("click", async (e) => {
    const a = e.target.closest("a.ref, .fn a");
    if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      if (card && !e.target.closest(".ref-card")) close(false);
      return;
    }
    if (a === opener) { e.preventDefault(); close(); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!(await open(a))) location.href = a.href;
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && card) close(); });
  addEventListener("resize", place);
  addEventListener("scroll", () => { if (card?.classList.contains("near")) place(); }, { passive: true });
})();
