/** @jest-environment jsdom */
const fs = require("fs");
const path = require("path");
const { parse, compileScript } = require("@vue/compiler-sfc");
const { transformSync } = require("@babel/core");
const { createApp, nextTick, reactive, h } = require("vue");
const api = require("@/api/companyDeliveryApi");
jest.mock("@/api/companyDeliveryApi", () => ({
  getCompanyDelivery: jest.fn(),
  approveCompanyDelivery: jest.fn(),
}));
const filename = path.resolve(
  __dirname,
  "../../src/components/company/CompanyDelivery.vue"
);
const { descriptor } = parse(fs.readFileSync(filename, "utf8"), { filename });
const script = compileScript(descriptor, {
  id: "delivery-test",
  inlineTemplate: true,
});
const { code } = transformSync(script.content, {
  configFile: false,
  babelrc: false,
  plugins: ["@babel/plugin-transform-modules-commonjs"],
});
const compiled = { exports: {} };
new Function("require", "module", "exports", code)(
  require,
  compiled,
  compiled.exports
);
let app, host;
const task = (id) => ({
  id,
  version: 4,
  status: "APPROVED",
  title: "지속적인 수익 창출을 위한 신규 웹서비스 사업 발굴 및 개발 기획",
  revisionBrief: "개발자 이력서 첨삭 및 코드 리뷰 직거래",
});
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await nextTick();
};
async function mount(input = task(1)) {
  host = document.createElement("div");
  document.body.append(host);
  const props = reactive({ task: input });
  app = createApp({ setup: () => () => h(compiled.exports.default, props) });
  app.mount(host);
  await flush();
  return props;
}
async function consent() {
  const input = host.querySelector(".delivery-consent input");
  input.checked = true;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
}
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  api.getCompanyDelivery.mockResolvedValue({ status: "NONE" });
});
afterEach(() => {
  app?.unmount();
  host?.remove();
  jest.useRealTimers();
});
test("requires distinct consent and sends only selected approved task", async () => {
  let finish;
  api.approveCompanyDelivery.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  await mount();
  expect(host.querySelector(".delivery-approve").disabled).toBe(true);
  await consent();
  host
    .querySelector("form")
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  host
    .querySelector("form")
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(api.approveCompanyDelivery).toHaveBeenCalledTimes(1);
  expect(api.approveCompanyDelivery).toHaveBeenCalledWith(1, 4);
  finish({ status: "QUEUED" });
  await flush();
  expect(host.textContent).toContain("실행 대기");
  expect(host.querySelector(".delivery-approve")).toBeNull();
});
test("failed reads do not look unapproved or permit execution", async () => {
  api.getCompanyDelivery.mockRejectedValue(new Error("offline"));
  await mount();
  expect(host.textContent).toContain("최신 상태 확인 필요");
  expect(host.querySelector(".delivery-approve")).toBeNull();
  expect(api.approveCompanyDelivery).not.toHaveBeenCalled();
});
test("unrelated approved tasks cannot launch the review service", async () => {
  await mount({ ...task(1), revisionBrief: "다른 서비스 방향" });
  expect(host.querySelector(".delivery-approve")).toBeNull();
  expect(host.textContent).toContain("출시 대상이 아닙니다");
  expect(api.approveCompanyDelivery).not.toHaveBeenCalled();
});
test("stale task response cannot overwrite newly selected task", async () => {
  let old;
  api.getCompanyDelivery.mockImplementation((id) =>
    id === 1
      ? new Promise((resolve) => {
          old = resolve;
        })
      : Promise.resolve({ status: "LIVE", summary: "새 업무 결과" })
  );
  const props = await mount();
  props.task = task(2);
  await flush();
  old({ status: "FAILED", summary: "이전 업무 오류" });
  await flush();
  expect(host.textContent).toContain("새 업무 결과");
  expect(host.textContent).not.toContain("이전 업무 오류");
});
test("null revenue remains unknown and actual zero is displayed with safe evidence links", async () => {
  api.getCompanyDelivery.mockResolvedValue({
    status: "LIVE",
    revenueKrw: null,
    siteUrl: "javascript:alert(1)",
  });
  await mount();
  expect(host.querySelector(".delivery-revenue").textContent).toBe("미확인");
  expect(host.querySelector("a")).toBeNull();
  api.getCompanyDelivery.mockResolvedValue({
    status: "LIVE",
    revenueKrw: 0,
    siteUrl: "https://example.test/site",
    health: "OK",
  });
  host.querySelector("header button").click();
  await flush();
  expect(host.querySelector(".delivery-revenue").textContent).toBe("0원");
  expect(host.querySelector("a").rel).toContain("noopener");
});
test("polling reads state without approving and ends on unmount", async () => {
  api.getCompanyDelivery.mockResolvedValue({ status: "BUILDING" });
  await mount();
  jest.advanceTimersByTime(30000);
  await flush();
  expect(api.getCompanyDelivery).toHaveBeenCalledTimes(2);
  expect(api.approveCompanyDelivery).not.toHaveBeenCalled();
  app.unmount();
  app = null;
  jest.advanceTimersByTime(60000);
  await flush();
  expect(api.getCompanyDelivery).toHaveBeenCalledTimes(2);
});
test("failed approval blocks repeat submission until fresh state is read", async () => {
  api.approveCompanyDelivery.mockRejectedValue(new Error("conflict"));
  await mount();
  await consent();
  host
    .querySelector("form")
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await flush();
  expect(host.querySelector(".delivery-approve").disabled).toBe(true);
  expect(host.textContent).toContain("최신 상태 확인 필요");
  expect(api.approveCompanyDelivery).toHaveBeenCalledTimes(1);
});
