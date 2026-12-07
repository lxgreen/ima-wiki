# Suggestion form: one-time setup

The "Suggest a change" form (`/suggest/`) needs no account from the person who sends it. The page
posts to the Worker (`worker/index.js`, deployed with the site by `wrangler deploy`), which checks
Cloudflare Turnstile and opens a GitHub issue labelled `suggestion`. Until the two secrets below are
set, the form answers "The form is not open yet".

Done once by the maintainer, by hand (all done 2026-12-07):

1. **Private repository for emails.** Create an empty private repository `lxgreen/neijia-wiki-contacts`.
   An email from the form goes there as a private issue (with a link to the public one), never into
   the public issue. GitHub mails you each one, so you can write back from your own mail.
   (Another name? Change `CONTACT_REPO` in `wrangler.jsonc`.)
2. **GitHub token.** GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.
   Repository access: only `lxgreen/ima-wiki` and `lxgreen/neijia-wiki-contacts`.
   Permissions: Issues, Read and write (Metadata, read, comes with it). Nothing else.
   Expiry: the longest you are comfortable with; note the date to renew it.
3. **Turnstile widget.** Cloudflare dashboard → Turnstile → Add widget. Name "Neijia Wiki suggestions",
   hostnames `neijia-wiki.org` and `ima-wiki.alxgreen.workers.dev`, mode Managed. Copy the site key
   and the secret key.
4. **Secrets on the Worker.** Choose type **Secret**, never Text: every deploy from git replaces the
   Worker's plain-text variables with those in `wrangler.jsonc`, so a Text value disappears at the next
   push (this happened on 2026-12-07).
   Either in the dashboard (Workers → ima-wiki → Settings → Variables and
   Secrets → Add, type Secret) or from a terminal in the repository:
   ```
   npx wrangler secret put GITHUB_TOKEN       # paste the token
   npx wrangler secret put TURNSTILE_SECRET   # paste the Turnstile secret key
   ```
5. **Site key in the build.** Workers → ima-wiki → Settings → Build → Variables: add
   `TURNSTILE_SITE_KEY` = the site key (it is public). Then redeploy (or push anything to main).
6. Optional, extra guard: Security → WAF → Rate limiting rules (the free plan has one rule): path
   equals `/api/suggest`, 10 requests per 10 minutes per IP, action Block. The Worker already
   refuses more than 5 sends per 10 minutes from one address on the same server, and Turnstile
   stops scripts, so this is only a backstop.

Check it: open any person page, "✎ Suggest a change" → "Something else", send a short test note.
An issue should appear under <https://github.com/lxgreen/ima-wiki/issues?q=label%3Asuggestion>.
Close it afterwards.
