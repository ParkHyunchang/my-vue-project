"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { validate, store, digest } = require("./build-store.cjs");
const { buildRunner } = require("./build-worker.cjs");
const { createReviewServer } = require("./server.cjs");
function build(extra = {}) {
  const spec = {
    kind: "text",
    items: ["trim", "upper"],
    cases: [
      [" a ", "A"],
      ["bb", "BB"],
    ],
  };
  const html =
    '<!doctype html><html><title>Tool</title><main id="app"><h1>Tool</h1><form id="tool"><input id="input"><output id="result"></output></form></main><script id="spec" type="application/json">' +
    JSON.stringify(spec) +
    "</script><script>\n// COMPUTE_START\n" +
    require("./build-compute.cjs").compute.toString() +
    '\n// COMPUTE_END\ndocument.querySelector("form").onsubmit=e=>{e.preventDefault();document.querySelector("output").textContent="ok"}</script></html>';
  return {
    taskId: 7,
    target: "tools",
    status: "DEPLOYING",
    title: "Tool",
    html,
    sha256: digest(html),
    ...extra,
  };
}
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-builds-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, files: store(dir) };
}
test("validates bounded artifacts, safe identifiers, hash, markers and script syntax without running them", () => {
  assert.equal(validate(build()).taskId, 7);
  for (const extra of [
    { taskId: "../x" },
    { target: "../x" },
    { sha256: "0".repeat(64) },
    { html: "x" },
  ])
    assert.throws(() => validate(build(extra)));
  const html = build().html.replace(
    'document.querySelector("form")',
    "this is invalid syntax"
  );
  assert.throws(
    () => validate(build({ html, sha256: digest(html) })),
    (e) => e.code === "FUNCTION"
  );
  const external = build().html.replace(
    "<script>",
    '<script src="https://evil.test/">'
  );
  assert.throws(() =>
    validate(build({ html: external, sha256: digest(external) }))
  );
});
test("atomic deployment, public mismatch rollback, acknowledgment failure preserves release and STOPPED removes", async (t) => {
  const { files } = fixture(t);
  let job = build();
  const results = [];
  let bad = false,
    ackFail = false;
  const config = {
    api: "https://office.test/api/company-worker",
    token: "secret",
    siteUrl: "https://review.test/review/",
  };
  const tick = buildRunner(config, {
    files,
    pause: async () => {},
    async call(url, token, body) {
      if (url.endsWith("/builds")) return [job];
      if (url.endsWith("/result")) {
        results.push(body);
        if (ackFail) throw Error();
        return {};
      }
      assert.equal(token, undefined);
      return bad ? "wrong" : files.read(job.target, job.taskId).html;
    },
  });
  await tick();
  assert.equal(results.at(-1).status, "OK");
  const previous = files.read("tools", 7);
  const html = job.html.replace("<h1>Tool", "<h1>Updated");
  job = build({ html, sha256: digest(html) });
  bad = true;
  await tick();
  assert.equal(results.at(-1).status, "ROLLED_BACK");
  assert.equal(files.read("tools", 7).sha256, previous.sha256);
  bad = false;
  ackFail = true;
  await tick();
  assert.equal(files.read("tools", 7).sha256, job.sha256);
  ackFail = false;
  job = { ...job, status: "STOPPED" };
  await tick();
  assert.equal(files.read("tools", 7), null);
});
test("LIVE checks run every five minutes, repair damaged files, retry HTTP, and preserve omitted tasks", async (t) => {
  const { files, dir } = fixture(t);
  let job = build({ status: "LIVE" }),
    clock = 0;
  files.publish(job);
  let probes = 0,
    once = true;
  const reports = [];
  const tick = buildRunner(
    {
      api: "https://office/api",
      siteUrl: "https://review/review/",
      token: "token",
    },
    {
      files,
      now: () => clock,
      pause: async () => {},
      async call(url, token, body) {
        if (url.endsWith("/builds")) return [job];
        if (body) {
          reports.push(body);
          return {};
        }
        probes++;
        if (once) {
          once = false;
          throw Error();
        }
        return job.html;
      },
    }
  );
  await tick();
  assert.equal(probes, 2);
  await tick();
  assert.equal(probes, 2);
  fs.writeFileSync(path.join(dir, "tools-7.json"), "broken");
  clock = 300001;
  await tick();
  assert.equal(files.read("tools", 7).sha256, job.sha256);
  assert.equal(reports.at(-1).status, "OK");
  const empty = buildRunner(
    { api: "https://office/api" },
    { files, call: async () => [] }
  );
  await empty();
  assert.notEqual(files.read("tools", 7), null);
});
test("public tool documents use opaque sandbox, safe catalog and no shared session API", async (t) => {
  const { files, dir } = fixture(t);
  files.publish(build({ title: "<img src=x onerror=alert(1)>" }));
  const server = createReviewServer({
    dbPath: ":memory:",
    buildsDir: dir,
    adminEmail: "",
    adminPassword: "",
    gateFile: path.join(dir, "gate"),
    commit: "test-release",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = "http://127.0.0.1:" + server.address().port;
  assert.equal((await fetch(base + "/review/tools/7/")).status, 503);
  assert.equal((await fetch(base + "/review/tools/")).status, 503);
  files.publish(
    build({ target: "apps", taskId: 8, title: "INDEPENDENT-ONLY" })
  );
  assert.equal((await fetch(base + "/review/apps/8/")).status, 200);
  fs.writeFileSync(path.join(dir, "gate"), "test-release");
  const response = await fetch(base + "/review/tools/7/");
  assert.equal(response.status, 200);
  const csp = response.headers.get("content-security-policy");
  assert.match(csp, /sandbox allow-scripts;/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.match(csp, /connect-src 'none'/);
  assert.equal(digest(await response.text()), build().sha256);
  const catalog = await (await fetch(base + "/review/tools/")).text();
  assert.match(catalog, /&lt;img/);
  assert.doesNotMatch(catalog, /INDEPENDENT-ONLY/);
  assert.doesNotMatch(catalog, /<img/);
  assert.equal((await fetch(base + "/review/tools/8/")).status, 404);
  assert.equal((await fetch(base + "/review/api/session")).status, 200);
});

test("independently recomputes every declared case and rejects mismatched browser computation", () => {
  const original = build();
  const bad = original.html.replace('["bb","BB"]', '["bb","wrong"]');
  assert.throws(
    () => validate({ ...original, html: bad, sha256: digest(bad) }),
    (e) => e.code === "FUNCTION"
  );
  const changed = original.html.replace(
    "return input.filter(Boolean).length",
    "return 123"
  );
  assert.throws(
    () => validate({ ...original, html: changed, sha256: digest(changed) }),
    (e) => e.code === "FUNCTION"
  );
  const crlf = original.html.replace(/\n/g, "\r\n");
  assert.equal(
    validate({ ...original, html: crlf, sha256: digest(crlf) }).taskId,
    7
  );
});

test("read-only market handles a not-yet-created shared build directory without writing", async (t) => {
  const { dir } = fixture(t);
  const missing = path.join(dir, "not-created");
  const server = createReviewServer({
    dbPath: ":memory:",
    buildsDir: missing,
    adminEmail: "",
    adminPassword: "",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = "http://127.0.0.1:" + server.address().port;
  const catalog = await fetch(base + "/review/tools/");
  assert.equal(catalog.status, 200);
  assert.match(await catalog.text(), /공개된 도구가 아직 없습니다/);
  assert.equal((await fetch(base + "/review/apps/1/")).status, 404);
  assert.equal((await fetch(base + "/review/tools/1/")).status, 404);
  assert.equal(fs.existsSync(missing), false);
});
test("transient old HTTPS body is retried and STOPPED without an artifact hash is ignored", async (t) => {
  const { files } = fixture(t);
  const job = build();
  let probes = 0;
  const results = [];
  const tick = buildRunner(
    { api: "https://office/api", siteUrl: "https://review/review/" },
    {
      files,
      pause: async () => {},
      async call(url, token, body) {
        if (url.endsWith("/builds"))
          return [
            {
              taskId: 8,
              target: "tools",
              status: "STOPPED",
              title: null,
              sha256: null,
            },
            job,
          ];
        if (body) {
          results.push(body);
          return {};
        }
        return ++probes === 1 ? "old response" : job.html;
      },
    }
  );
  await tick();
  assert.equal(probes, 2);
  assert.equal(results.length, 1);
  assert.equal(results[0].status, "OK");
  assert.equal(files.read("tools", 7).sha256, job.sha256);
});
