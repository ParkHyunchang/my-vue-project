"use strict";
const { store, validate, digest } = require("./build-store.cjs");
function buildRunner(
  config,
  {
    call,
    files = store(config.buildsDir),
    now = Date.now,
    pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}
) {
  const checked = new Map();
  async function report(job, status, code) {
    return call(
      config.api + "/builds/" + job.taskId + "/result",
      config.token,
      { sha256: job.sha256, status, code }
    );
  }
  async function probe(job) {
    let html;
    try {
      html = await call(config.siteUrl + job.target + "/" + job.taskId + "/");
    } catch {
      await pause(500);
      try {
        html = await call(config.siteUrl + job.target + "/" + job.taskId + "/");
      } catch {
        throw Object.assign(Error("Public check failed"), { code: "HTTP" });
      }
    }
    if (typeof html !== "string" || digest(html) !== job.sha256) {
      await pause(500);
      try {
        html = await call(config.siteUrl + job.target + "/" + job.taskId + "/");
      } catch {
        throw Object.assign(Error("Public check failed"), { code: "HTTP" });
      }
      if (typeof html !== "string" || digest(html) !== job.sha256)
        throw Object.assign(Error("Public body differs"), { code: "HASH" });
    }
    validate({ ...job, html });
  }
  return async function tick() {
    const jobs = await call(config.api + "/builds", config.token);
    if (!Array.isArray(jobs) || jobs.length > 1000)
      throw Error("Invalid build queue");
    for (const job of jobs) {
      if (
        !Number.isSafeInteger(job?.taskId) ||
        job.taskId < 1 ||
        !["apps", "tools"].includes(job.target) ||
        !/^([a-f0-9]{64})$/.test(job.sha256 || "")
      )
        continue;
      let outcome;
      try {
        validate(job);
        if (job.status === "STOPPED") {
          files.remove(job.target, job.taskId);
          checked.delete(job.taskId);
          try {
            await report(job, "OK", "PASS");
          } catch {
            /* Retry on the next poll without blocking other tools. */
          }
          continue;
        }
        const key = job.sha256 + ":" + job.status;
        const recent = checked.get(job.taskId);
        if (
          job.status === "LIVE" &&
          recent?.key === key &&
          now() - recent.at < 300000
        )
          continue;
        let existing;
        try {
          existing = files.read(job.target, job.taskId);
        } catch {
          existing = null;
        }
        if (job.status === "LIVE") {
          if (!existing || existing.sha256 !== job.sha256) {
            try {
              files.publish(job);
            } catch {
              throw Object.assign(Error("Storage restore failed"), {
                code: "STORAGE",
              });
            }
          }
          await probe(job);
          outcome = { status: "OK", code: "PASS" };
        } else {
          let previous = null,
            published = false;
          try {
            previous = files.publish(job);
            published = true;
            await probe(job);
            outcome = { status: "OK", code: "PASS" };
          } catch (error) {
            if (published) {
              try {
                files.restore(job.target, job.taskId, previous);
                outcome = {
                  status: previous ? "ROLLED_BACK" : "ERROR",
                  code: error.code || "HTTP",
                };
              } catch {
                outcome = { status: "ERROR", code: "STORAGE" };
              }
            } else outcome = { status: "ERROR", code: error.code || "STORAGE" };
          }
        }
      } catch (error) {
        outcome = {
          status: "ERROR",
          code: ["HASH", "FUNCTION", "HTTP", "STORAGE"].includes(error.code)
            ? error.code
            : "STORAGE",
        };
      }
      // Reporting failures must never undo a successful verified artifact.
      try {
        await report(job, outcome.status, outcome.code);
      } catch {
        continue;
      }
      checked.set(job.taskId, {
        key: job.sha256 + ":" + job.status,
        at: now(),
      });
    }
    return 20000;
  };
}
module.exports = { buildRunner };
