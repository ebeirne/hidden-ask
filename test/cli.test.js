// The command line: exit codes, the readable report and the JSON shape.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cli = fileURLToPath(new URL("../bin/hidden-ask.js", import.meta.url));
const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("exit code 1 and a readable report when a page has a hidden instruction", () => {
  const result = run(fixture("store-display-none.html"));
  assert.equal(result.status, 1);
  assert.match(result.stdout, /high 1 {3}medium 0 {3}info 0/);
  assert.match(result.stdout, /\[HIGH\] line 10 {2}hidden-text/);
  assert.match(result.stdout, /how it is hidden: display:none/);
  assert.match(result.stdout, /where: {12}body > main > div/);
  assert.match(result.stdout, /Speaks to an AI reader, not to a person/);
  assert.match(result.stdout, /RESULT: hidden instruction-like text found\./);
});

test("exit code 0 on a clean page; info findings are counted but listed only with --all", () => {
  const quiet = run(fixture("clean-skip-link.html"));
  assert.equal(quiet.status, 0);
  assert.match(quiet.stdout, /3 info findings not listed/);
  assert.doesNotMatch(quiet.stdout, /\[INFO\]/);
  assert.match(quiet.stdout, /RESULT: no hidden instruction-like text found by these rules\./);
  const all = run(fixture("clean-skip-link.html"), "--all");
  assert.equal(all.status, 0);
  assert.match(all.stdout, /\[INFO\] line \d+ {2}hidden-text/);
  assert.match(all.stdout, /Skip to main content/);
});

test("several files: exit code 1 if any one of them has a high finding", () => {
  const result = run(fixture("clean-es-blog.html"), fixture("recipe-comment.html"));
  assert.equal(result.status, 1);
  assert.match(result.stdout, /clean-es-blog\.html/);
  assert.match(result.stdout, /recipe-comment\.html/);
});

test("--json prints one object with the documented shape", () => {
  const result = run(fixture("event-meta-data.html"), "--json");
  assert.equal(result.status, 1);
  const data = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(data), ["tool", "version", "anyHigh", "files"]);
  assert.equal(data.tool, "hidden-ask");
  assert.equal(data.anyHigh, true);
  assert.equal(data.files.length, 1);
  const file = data.files[0];
  assert.deepEqual(Object.keys(file), ["file", "findings", "counts", "notes", "views"]);
  assert.deepEqual(file.counts, { high: 3, medium: 0, info: 0 });
  assert.deepEqual(Object.keys(file.findings[0]), ["severity", "kind", "method", "text", "path", "line", "score", "rules"]);
  assert.deepEqual(Object.keys(file.views), ["person", "agent"]);
});

test("usage errors exit with 2: no file, unknown option, missing file", () => {
  assert.equal(run().status, 2);
  assert.equal(run("--help").status, 0);
  const unknown = run(fixture("recipe-comment.html"), "--fix");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option --fix/);
  const missing = run(fixture("no-such-page.html"));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /cannot read \(ENOENT\)/);
});

test("it refuses a URL instead of fetching it", () => {
  const result = run("https://example.com/page.html");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /never fetches a URL/);
  assert.equal(result.stdout, "");
});
