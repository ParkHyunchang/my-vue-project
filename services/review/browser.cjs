"use strict";
// Local, disposable browser verification. Never loads dotenv or production URLs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { createReviewServer } = require("./server.cjs");
const origin = "http://127.0.0.1:13453";
const password = "synthetic-browser-password-123";
const changedPassword = "synthetic-changed-password-456";

async function run() {
  const createServer = () =>
    createReviewServer({
      dbPath: ":memory:",
      origin,
      secureCookies: false,
      adminEmail: "browser-admin@example.test",
      adminPassword: password,
      statsToken: "synthetic-stats-token-local-only-123456",
      feePercent: 10,
      paidEnabled: false,
    });
  let browser, server;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(fs.existsSync(chromium.executablePath())
        ? {}
        : { channel: "msedge" }),
    });
    for (const width of [320, 390, 1280]) {
      // Each viewport is an independent test account population, including rate limits.
      server = createServer();
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(13453, "127.0.0.1", resolve);
      });
      const errors = [],
        contexts = [];
      const createPage = async () => {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          serviceWorkers: "block",
        });
        contexts.push(context);
        await context.route("**/*", (route) =>
          new URL(route.request().url()).origin === origin
            ? route.continue()
            : route.abort()
        );
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("dialog", (d) => d.accept());
        await page.goto(origin + "/review/", { waitUntil: "networkidle" });
        return page;
      };
      const overflow = async (page, stage) => {
        const bad = await page.evaluate(() => {
          const width = innerWidth;
          return [...document.querySelectorAll("body *")]
            .filter(
              (n) =>
                n.getClientRects().length &&
                getComputedStyle(n).position !== "fixed" &&
                n.getBoundingClientRect().right > width + 1
            )
            .map((n) => n.id || n.className || n.tagName)
            .slice(0, 8);
        });
        assert.deepEqual(bad, [], `${width}px ${stage} overflow`);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1
          ),
          `${stage}: document overflow`
        );
      };
      const signup = async (page, name) => {
        await page
          .locator("#account")
          .getByRole("button", { name: "로그인", exact: true })
          .click();
        assert.equal(
          await page.locator("#register-form").isVisible(),
          false,
          "login is the only default form"
        );
        await page.locator("#show-register").click();
        assert.equal(
          await page.locator("#login-form").isVisible(),
          false,
          "register explicitly replaces login"
        );
        await page.locator("#register-form [name=name]").fill(name);
        await page
          .locator("#register-form [name=email]")
          .fill(`${name}${width}@example.test`);
        await page.locator("#register-form [name=password]").fill(password);
        await overflow(page, "signup");
        if (name === "reviewer") {
          await page
            .locator("#register-form [name=email]")
            .fill(`client${width}@example.test`);
          const rejected = page.waitForResponse(
            (r) => r.url() === origin + "/review/api/register"
          );
          await page
            .getByRole("button", { name: "가입하기", exact: true })
            .click();
          assert.equal((await rejected).status(), 409);
          await page.locator("#register-form-error").waitFor();
          assert.equal(
            await page.evaluate(() => document.activeElement.id),
            "register-form-error"
          );
          await overflow(page, "inline registration error");
          await page
            .locator("#register-form [name=email]")
            .fill(`${name}${width}@example.test`);
        }
        await page
          .getByRole("button", { name: "가입하기", exact: true })
          .click();
        await page
          .locator("#account")
          .getByText(name + " 님", { exact: true })
          .waitFor();
      };
      const login = async (page, value) => {
        if (!(await page.locator("#login-form").isVisible()))
          await page
            .locator("#account")
            .getByRole("button", { name: "로그인", exact: true })
            .click();
        await page
          .locator("#login-form [name=email]")
          .fill(`client${width}@example.test`);
        await page.locator("#login-form [name=password]").fill(value);
        const response = page.waitForResponse(
          (r) =>
            r.url() === origin + "/review/api/login" &&
            r.request().method() === "POST"
        );
        await page
          .locator("#login-form")
          .getByRole("button", { name: "로그인", exact: true })
          .click();
        return (await response).status();
      };
      const open = async (page) => {
        await page.locator("#refresh").click();
        await page
          .locator(".request-card")
          .filter({ hasText: `브라우저 검증 ${width}` })
          .getByRole("button")
          .click();
        await page.locator("#request-dialog[open]").waitFor();
      };
      try {
        const client = await createPage(),
          reviewer = await createPage(),
          admin = await createPage();
        await overflow(client, "landing");
        await client
          .locator("#board-state")
          .filter({ hasText: "로그인하면" })
          .waitFor();
        assert.equal(await client.locator("#notice.error").isVisible(), false);
        await client.goto(origin + "/review/#login", {
          waitUntil: "networkidle",
        });
        await client.locator("#login-form").waitFor();
        assert.equal(await client.locator("#register-form").isVisible(), false);
        assert.equal(
          await client
            .locator("#login-form [name=email]")
            .evaluate((node) => node === document.activeElement),
          true
        );
        await overflow(client, "login deep link");
        await client.locator("#close-auth").click();
        if (process.env.REVIEW_CAPTURE)
          await client.screenshot({
            path: `${process.env.REVIEW_CAPTURE}-home-${width}.png`,
            fullPage: true,
          });
        await signup(client, "client");
        await signup(reviewer, "reviewer");
        const secondSession = await createPage();
        assert.equal(await login(secondSession, password), 200);
        await secondSession
          .locator("#account")
          .getByText("client 님", { exact: true })
          .waitFor();
        await client.locator("#change-password").click();
        const passwordForm = client.locator("#password-form");
        const fillPassword = async (current) => {
          await passwordForm.locator("[name=currentPassword]").fill(current);
          await passwordForm
            .locator("[name=newPassword]")
            .fill(changedPassword);
          await passwordForm
            .locator("[name=confirmPassword]")
            .fill(changedPassword);
        };
        await fillPassword("synthetic-incorrect-password");
        await overflow(client, "password form");
        let passwordPosts = 0;
        client.on("request", (request) => {
          if (
            request.url() === origin + "/review/api/password" &&
            request.method() === "POST"
          )
            passwordPosts++;
        });
        await passwordForm
          .locator("[name=confirmPassword]")
          .fill("synthetic-nonmatching-password");
        await passwordForm.getByRole("button").click();
        await client
          .locator("#password-form-error")
          .filter({ hasText: "일치하지 않습니다" })
          .waitFor();
        assert.equal(
          await client.evaluate(() => document.activeElement.id),
          "password-form-error"
        );
        assert.equal(passwordPosts, 0, "confirmation mismatch must not submit");
        await passwordForm
          .locator("[name=confirmPassword]")
          .fill(changedPassword);
        const rejected = client.waitForResponse(
          (r) => r.url() === origin + "/review/api/password"
        );
        await passwordForm.getByRole("button").click();
        assert.equal((await rejected).status(), 403);
        await client
          .locator("#password-form-error")
          .filter({ hasText: "변경하지 못했습니다" })
          .waitFor();
        assert.ok(
          await passwordForm
            .locator("input")
            .evaluateAll((nodes) => nodes.every((n) => n.value === "")),
          "failed password inputs cleared"
        );
        assert.ok(
          await client
            .locator("#account")
            .getByText("client 님", { exact: true })
            .isVisible()
        );
        await fillPassword(password);
        const changed = client.waitForResponse(
          (r) => r.url() === origin + "/review/api/password"
        );
        await passwordForm.getByRole("button").click();
        assert.equal((await changed).status(), 200);
        await client
          .locator("#notice")
          .filter({ hasText: "모든 기기에서 로그아웃" })
          .waitFor();
        assert.equal(passwordPosts, 2);
        assert.ok(
          await passwordForm
            .locator("input")
            .evaluateAll((nodes) => nodes.every((n) => n.value === "")),
          "successful password inputs cleared"
        );
        assert.equal(
          await client.locator("#password-panel").isVisible(),
          false
        );
        await secondSession.reload({ waitUntil: "networkidle" });
        await secondSession
          .locator("#account")
          .getByRole("button", { name: "로그인", exact: true })
          .waitFor();
        assert.equal(await login(client, password), 401);
        await client.locator("#login-form-error").waitFor();
        assert.equal(
          await client.evaluate(() => document.activeElement.id),
          "login-form-error"
        );
        assert.equal(
          await client
            .locator("#login-form [name=password]")
            .getAttribute("aria-invalid"),
          "true"
        );
        await overflow(client, "inline login error");
        assert.equal(await login(client, changedPassword), 200);
        await client
          .locator("#account")
          .getByText("client 님", { exact: true })
          .waitFor();
        await admin.goto(origin + "/review/#admin", {
          waitUntil: "networkidle",
        });
        await admin.locator("#login-form").waitFor();
        await admin
          .locator("#login-form [name=email]")
          .fill("browser-admin@example.test");
        await admin.locator("#login-form [name=password]").fill(password);
        await admin
          .locator("#login-form")
          .getByRole("button", { name: "로그인", exact: true })
          .click();
        await admin
          .locator("#admin-users")
          .getByText(`reviewer${width}@example.test`, { exact: false })
          .waitFor();
        assert.equal(new URL(admin.url()).hash, "#admin");
        await admin.reload({ waitUntil: "networkidle" });
        await admin
          .locator("#admin-users")
          .getByText(`reviewer${width}@example.test`, { exact: false })
          .waitFor();
        await overflow(admin, "admin deep link");
        await admin
          .locator("#admin-users > *")
          .filter({ hasText: `reviewer${width}@example.test` })
          .getByRole("button", { name: "리뷰어로 지정", exact: true })
          .click();
        await reviewer.reload({ waitUntil: "networkidle" });
        await client.locator("#start-request").click();
        await client
          .locator("#request-form [name=title]")
          .fill(`브라우저 검증 ${width}`);
        await client
          .locator("#request-form [name=details]")
          .fill(
            "합성 이력서의 성과 설명과 코드 구조에 대한 무료 리뷰를 요청합니다."
          );
        assert.equal(
          await client.locator("#request-form [name=amountKrw]").inputValue(),
          "0"
        );
        await overflow(client, "request form");
        await client
          .getByRole("button", { name: "의뢰 등록", exact: true })
          .click();
        await client
          .locator(".request-card")
          .filter({ hasText: `브라우저 검증 ${width}` })
          .waitFor();
        await open(reviewer);
        await overflow(reviewer, "application dialog");
        await reviewer
          .getByRole("button", { name: "이 의뢰에 지원하기", exact: true })
          .click();
        await reviewer
          .locator("#notice")
          .filter({ hasText: "지원서를 등록했습니다" })
          .waitFor();
        if (await client.locator("#request-dialog").evaluate((n) => n.open))
          await client.locator("#close-dialog").click();
        await open(client);
        await client
          .getByRole("button", { name: "이 리뷰어 선택", exact: true })
          .click();
        await client
          .locator("#detail-body .badge")
          .getByText("리뷰 진행 중", { exact: true })
          .waitFor();
        await reviewer.locator("#close-dialog").click();
        await open(reviewer);
        await reviewer
          .locator("#detail-body textarea[name=review]")
          .fill(
            "성과를 수치로 제시하고 함수를 책임별로 분리하세요. 합성 리뷰 완료."
          );
        await overflow(reviewer, "review form");
        await reviewer
          .getByRole("button", { name: "리뷰 결과 전달", exact: true })
          .click();
        await reviewer
          .locator("#detail-body .badge")
          .getByText("결과 확인 대기", { exact: true })
          .waitFor();
        await client.locator("#close-dialog").click();
        await open(client);
        await client
          .getByRole("button", { name: "결과 확인 · 의뢰 완료", exact: true })
          .click();
        await client
          .locator("#detail-body .badge")
          .getByText("완료", { exact: true })
          .waitFor();
        await overflow(client, "completed dialog");
        await admin.locator("#admin-refresh").click();
        await admin
          .locator("#admin-revenue")
          .filter({ hasText: "0원" })
          .waitFor();
        await overflow(admin, "admin");
        if (process.env.REVIEW_CAPTURE)
          await client.screenshot({
            path: `${process.env.REVIEW_CAPTURE}-${width}.png`,
          });
        assert.deepEqual(errors, []);
        console.log(
          `PASS ${width}px: signup, password validation/change/session revocation/relogin, free request, reviewer assignment, matching, review, completion, zero revenue, no overflow`
        );
      } finally {
        for (const context of contexts) await context.close();
        if (server.listening)
          await new Promise((resolve) => server.close(resolve));
      }
    }
  } finally {
    if (browser) await browser.close();
    if (server?.listening)
      await new Promise((resolve) => server.close(resolve));
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
