// Theme switch, the day's art, and the name search. No libraries.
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

  document.querySelector(".theme-toggle")?.addEventListener("click", () => {
    const next = root.dataset.theme === "yin" ? "yang" : "yin";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) {}
    drawArt();
  });

  const input = document.querySelector(".search input");
  const out = document.querySelector(".search .results");
  if (!input || !out) return;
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
    if (!q) { out.hidden = true; return; }
    const rows = (await load()).filter((r) => r.key.includes(q)).slice(0, 30);
    out.innerHTML = rows.length
      ? rows.map((r) => `<li><a href="${r.u}">${r.n.replace(/[<>&]/g, "")}<span class="k">${r.k}</span></a></li>`).join("")
      : `<li class="sub" style="padding:6px 14px">Nothing found</li>`;
    out.hidden = false;
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") out.querySelector("a")?.click();
    if (e.key === "Escape") { out.hidden = true; input.blur(); }
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".search")) out.hidden = true; });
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
    node.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    node.classList.remove("flash"); void node.offsetWidth; node.classList.add("flash");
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
  find?.addEventListener("input", () => {
    chart.querySelectorAll(".hit").forEach((n) => n.classList.remove("hit"));
    const q = norm(find.value.trim());
    if (q.length < 2) return;
    const hits = [...chart.querySelectorAll(".node:not(.ghost)")].filter((n) => norm(n.querySelector(".who")?.textContent ?? "").includes(q));
    hits.forEach((n) => { openPath(n); n.classList.add("hit"); });
    if (hits[0]) hits[0].scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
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
    return `<li class="${li === hit ? "hit" : ""}"><button type="button" data-i="${i}"><span class="line l-${k}"></span><span class="who ${ghost ? "ghost" : ""}">${esc(nameOf(li))}${ghost ? " ↗" : ""}${meta ? `<small>${esc(meta)}</small>` : ""}</span>${ghost ? `<span class="more">drawn elsewhere</span>` : c ? `<span class="more">${c} ›</span>` : ""}</button></li>`;
  };
  let rows = [];
  function render() {
    const cur = path[path.length - 1];
    rows = cur ? kidsOf(cur.querySelector(":scope > ul")) : kidsOf(chart);
    const crumbs = path.length
      ? `<nav class="crumbs"><button type="button" data-up="0">Start</button>${path.slice(0, -1).map((li, i) => `<span class="sep">›</span><button type="button" data-up="${i + 1}">${esc(nameOf(li))}</button>`).join("")}</nav>`
      : "";
    const here = cur
      ? `<div class="here"><div class="name">${nodeOf(cur).querySelector(".who a")?.outerHTML ?? esc(nameOf(cur))}</div><div class="info">${esc(yearsOf(cur))} ${nodeOf(cur).querySelector(".meta")?.innerHTML ?? ""}</div></div>`
      : "";
    box.innerHTML = `${crumbs}${here}<div class="steps-title">${cur ? (rows.length ? `Students (${rows.length})` : "No students recorded") : "Where it starts"}</div><ul class="steps">${rows.map(row).join("")}</ul>`;
  }
  const pathTo = (li) => { const p = []; for (let x = li; x; x = x.parentElement.closest("li")) p.unshift(x); return p; };
  box.addEventListener("click", (e) => {
    const up = e.target.closest("[data-up]");
    if (up) { path = path.slice(0, +up.dataset.up); hit = null; render(); return; }
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const li = rows[+b.dataset.i];
    const ghost = nodeOf(li).classList.contains("ghost");
    if (ghost) {
      const t = document.getElementById(`p-${nodeOf(li).dataset.jump}`)?.closest("li");
      if (t) { hit = t; path = pathTo(t).slice(0, -1); render(); }
    } else if (countOf(li) || li.querySelector(":scope > ul")) { path = [...path, li]; hit = null; render(); }
    else location.href = nodeOf(li).querySelector(".who a").href;
    box.scrollIntoView({ block: "start", behavior: "smooth" });
  });
  const find = document.querySelector(".chart-tools .find");
  const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  find?.addEventListener("input", () => {
    const q = norm(find.value.trim());
    if (q.length < 2) return;
    const n = [...chart.querySelectorAll(".node:not(.ghost)")].find((x) => norm(x.querySelector(".who")?.textContent ?? "").includes(q));
    if (!n) return;
    hit = n.closest("li"); path = pathTo(hit).slice(0, -1); render();
  });
  render();
})();
