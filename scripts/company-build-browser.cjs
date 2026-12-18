"use strict";
// Disposable browser-only fixtures: no server, credentials, production APIs or AI calls.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const origin = "https://company-build.test";
const template = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../my-vue-project_backend/src/main/resources/company/tool.html"
  ),
  "utf8"
);
const server = fs.readFileSync(
  path.resolve(__dirname, "../services/review/server.cjs"),
  "utf8"
);
const csp =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
assert.ok(
  server.includes(csp),
  "Generated-tool CSP changed: update fixture to the real server contract"
);
const fixtures = [
  {
    kind: "calculator",
    title: "한 사람당 비용 계산",
    description: "총비용을 참여 인원으로 나누어 한 사람당 부담액을 확인합니다.",
    resultLabel: "1인 비용",
    items: ["전체 비용 (원)", "참여 인원"],
    formula: ["/", "v0", "v1"],
    cases: [
      [[12000, 3], 4000],
      [[100, 4], 25],
    ],
  },
  {
    kind: "text",
    title: "텍스트 중복 정리",
    description: "입력한 줄의 중복을 제거하고 순서대로 정렬합니다.",
    resultLabel: "정리된 결과",
    items: ["trim", "unique", "sort"],
    cases: [
      ["b\na\na", "a\nb"],
      ["", ""],
    ],
  },
  {
    kind: "checklist",
    title: "공개 전 확인 체크리스트",
    description:
      "실제로 확인한 항목만 선택하세요. 긴 한글 항목도 모바일에서 읽을 수 있어야 합니다.",
    resultLabel: "확인한 항목",
    items: [
      "실제 사용자 흐름을 모바일과 데스크톱에서 확인했습니다",
      "개인정보와 비밀번호가 공개되지 않는지 확인했습니다",
      "오류가 발생했을 때 복구할 방법을 확인했습니다",
    ],
    cases: [
      [[false, false, false], 0],
      [[true, false, true], 2],
    ],
  },
  {
    kind: "search",
    title: "개발 용어 찾아보기",
    description: "제목이나 설명에 포함된 단어로 등록된 정보를 검색하세요.",
    resultLabel: "검색 결과",
    items: [
      [
        "접근성",
        "키보드와 보조 기술을 사용해 화면을 이용할 수 있는지 확인합니다.",
      ],
      ["API", "서비스 사이에서 데이터를 주고받는 인터페이스입니다."],
      [
        "모바일 화면",
        "좁은 화면에서도 긴 한글 설명과 입력 항목을 확인할 수 있도록 구성합니다.",
      ],
    ],
    cases: [
      ["api", 1],
      ["없는단어", 0],
    ],
  },
];
function render(spec) {
  const title = spec.title
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const json = JSON.stringify(spec)
    .replaceAll("&", "\\u0026")
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e");
  return template.replaceAll("{{TITLE}}", title).replace("{{SPEC}}", json);
}
async function overflow(page, label) {
  const violations = await page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter(
        (node) =>
          node.getClientRects().length &&
          (node.getBoundingClientRect().right > innerWidth + 1 ||
            node.getBoundingClientRect().left < -1)
      )
      .map((node) => node.id || node.tagName)
      .slice(0, 12)
  );
  assert.deepEqual(violations, [], label + " element overflow");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1
    ),
    label + " document overflow"
  );
  const heights = await page
    .locator("button")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height)
    );
  assert.ok(
    heights.every((height) => height >= 44),
    label + " buttons at least 44px"
  );
}
async function result(page, expected) {
  try {
    await page.waitForFunction(
      (value) => document.getElementById("result").textContent === value,
      expected
    );
  } catch {
    throw new Error(
      `Expected result ${JSON.stringify(expected)}; actual ${JSON.stringify(
        await page.locator("#result").textContent()
      )}; formValid=${await page
        .locator("#tool")
        .evaluate((form) => form.checkValidity())}`
    );
  }
}
async function testTool(page, spec) {
  const fields = page.locator("#inputs input");
  if (spec.kind === "calculator") {
    assert.equal(await page.locator("#result").textContent(), "—");
    await fields.nth(0).fill("12000");
    await fields.nth(1).fill("3");
    await page.getByRole("button", { name: "결과 보기" }).click();
    await result(page, "4,000");
    await fields.nth(0).fill("-7.5");
    await fields.nth(1).fill("2");
    await fields.nth(1).press("Enter");
    await result(page, "-3.75");
    await fields.nth(1).fill("0");
    await page.getByRole("button", { name: "결과 보기" }).click();
    await page
      .locator("#result")
      .filter({ hasText: "계산할 수 없습니다" })
      .waitFor();
    await page.getByRole("button", { name: "초기화" }).click();
    await result(page, "—");
    assert.equal(await fields.nth(0).inputValue(), "");
    assert.equal(
      await page.locator("#tool").evaluate((form) => form.checkValidity()),
      false
    );
    await page.getByRole("button", { name: "결과 보기" }).click();
    await result(page, "입력값을 확인하세요.");
  } else if (spec.kind === "text") {
    const input = page.locator("textarea");
    await input.fill(" beta\nalpha\nalpha ");
    await result(page, "alpha\nbeta");
    await input.fill('<img src=x onerror="alert(1)">');
    await result(page, '<img src=x onerror="alert(1)">');
    assert.equal(await page.locator("#result img").count(), 0);
    await input.fill("긴문장".repeat(300));
    await result(page, "긴문장".repeat(300));
    await overflow(page, "long text");
    await page.getByRole("button", { name: "초기화" }).click();
    await result(page, "—");
    assert.equal(await input.inputValue(), "");
  } else if (spec.kind === "checklist") {
    await result(page, "0 / 3");
    await fields.nth(0).check();
    await fields.nth(2).check();
    await result(page, "2 / 3");
    await fields.nth(0).uncheck();
    await result(page, "1 / 3");
    await page.getByRole("button", { name: "초기화" }).click();
    await result(page, "0 / 3");
    const widths = await fields.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().width)
    );
    assert.ok(
      widths.every((width) => width >= 16),
      "checkboxes remain visible: " + JSON.stringify(widths)
    );
  } else {
    await result(page, "3건");
    assert.equal(await page.locator("#matches article").count(), 3);
    await fields.fill(" api ");
    await result(page, "1건");
    assert.equal(
      await page.locator("#matches article strong").textContent(),
      "API"
    );
    await fields.fill("없는단어");
    await result(page, "0건");
    assert.equal(await page.locator("#matches article").count(), 0);
    await page.getByRole("button", { name: "초기화" }).click();
    await result(page, "3건");
  }
}
async function run() {
  const browser = await chromium.launch({
    headless: true,
    ...(fs.existsSync(chromium.executablePath()) ? {} : { channel: "msedge" }),
  });
  let passed = 0;
  const failures = [];
  try {
    for (const width of [320, 390, 1280])
      for (const spec of fixtures) {
        // Do not use Playwright serviceWorkers:block: its injected navigator access
        // throws in this deliberately opaque sandbox. This fixed template has no SW.
        const context = await browser.newContext({
          viewport: { width, height: 900 },
        });
        const unexpected = [],
          errors = [],
          consoleErrors = [];
        const url = origin + "/review/apps/" + spec.kind + "/";
        try {
          await context.route("**/*", (route) => {
            if (
              route.request().url() === url &&
              route.request().method() === "GET"
            )
              return route.fulfill({
                status: 200,
                headers: {
                  "Content-Type": "text/html; charset=utf-8",
                  "Content-Security-Policy": csp,
                },
                body: render(spec),
              });
            unexpected.push(route.request().url());
            return route.abort();
          });
          const page = await context.newPage();
          page.setDefaultTimeout(10000);
          page.on("pageerror", (error) => errors.push(error.message));
          page.on("console", (message) => {
            if (message.type() === "error") consoleErrors.push(message.text());
          });
          const response = await page.goto(url, { waitUntil: "networkidle" });
          assert.equal(response.headers()["content-security-policy"], csp);
          assert.equal(await page.title(), spec.title);
          assert.equal(await page.locator("h1").textContent(), spec.title);
          await testTool(page, spec);
          await overflow(page, `${width}px ${spec.kind}`);
          assert.deepEqual(errors, [], "page errors");
          assert.deepEqual(unexpected, [], "unexpected network requests");
          passed++;
          console.log(
            `PASS ${width}px ${spec.kind}: input, result, reset, overflow, CSP`
          );
        } catch (error) {
          failures.push(`${width}px ${spec.kind}: ${error.message}`);
          console.error(`FAIL ${width}px ${spec.kind}: ${error.message}`);
          for (const message of consoleErrors)
            console.error("Browser: " + message);
        } finally {
          await context.close();
        }
      }
    console.log(
      `${passed}/12 generated-tool browser scenarios passed; no production requests.`
    );
    if (failures.length) throw new Error(failures.join("\n"));
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
