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
