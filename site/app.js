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
