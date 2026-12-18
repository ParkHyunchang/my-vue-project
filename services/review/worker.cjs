"use strict";
// Only a prebuilt review-market image can be promoted. No task text is executed.
const fs = require("node:fs");
const { buildRunner } = require("./build-worker.cjs");
const { execFileSync } = require("node:child_process");
const { setTimeout: sleep } = require("node:timers/promises");
function settings(env) {
  const origin = env.REVIEW_ORIGIN;
  const office = env.COMPANY_ORIGIN;
  for (const address of [origin, office]) {
    const url = new URL(address);
    if (url.protocol !== "https:" || address !== url.origin)
      throw Error("HTTPS origin required");
  }
  if (
    origin === office ||
    !/^[a-f0-9]{40}$/.test(env.REVIEW_COMMIT) ||
    !(env.COMPANY_WORKER_TOKEN?.length >= 32) ||
    !(env.REVIEW_STATS_TOKEN?.length >= 32) ||
    env.COMPANY_WORKER_TOKEN === env.REVIEW_STATS_TOKEN
  )
    throw Error("Missing independent configuration");
  return {
    siteUrl: origin + "/review/",
    api: office + "/api/company-worker",
    commitSha: env.REVIEW_COMMIT,
    upgradeFrom: "3c343d632b0be4812704c3994e57e6dcf09ac339",
    token: env.COMPANY_WORKER_TOKEN,
    stats: env.REVIEW_STATS_TOKEN,
    localStats: env.REVIEW_LOCAL_STATS === "true",
    buildsDir: env.REVIEW_BUILDS_DIR || "/gate/builds",
  };
}
async function request(url, token, body) {
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw Error("HTTP " + res.status);
  if (res.status === 204) return null;
  return res.headers.get("content-type")?.includes("application/json")
    ? res.json()
    : res.text();
}
const gate = "/gate/active";
function activate(value) {
  fs.writeFileSync(gate + ".next", value, { mode: 0o644 });
  fs.renameSync(gate + ".next", gate);
}
function verify() {
  for (const args of [
    ["--check", "app.js"],
    ["--test", "server.test.cjs"],
  ])
    execFileSync(process.execPath, args, {
      cwd: __dirname,
      env: { NODE_ENV: "test" },
      timeout: 90000,
      stdio: "ignore",
    });
}
function runner(
  config,
  { call = request, publish = activate, test = verify } = {}
) {
  const { api, token, siteUrl, stats, commitSha } = config;
  const progress = (task, status, summary, evidence = {}) => {
    if (!Number.isSafeInteger(task.taskId) || task.taskId <= 0 || !task.lease)
      throw Error("Invalid job");
    return call(api + "/tasks/" + task.taskId + "/progress", token, {
      lease: task.lease,
      status,
      summary,
      ...evidence,
    });
  };
  async function probe(open) {
    const info = await call(siteUrl + "health");
    if (
      info?.ok !== true ||
      info.commitSha !== commitSha ||
      info.configured !== true ||
      info.published !== open
    )
      throw Error("Unverified release");
    if (open) {
      const html = await call(siteUrl);
      if (
        typeof html !== "string" ||
        !html.includes("app.js") ||
        !html.includes("style.css")
      )
        throw Error("Incomplete site");
      const session = await call(siteUrl + "api/session");
      if (!session?.configured || session.user !== null)
        throw Error("Invalid session");
    }
  }
  async function deploy() {
    await probe(false); // No claim before DNS, TLS, image and administrator bootstrap are ready.
    const task = await call(api + "/claim", token, {});
    if (!task) return;
    let opened = false;
    try {
      await progress(
        task,
        "TESTING",
        "격리된 DB에서 서비스 기능과 접근 권한을 검증합니다.",
        { commitSha }
      );
      test();
      await progress(
        task,
        "DEPLOYING",
        "검증한 버전을 공개하고 HTTPS 접속을 확인합니다.",
        {
          commitSha,
          testSummary: "서버 자동 테스트와 화면 스크립트 문법 검사 통과",
        }
      );
      publish(commitSha);
      opened = true;
      await probe(true);
    } catch {
      if (opened) publish("");
      await progress(
        task,
        "FAILED",
        opened ? "외부 검증 실패로 비공개 복구" : "테스트 또는 배포 준비 실패"
      );
      return;
    }
    // An ambiguous acknowledgement must not roll back a successful public probe.
    for (let i = 0; i < 3; i++) {
      try {
        return await progress(
          task,
          "LIVE",
          "NAS에서 HTTPS 접속과 로그인 상태 API 확인 완료",
          { commitSha, siteUrl, health: "OK" }
        );
      } catch {
        if (i === 2) throw Error("Please reconcile the published release");
        await sleep(1500);
      }
    }
  }
  async function monitor(job) {
    const upgraded =
      config.upgradeFrom &&
      job.commitSha === config.upgradeFrom &&
      job.commitSha !== commitSha;
    if (job.siteUrl !== siteUrl || (!upgraded && job.commitSha !== commitSha))
      return progress(job, "LIVE", "실행 버전 또는 접속 주소가 다릅니다.", {
        health: "ERROR",
      });
    let evidence = { health: "OK" },
      message = "NAS에서 HTTPS 화면과 세션 API 정상 확인";
    try {
      await probe(true);
    } catch {
      return progress(
        job,
        "LIVE",
        "서비스 응답 또는 배포 버전 오류 · 운영 확인 필요",
        { health: "ERROR" }
      );
    }
    try {
      const data = await call(
        config.localStats
          ? "http://127.0.0.1:3310/review/internal/stats"
          : "http://market:3300/review/internal/stats",
        stats
      );
      if (!Number.isSafeInteger(data?.revenueKrw) || data.revenueKrw < 0)
        throw Error();
      evidence.revenueKrw = data.revenueKrw;
    } catch {
      message += " · 수수료 최신 집계 실패";
    }
    if (upgraded) {
      Object.assign(evidence, {
        commitSha,
        testSummary: "서버·도구 검증 및 모바일·PC 화면 테스트 통과",
      });
    }
    return progress(job, "LIVE", message, evidence);
  }
  return async function tick() {
    const jobs = await call(api + "/live", token);
    if (!Array.isArray(jobs)) throw Error("Invalid queue");
    if (jobs.length === 0) {
      await deploy();
      return 30000;
    }
    for (const job of jobs) await monitor(job);
    return 300000;
  };
}
async function syncEntries(
  config,
  call = request,
  file = "/gate/entries.json"
) {
  const rows = await call(config.api + "/review-entries", config.token);
  const now = Date.now();
  if (
    !Array.isArray(rows) ||
    rows.length > 5 ||
    rows.some(
      (row) =>
        !/^[0-9a-f]{64}$/.test(row?.hash) ||
        !Number.isSafeInteger(row.expires) ||
        row.expires > now + 90000
    )
  )
    throw Error("Invalid entry list");
  const body = JSON.stringify(
    rows
      .filter((r) => r.expires > now)
      .map(({ hash, expires }) => ({ hash, expires }))
  );
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === body) return;
  fs.writeFileSync(file + ".next", body, { mode: 0o600 });
  fs.renameSync(file + ".next", file);
}
module.exports = { runner, settings, syncEntries };
if (require.main === module) {
  const config = settings(process.env);
  const tick = runner(config);
  (async () => {
    for (;;) {
      try {
        await syncEntries(config);
      } catch {
        console.error("Administrator entry synchronization unavailable.");
      }
      await sleep(10000);
    }
  })();
  const buildTick = buildRunner(config, { call: request });
  (async () => {
    for (;;) {
      try {
        await buildTick();
      } catch {
        console.error("Tool release check unavailable.");
      }
      await sleep(20000);
    }
  })();
  (async () => {
    for (;;) {
      try {
        await sleep(await tick());
      } catch {
        console.error(
          "Review release unavailable. Check configuration, queue and TLS."
        );
        await sleep(60000);
      }
    }
  })();
}
