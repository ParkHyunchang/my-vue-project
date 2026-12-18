/** @jest-environment jsdom */
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync(
  path.resolve(__dirname, "../../services/review/index.html"),
  "utf8"
);
const source = fs.readFileSync(
  path.resolve(__dirname, "../../services/review/app.js"),
  "utf8"
);
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
let fetchMock;
async function boot({
  user = { id: 1, name: "의뢰인", role: "CLIENT" },
  paidEnabled = false,
  rows = [],
  route = () => ({}),
} = {}) {
  document.body.innerHTML = html.match(/<body>([\s\S]*)<\/body>/)[1];
  const dialog = document.querySelector("dialog");
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
  };
  HTMLElement.prototype.scrollIntoView = jest.fn();
  fetchMock = jest.fn(async (url, options) => ({
    ok: true,
    json: async () =>
      url === "/review/api/session"
        ? { user, configured: true, paidEnabled, feePercent: 0 }
        : url === "/review/api/requests" && options.method === "GET"
        ? { requests: rows }
        : route(url, options),
  }));
  new Function("fetch", source)(fetchMock);
  await flush();
}
test("free pilot creates zero-cost request and does not ask for a bank account", async () => {
  await boot();
  document.querySelector("#start-request").click();
  const form = document.querySelector("#request-form");
  expect(form.elements.amountKrw.value).toBe("0");
  expect(form.elements.amountKrw.readOnly).toBe(true);
  form.elements.title.value = "리뷰 요청";
  form.elements.details.value = "코드 검토";
  form.dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();
  const [, options] = fetchMock.mock.calls.find(
    ([url, config]) =>
      url === "/review/api/requests" && config.method === "POST"
  );
  expect(JSON.parse(options.body)).toEqual({
    title: "리뷰 요청",
    details: "코드 검토",
    amountKrw: 0,
  });
  expect(options.headers["Content-Type"]).toBe("application/json");
});
test("untrusted request text is rendered as text, never HTML", async () => {
  await boot({
    rows: [
      {
        id: 2,
        title: "<img src=x onerror=alert(1)>",
        amountKrw: 0,
        status: "OPEN",
      },
    ],
  });
  expect(document.querySelector("#request-list img")).toBeNull();
  expect(document.querySelector("#request-list").textContent).toContain("<img");
});
test("logout clears private draft inputs and administrator data", async () => {
  await boot({ user: { id: 1, name: "관리자", role: "ADMIN" } });
  document.querySelector("#request-form").elements.details.value = "개인 자료";
  document.querySelector("#admin-users").textContent = "다른 사용자 이메일";
  document.querySelector("#payment-form").elements.accountNumber.value =
    "계좌 정보";
  [...document.querySelectorAll("#account button")]
    .find((button) => button.textContent === "로그아웃")
    .click();
  await flush();
  expect(document.querySelector("#request-form").elements.details.value).toBe(
    ""
  );
  expect(document.querySelector("#admin-users").textContent).toBe("");
  expect(
    document.querySelector("#payment-form").elements.accountNumber.value
  ).toBe("");
  expect(document.querySelector("#admin").hidden).toBe(true);
});
test("free reviewer selection starts work without requesting payment details", async () => {
  window.confirm = jest.fn(() => true);
  await boot({
    rows: [{ id: 2, title: "리뷰", status: "OPEN", amountKrw: 0 }],
    route: () => ({
      request: {
        id: 2,
        title: "리뷰",
        clientId: 1,
        status: "OPEN",
        amountKrw: 0,
      },
      applications: [{ reviewerId: 3, name: "리뷰어" }],
    }),
  });
  document.querySelector("#request-list button").click();
  await flush();
  [...document.querySelectorAll("#detail-body button")]
    .find((button) => button.textContent === "이 리뷰어 선택")
    .click();
  await flush();
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/select"))).toBe(
    true
  );
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/payment"))).toBe(
    false
  );
  expect(window.confirm).toHaveBeenCalledWith(
    "이 리뷰어를 선택하고 무료 리뷰를 시작할까요?"
  );
});
test("API failures retain review input and display the error inside its dialog", async () => {
  await boot({
    user: { id: 3, name: "리뷰어", role: "REVIEWER" },
    rows: [{ id: 2, title: "리뷰", status: "IN_PROGRESS" }],
    route: () => ({
      request: { id: 2, title: "리뷰", reviewerId: 3, status: "IN_PROGRESS" },
      applications: [],
    }),
  });
  document.querySelector("#request-list button").click();
  await flush();
  fetchMock.mockResolvedValueOnce({
    ok: false,
    json: async () => ({ error: "저장 실패" }),
  });
  const form = document.querySelector("#detail-body form");
  form.elements.review.value = "작성한 결과";
  form.dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();
  expect(form.elements.review.value).toBe("작성한 결과");
  expect(document.querySelector("#dialog-error").textContent).toBe("저장 실패");
});
