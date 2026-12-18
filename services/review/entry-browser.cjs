"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { chromium } = require("playwright");
const { createReviewServer } = require("./server.cjs");
const { syncEntries } = require("./worker.cjs");
async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "entry-test-"));
  const entryFile = path.join(dir, "entries.json");
  const origin = "http://127.0.0.1:13459";
  const server = createReviewServer({
    origin,
    entryFile,
    dbPath: ":memory:",
    secureCookies: false,
    adminEmail: "admin@example.test",
    adminPassword: "only-local-fake-password",
  });
  let browser;
  try {
    await new Promise((resolve) => server.listen(13459, "127.0.0.1", resolve));
    browser = await chromium.launch(
      fs.existsSync(chromium.executablePath()) ? {} : { channel: "msedge" }
    );
    for (const width of [320, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 810 } });
      page.setDefaultTimeout(10000);
      const ticket = crypto.randomBytes(32).toString("hex");
      const hash = crypto.createHash("sha256").update(ticket).digest("hex");
      const url = origin + "/review/entry.html#" + ticket;
      const requests = [];
      page.on("request", (r) => requests.push(r.url()));
      const pending = page.waitForResponse(
        (r) => r.url().endsWith("/office-entry") && r.status() === 409
      );
      await page.goto(url);
      await pending;
      assert.equal(page.url(), origin + "/review/entry.html");
      await syncEntries(
        { api: "local" },
        async () => [{ hash, expires: Date.now() + 90000, ticket }],
        entryFile
      );
      assert.ok(!fs.readFileSync(entryFile, "utf8").includes(ticket));
      await page.waitForURL(origin + "/review/#admin");
      await page.locator("#admin").waitFor({ state: "visible" });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      );
      const reused = page.waitForResponse(
        (r) => r.url().endsWith("/office-entry") && r.status() === 401
      );
      await page.goto(url);
      await reused;
      await page.getByText(/이미 사용/).waitFor();
      assert.ok(requests.every((r) => !r.includes(ticket)));
      await page.close();
      console.log(
        "PASS",
        width,
        "sync, admin session, fragment cleared, replay rejected"
      );
    }
  } finally {
    if (browser) await browser.close();
    server.close();
    if (fs.existsSync(entryFile)) fs.unlinkSync(entryFile);
    fs.rmdirSync(dir);
  }
}
run().catch((e) => {
  console.error(String(e.stack).replace(/[0-9a-f]{64}/gi, "[redacted]").slice(0,600));
  process.exitCode = 1;
});
