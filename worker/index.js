// Neijia Wiki Worker. The site itself is static files (assets); only /api/* runs this code.
// POST /api/suggest: a suggestion from the form becomes a public GitHub issue on the wiki's
// repository, so a person (or an agent, for a person to review) can turn it into a data change.
//
// Secrets (wrangler secret put): GITHUB_TOKEN (fine-grained, Issues read and write on the wiki
// repository and on CONTACT_REPO), TURNSTILE_SECRET. Vars (wrangler.jsonc): REPO, CONTACT_REPO.
import { readForm, issueOf } from "./suggest.js";

const MINUTE = 60_000;
const recent = new Map(); // address -> times of its last sends, in this isolate only

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/suggest") return suggest(request, env);
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  },
};

async function suggest(request, env) {
  if (request.method !== "POST") return json({ error: "Send the form with POST." }, 405);
  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");
  const fail = (errors, status = 400) => (wantsJson ? json({ errors }, status) : page(errors, status));
  if (!env.GITHUB_TOKEN || !env.TURNSTILE_SECRET) return fail(["The form is not open yet. Please try again in a few days."], 503);

  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return fail(["Send the form from the wiki's own page."], 403);

  let form;
  try {
    form = Object.fromEntries(await request.formData());
  } catch {
    return fail(["The form could not be read. Please try again."]);
  }
  if (form.website) return wantsJson ? json({ ok: true }) : thanks(form, ""); // honeypot: bots fill every field

  const ip = request.headers.get("cf-connecting-ip") ?? "";
  if (tooMany(ip)) return fail(["Too many suggestions from here in a short time. Please wait a few minutes."], 429);

  const human = await turnstile(env.TURNSTILE_SECRET, form["cf-turnstile-response"], ip);
  if (!human) return fail(["The check that you are a person did not pass. Please wait for it, or reload the page, and send again."], 403);

  const r = readForm(form);
  if (r.errors) return fail(r.errors);

  // The email goes to a private place only the maintainer reads, never into the public issue.
  let contact = "";
  if (r.email && env.CONTACT_REPO) {
    const c = await github(env, `repos/${env.CONTACT_REPO}/issues`, {
      title: `Contact: ${r.by || "a reader"} (${r.kind.label}, ${r.name || "no page"})`,
      body: `Email: ${r.email}\nName: ${r.by || "(none)"}\nPage: ${r.page || "(none)"}\n\nThe public suggestion follows as soon as it is opened.`,
    });
    if (c) contact = `private note ${c.number}`;
  }
  const issue = await github(env, `repos/${env.REPO}/issues`, issueOf(r, { contact }));
  if (!issue) return fail(["The suggestion could not be saved just now. Please try again later."], 502);
  if (contact) await github(env, `repos/${env.CONTACT_REPO}/issues/${contact.split(" ").pop()}/comments`, { body: `Public suggestion: ${issue.html_url}` });
  return wantsJson ? json({ ok: true, number: issue.number, url: issue.html_url }) : thanks(form, issue.number);
}

function tooMany(ip) {
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < 10 * MINUTE);
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();
  return times.length > 5;
}

async function turnstile(secret, token, ip) {
  if (!token) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    return (await res.json()).success === true;
  } catch {
    return false;
  }
}

async function github(env, path, payload) {
  const res = await fetch(`https://api.github.com/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "neijia-wiki-suggest",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    console.log("GitHub", path, res.status, (await res.text()).slice(0, 300));
    return null;
  }
  return res.json();
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// Without JavaScript the form posts here directly: success goes to the thanks page, errors get a
// plain page with a way back (the browser keeps what was typed).
function thanks(form, number) {
  const q = new URLSearchParams({ n: String(number), page: form.page ?? "", name: form.name ?? "" });
  return new Response(null, { status: 303, headers: { location: `/suggest/thanks/?${q}` } });
}
function page(errors, status) {
  const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not sent · Neijia Wiki</title>
<link rel="stylesheet" href="/assets/style.css"><main id="main" style="max-width:640px;margin:40px auto;padding:0 24px"><h1 class="title">Not sent yet</h1><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>
<p>Use your browser's Back button to return to the form: what you wrote is still there.</p></main></html>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
