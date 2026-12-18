"use strict";
// Local, disposable browser verification. Never loads dotenv or production URLs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { createReviewServer } = require("./server.cjs");
const origin = "http://127.0.0.1:13453";
const password = "synthetic-browser-password-123";

async function run() {
  const server = createReviewServer({ dbPath: ":memory:", origin, secureCookies: false,
    adminEmail: "browser-admin@example.test", adminPassword: password,
    statsToken: "synthetic-stats-token-local-only-123456", feePercent: 10, paidEnabled: false });
  let browser;
  try {
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(13453, "127.0.0.1", resolve); });
    browser = await chromium.launch({ headless: true, ...(fs.existsSync(chromium.executablePath()) ? {} : { channel: "msedge" }) });
    for (const width of [320, 390, 1280]) {
      const errors = [], contexts = [];
      const createPage = async () => {
        const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
        contexts.push(context);
        await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const page = await context.newPage(); page.setDefaultTimeout(10000);
        page.on("pageerror", e => errors.push(e.message));
        page.on("dialog", d => d.accept());
        await page.goto(origin + "/review/", { waitUntil: "networkidle" });
        return page;
      };
      const overflow = async (page, stage) => {
        const bad = await page.evaluate(() => {
          const width = innerWidth;
          return [...document.querySelectorAll("body *")].filter(n => n.getClientRects().length && getComputedStyle(n).position !== "fixed" && n.getBoundingClientRect().right > width + 1).map(n => n.id || n.className || n.tagName).slice(0, 8);
        });
        assert.deepEqual(bad, [], `${width}px ${stage} overflow`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${stage}: document overflow`);
      };
      const signup = async (page, name) => {
        await page.getByRole("button", { name: "로그인 · 가입", exact: true }).click();
        await page.locator("#register-form [name=name]").fill(name);
        await page.locator("#register-form [name=email]").fill(`${name}${width}@example.test`);
        await page.locator("#register-form [name=password]").fill(password);
        await overflow(page, "signup");
        await page.getByRole("button", { name: "가입하기", exact: true }).click();
        await page.locator("#account").getByText(name + " 님", { exact: true }).waitFor();
      };
      const open = async page => {
        await page.locator("#refresh").click();
        await page.locator(".request-card").filter({ hasText: `브라우저 검증 ${width}` }).getByRole("button").click();
        await page.locator("#request-dialog[open]").waitFor();
      };
      try {
        const client = await createPage(), reviewer = await createPage(), admin = await createPage();
        await overflow(client, "landing");
        await client.locator("#board-state").filter({hasText:"로그인하면"}).waitFor();
        assert.equal(await client.locator("#notice.error").isVisible(),false);
        if(process.env.REVIEW_CAPTURE)await client.screenshot({ path: `${process.env.REVIEW_CAPTURE}-home-${width}.png`, fullPage: true });
        await signup(client, "client"); await signup(reviewer, "reviewer");
        await admin.getByRole("button", { name: "로그인 · 가입", exact: true }).click();
        await admin.locator("#login-form [name=email]").fill("browser-admin@example.test");
        await admin.locator("#login-form [name=password]").fill(password);
        await admin.locator("#login-form").getByRole("button", { name: "로그인", exact: true }).click();
        await admin.locator("#admin-refresh").click();
        await admin.locator("#admin-users > *").filter({ hasText: `reviewer${width}@example.test` }).getByRole("button", { name: "리뷰어로 지정", exact: true }).click();
        await reviewer.reload({ waitUntil: "networkidle" });
        await client.locator("#start-request").click();
        await client.locator("#request-form [name=title]").fill(`브라우저 검증 ${width}`);
        await client.locator("#request-form [name=details]").fill("합성 이력서의 성과 설명과 코드 구조에 대한 무료 리뷰를 요청합니다.");
        assert.equal(await client.locator("#request-form [name=amountKrw]").inputValue(), "0");
        await overflow(client, "request form");
        await client.getByRole("button", { name: "의뢰 등록", exact: true }).click();
        await client.locator(".request-card").filter({ hasText: `브라우저 검증 ${width}` }).waitFor();
        await open(reviewer);
        await overflow(reviewer, "application dialog");
        await reviewer.getByRole("button", { name: "이 의뢰에 지원하기", exact: true }).click();
        await reviewer.locator("#notice").filter({ hasText: "지원서를 등록했습니다" }).waitFor();
        if(await client.locator("#request-dialog").evaluate(n => n.open)) await client.locator("#close-dialog").click();
        await open(client);
        await client.getByRole("button", { name: "이 리뷰어 선택", exact: true }).click();
        await client.locator("#detail-body .badge").getByText("리뷰 진행 중", { exact: true }).waitFor();
        await reviewer.locator("#close-dialog").click(); await open(reviewer);
        await reviewer.locator("#detail-body textarea[name=review]").fill("성과를 수치로 제시하고 함수를 책임별로 분리하세요. 합성 리뷰 완료.");
        await overflow(reviewer, "review form");
        await reviewer.getByRole("button", { name: "리뷰 결과 전달", exact: true }).click();
        await reviewer.locator("#detail-body .badge").getByText("결과 확인 대기", { exact: true }).waitFor();
        await client.locator("#close-dialog").click(); await open(client);
        await client.getByRole("button", { name: "결과 확인 · 의뢰 완료", exact: true }).click();
        await client.locator("#detail-body .badge").getByText("완료", { exact: true }).waitFor();
        await overflow(client, "completed dialog");
        await admin.locator("#admin-refresh").click();
        await admin.locator("#admin-revenue").filter({ hasText: "0원" }).waitFor();
        await overflow(admin, "admin");
        if(process.env.REVIEW_CAPTURE)await client.screenshot({ path: `${process.env.REVIEW_CAPTURE}-${width}.png` });
        assert.deepEqual(errors, []);
        console.log(`PASS ${width}px: signup, free request, reviewer assignment, matching, review, completion, zero revenue, no overflow`);
      } finally { for(const context of contexts)await context.close(); }
    }
  } finally {
    if(browser)await browser.close();
    if(server.listening)await new Promise(resolve => server.close(resolve));
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
