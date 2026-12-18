/** @jest-environment jsdom */
const fs = require("fs");
const path = require("path");
const { parse, compileScript } = require("@vue/compiler-sfc");
const { transformSync } = require("@babel/core");
const { createApp, reactive, h, nextTick } = require("vue");
const api = require("@/api/companyBuildApi");
jest.mock("@/api/companyBuildApi", () => ({
  getCompanyBuild: jest.fn(),
  actOnCompanyBuild: jest.fn(),
}));
const filename = path.resolve(
  __dirname,
  "../../src/components/company/CompanyBuild.vue"
);
const { descriptor } = parse(fs.readFileSync(filename, "utf8"), { filename });
const script = compileScript(descriptor, {
  id: "build-test",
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
let app, host, updated;
const task = (id) => ({
  id,
  version: 7,
  title: "텍스트 정리 도구",
  status: "APPROVED",
});
const view = (status = "NONE", extra = {}) => ({
  status,
  version: 3,
  enabled: true,
  target: status === "NONE" ? null : "tools",
  history: [],
  ...extra,
});
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await nextTick();
};
async function mount() {
  host = document.createElement("div");
  document.body.append(host);
  const props = reactive({ task: task(1), onUpdated: updated });
  app = createApp({ setup: () => () => h(compiled.exports.default, props) });
  app.mount(host);
  await flush();
  return props;
}
async function consent() {
  const input = host.querySelector(".build-consent input");
  input.checked = true;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
}
async function instruction(text) {
  const input = host.querySelector("textarea");
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await nextTick();
}
function submit() {
  host
    .querySelector("form")
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  updated = jest.fn();
  window.confirm = jest.fn(() => true);
  api.getCompanyBuild.mockResolvedValue(view());
  api.actOnCompanyBuild.mockResolvedValue(view("QUEUED"));
});
afterEach(() => {
  app?.unmount();
  host?.remove();
  jest.useRealTimers();
});
test("start requires own consent, sends task version, target and instruction once", async () => {
  let finish;
  api.actOnCompanyBuild.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  await mount();
  submit();
  expect(api.actOnCompanyBuild).not.toHaveBeenCalled();
  await consent();
  await instruction("줄바꿈 정리 기능");
  submit();
  submit();
  expect(api.actOnCompanyBuild).toHaveBeenCalledTimes(1);
  expect(api.actOnCompanyBuild).toHaveBeenCalledWith(1, {
    action: "START",
    version: 7,
    target: "apps",
    confirm: true,
    instruction: "줄바꿈 정리 기능",
  });
  finish(view("QUEUED"));
  await flush();
  expect(updated).toHaveBeenCalledTimes(1);
});
test("failed reads never look like unstarted work or allow writes", async () => {
  api.getCompanyBuild.mockRejectedValue(new Error("offline"));
  await mount();
  expect(host.textContent).toContain("최신 상태 확인 필요");
  expect(host.querySelector("form")).toBeNull();
  expect(api.actOnCompanyBuild).not.toHaveBeenCalled();
});
test("retry preserves original target and uses build version", async () => {
  api.getCompanyBuild.mockResolvedValue(view("FAILED"));
  await mount();
  await consent();
  submit();
  await flush();
  expect(api.actOnCompanyBuild).toHaveBeenCalledWith(1, {
    action: "RETRY",
    version: 3,
    target: "tools",
    confirm: true,
    instruction: "",
  });
});
test("live update requires instruction and explicitly preserves existing publication", async () => {
  api.getCompanyBuild.mockResolvedValue(
    view("LIVE", { siteUrl: "https://example.test/tool" })
  );
  await mount();
  await consent();
  submit();
  expect(api.actOnCompanyBuild).not.toHaveBeenCalled();
  expect(host.textContent).toContain("기존 공개 서비스를 유지");
  await instruction("모바일 입력 크기 개선");
  submit();
  await flush();
  expect(api.actOnCompanyBuild).toHaveBeenCalledWith(1, {
    action: "UPDATE",
    version: 3,
    target: "tools",
    confirm: true,
    instruction: "모바일 입력 크기 개선",
  });
});
test("stop remains available when execution is disabled and requires confirmation", async () => {
  api.getCompanyBuild.mockResolvedValue(view("LIVE", { enabled: false }));
  api.actOnCompanyBuild.mockResolvedValue(view("STOPPED"));
  await mount();
  window.confirm.mockReturnValueOnce(false);
  host.querySelector(".build-stop").click();
  await flush();
  expect(api.actOnCompanyBuild).not.toHaveBeenCalled();
  host.querySelector(".build-stop").click();
  await flush();
  expect(api.actOnCompanyBuild.mock.calls[0][1].action).toBe("STOP");
  expect(host.textContent).toContain("다음 동기화");
});
test("error after writing keeps instruction and blocks blind retry", async () => {
  api.actOnCompanyBuild.mockRejectedValue(new Error("conflict"));
  await mount();
  await instruction("보존할 지시");
  await consent();
  submit();
  await flush();
  expect(host.querySelector("textarea").value).toBe("보존할 지시");
  expect(host.querySelector(".build-submit").disabled).toBe(true);
});
test("late response cannot replace another selected task", async () => {
  let old;
  api.getCompanyBuild.mockImplementation((id) =>
    id === 1
      ? new Promise((resolve) => {
          old = resolve;
        })
      : Promise.resolve(view("LIVE", { summary: "새 프로젝트" }))
  );
  const props = await mount();
  props.task = task(2);
  await flush();
  old(view("FAILED", { summary: "이전 오류" }));
  await flush();
  expect(host.textContent).toContain("새 프로젝트");
  expect(host.textContent).not.toContain("이전 오류");
});
test("polls read-only every twenty seconds and stops on unmount", async () => {
  await mount();
  jest.advanceTimersByTime(20000);
  await flush();
  expect(api.getCompanyBuild).toHaveBeenCalledTimes(2);
  expect(api.actOnCompanyBuild).not.toHaveBeenCalled();
  app.unmount();
  app = null;
  jest.advanceTimersByTime(40000);
  await flush();
  expect(api.getCompanyBuild).toHaveBeenCalledTimes(2);
});
