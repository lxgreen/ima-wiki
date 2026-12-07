import { test } from "node:test";
import assert from "node:assert/strict";
import { readForm, issueOf } from "./suggest.js";

const base = { page: "people/sun-lutang", name: "Sun Lutang" };

test("an add-teacher suggestion becomes a quoted issue without the email", () => {
  const r = readForm({ ...base, kind: "add", person: "Bai @Xiyuan", relation: "taught {name}", source: "A book <b>", by: "Wang Lei", email: "w@example.com" });
  assert.equal(r.errors, undefined);
  const { title, body, labels } = issueOf(r, { contact: "private note 3" });
  assert.match(title, /^Add a teacher or a student: Sun Lutang \(Bai Xiyuan\)$/);
  assert.match(body, /```text\ntaught Sun Lutang\n```/);
  assert.match(body, /```text\nBai @Xiyuan\n```/);
  assert.match(body, /```text\nA book <b>\n```/);
  assert.match(body, /\*\*Credit as:\*\* Wang Lei/);
  assert.doesNotMatch(body, /w@example\.com/);
  assert.match(body, /given, kept privately \(private note 3\)/);
  assert.deepEqual(labels, ["suggestion", "suggestion: add"]);
  assert.equal(r.values.some((v) => v.id === "teacher"), false, "lineage-only fields stay off person pages");
});

test("required fields and a made-up radio value are refused", () => {
  assert.deepEqual(readForm({ kind: "nope" }).errors, ["Pick what you want to do."]);
  const r = readForm({ ...base, kind: "add", person: "X", relation: "is the true heir of {name}" });
  assert.ok(r.errors.some((e) => /Please fill in/.test(e)));
});

test("a living teacher's own life story needs the consent box and an email", () => {
  const me = { page: "people/li-wei", name: "Li Wei", kind: "me", want: "add or correct my life story", story: "Born…", by: "Li Wei" };
  assert.ok(readForm(me).errors.some((e) => /Your email/.test(e)));
  assert.ok(readForm({ ...me, email: "li@example.com" }).errors.some((e) => /tick the box/.test(e)));
  const r = readForm({ ...me, email: "li@example.com", consent: "on" });
  assert.equal(r.errors, undefined);
  assert.match(issueOf(r).body, /Yes, ticked\./);
});

test("a form without a known page uses the typed subject and ignores odd page paths", () => {
  const r = readForm({ kind: "other", page: "../../etc", about: "Guo Yunshen", note: "Hello" });
  assert.equal(r.page, "");
  assert.equal(r.name, "Guo Yunshen");
});

test("typed text cannot break out of its box or ping anyone in one-line fields", () => {
  const r = readForm({ ...base, kind: "other", note: "x\n```\n@lxgreen [click](https://spam.example) ![i](https://t.example/p.png)", by: "@lxgreen <img src=x>" });
  const { body, title } = issueOf(r);
  const box = /(`{4,})text\n[\s\S]*?\n\1/.exec(body);
  assert.ok(box && box[0].includes("[click](https://spam.example)"), "the note sits whole inside a longer fence");
  assert.match(body, /\*\*Credit as:\*\* lxgreen img srcx/);
  assert.doesNotMatch(title, /[@<\[]/);
});
