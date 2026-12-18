"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { runner, settings } = require("./worker.cjs");
const env = {
  COMPANY_ORIGIN: "https://office.test",
  REVIEW_ORIGIN: "https://review.test",
  REVIEW_COMMIT: "1".repeat(40),
  COMPANY_WORKER_TOKEN: "a".repeat(32),
  REVIEW_STATS_TOKEN: "b".repeat(32),
};
const config = settings(env);
function fixture({
  from = config.commitSha,
  localStats = false,
  live = false,
  valid = true,
  failTest = false,
  failPublic = false,
} = {}) {
  const progress = [],
    writes = [];
  const job = {
    taskId: 42,
    lease: "opaque",
    siteUrl: config.siteUrl,
    commitSha: from,
  };
  const tick = runner({ ...config, localStats }, {
    publish(v) {
      writes.push(v);
    },
    test() {
      if (failTest) throw Error();
    },
    async call(url, token, body) {
      if (url.startsWith(config.api)) {
        assert.equal(token, config.token);
        if (url.endsWith("/live")) return live ? [job] : [];
        if (url.endsWith("/claim")) return job;
        assert.equal(body.lease, job.lease);
        progress.push(body);
        return {};
      }
      if (url === (localStats ? "http://127.0.0.1:3310/review/internal/stats" : "http://market:3300/review/internal/stats")) {
        assert.equal(token, config.stats);
        return { revenueKrw: 0 };
      }
      assert.equal(token, undefined);
      if (url.endsWith("health"))
        return {
          ok: true,
          configured: valid,
          commitSha: config.commitSha,
          published: live || !!writes.at(-1),
        };
      if (url.endsWith("session")) return { configured: true, user: null };
      return failPublic ? "wrong page" : "app.js style.css";
    },
  });
  return { tick, progress, writes };
}
test("HTTPS and independent credentials required", () => {
  for (const change of [
    { REVIEW_ORIGIN: "http://x" },
    { COMPANY_WORKER_TOKEN: env.REVIEW_STATS_TOKEN },
    { REVIEW_COMMIT: "main" },
  ])
    assert.throws(() => settings({ ...env, ...change }));
});
test("unconfigured target stays private before claim", async () => {
  const f = fixture({ valid: false });
  await assert.rejects(f.tick);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.progress, []);
});
test("publishes only the tested commit and verifies the public endpoint", async () => {
  const f = fixture();
  await f.tick();
  assert.deepEqual(
    f.progress.map((p) => p.status),
    ["TESTING", "DEPLOYING", "LIVE"]
  );
  assert.deepEqual(f.writes, [config.commitSha]);
});
test("failed validation blocks opening and failed public checks close the gate", async () => {
  for (const failTest of [true, false]) {
    const f = fixture({ failTest, failPublic: true });
    await f.tick();
    assert.deepEqual(f.writes, failTest ? [] : [config.commitSha, ""]);
    assert.equal(f.progress.at(-1).status, "FAILED");
  }
});
test("monitor reports zero and never deploys", async () => {
  const f = fixture({ live: true });
  assert.equal(await f.tick(), 300000);
  assert.equal(f.progress.at(-1).revenueKrw, 0);
  assert.deepEqual(f.writes, []);
});
test("only the pinned live pilot may advance after public checks", async () => {
  for (const [from,failPublic,ok] of [[config.upgradeFrom,false,true],[config.upgradeFrom,true,false],["b".repeat(40),false,false]]) {
    const f=fixture({live:true,from,failPublic});
    await f.tick();
    assert.equal(f.progress[0].commitSha,ok?config.commitSha:undefined);
    assert.equal(f.progress[0].health,ok?"OK":"ERROR");
  }
});
test("NAS loopback statistics use only the private port", async () => {
  const f = fixture({ live: true, localStats: true });
  await f.tick();
  assert.equal(f.progress.at(-1).revenueKrw, 0);
  assert.deepEqual(f.writes, []);
});
test("failed public probe does not invent revenue", async () => {
  const f = fixture({ live: true, failPublic: true });
  await f.tick();
  assert.equal(f.progress[0].health, "ERROR");
  assert.equal(f.progress[0].revenueKrw, undefined);
});
