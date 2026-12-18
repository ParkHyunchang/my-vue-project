"use strict";
const $ = (selector) => document.querySelector(selector);
const state = {
  user: null,
  configured: false,
  paidEnabled: false,
  feePercent: null,
  requests: [],
  listVersion: 0,
  detailVersion: 0,
  activeId: null,
  busy: false,
  adminDestination: location.hash === "#admin",
};
const labels = {
  OPEN: "리뷰어 모집",
  MATCHED: "입금 확인 대기",
  IN_PROGRESS: "리뷰 진행 중",
  REVIEWED: "결과 확인 대기",
  COMPLETED: "완료",
};
const money = (value) =>
  Number.isFinite(value) ? value.toLocaleString("ko-KR") + "원" : "미확인";
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function announce(text, failed = false) {
  const node = $("#notice");
  node.textContent = text;
  node.hidden = !text;
  node.classList.toggle("error", failed);
  if ($("#request-dialog").open && failed) {
    let error = $("#dialog-error");
    if (!error) {
      error = el("p", "", "notice error");
      error.id = "dialog-error";
      error.setAttribute("role", "alert");
      $("#detail-body").prepend(error);
    }
    error.textContent = text;
  }
}
async function api(path, body) {
  const response = await fetch("/review/api" + path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers:
      body === undefined
        ? { Accept: "application/json" }
        : { "Content-Type": "application/json", Accept: "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("서버 응답을 확인하지 못했습니다. 다시 시도해 주세요.");
  }
  if (!response.ok)
    throw new Error(
      typeof data.error === "string"
        ? data.error
        : "요청을 처리하지 못했습니다."
    );
  return data;
}
async function action(button, work, onError) {
  if (state.busy) return;
  state.busy = true;
  button.disabled = true;
  try {
    await work();
  } catch (error) {
    if (onError) onError(error);
    else announce(error.message || "요청 처리에 실패했습니다.", true);
  } finally {
    state.busy = false;
    if (button.isConnected) button.disabled = false;
  }
}
function button(text, work, secondary = false) {
  const node = el("button", text, secondary ? "secondary" : "");
  node.type = "button";
  node.addEventListener("click", () => action(node, work));
  return node;
}
function clearFormError(form) {
  const error = form.querySelector(".form-error");
  if (error) {
    error.hidden = true;
    error.textContent = "";
  }
  form
    .querySelectorAll("[aria-invalid]")
    .forEach((input) => input.removeAttribute("aria-invalid"));
}
function formError(form, message, input) {
  let error = form.querySelector(".form-error");
  if (!error) {
    error = el("p", "", "form-error");
    error.id = form.id + "-error";
    error.setAttribute("role", "alert");
    error.tabIndex = -1;
    form.prepend(error);
  }
  error.textContent = message;
  error.hidden = false;
  const field =
    input ||
    form.elements[
      form.id === "login-form"
        ? "password"
        : form.id === "register-form"
        ? "email"
        : message.includes("일치")
        ? "confirmPassword"
        : "currentPassword"
    ];
  if (field) {
    field.setAttribute("aria-invalid", "true");
    const described = new Set(
      (field.getAttribute("aria-describedby") || "").split(" ").filter(Boolean)
    );
    described.add(error.id);
    field.setAttribute("aria-describedby", [...described].join(" "));
  }
  error.focus();
}
function showAuth(mode = "login") {
  const register = mode === "register";
  $("#auth").hidden = false;
  $("#login-form").hidden = register;
  $("#register-form").hidden = !register;
  $("#show-login").setAttribute("aria-pressed", String(!register));
  $("#show-register").setAttribute("aria-pressed", String(register));
  $("#auth-title").textContent = register
    ? "함께 시작하는 더 나은 리뷰"
    : "다시 만나 반갑습니다";
  $("#auth-description").textContent = register
    ? "무료 계정을 만들고 첫 리뷰를 의뢰하세요."
    : "리뷰데스크 전용 계정으로 로그인하고 이어서 작업하세요.";
  for (const selector of ["#login-form", "#register-form"]) {
    clearFormError($(selector));
    $(selector)
      .querySelectorAll("input[type=password]")
      .forEach((input) => {
        input.value = "";
      });
  }
  history.replaceState(
    history.state,
    "",
    location.pathname + location.search + (register ? "#register" : "#login")
  );
  $("#auth").scrollIntoView({ block: "start" });
  $(register ? "#register-form input" : "#login-form input").focus({
    preventScroll: true,
  });
}
function clearPrivateViews() {
  state.detailVersion++;
  state.listVersion++;
  state.activeId = null;
  state.requests = [];
  $("#request-dialog").close();
  $("#detail-body").replaceChildren();
  $("#request-list").replaceChildren();
  $("#admin-users").replaceChildren();
  $("#admin-revenue").textContent = "수익 미확인";
  for (const selector of [
    "#request-form",
    "#payment-form",
    "#login-form",
    "#register-form",
    "#password-form",
  ]) {
    $(selector).reset();
    clearFormError($(selector));
  }
  $("#new-request").hidden = true;
  $("#password-panel").hidden = true;
}
function renderAccount() {
  $("#search").disabled =
    $("#scope").disabled =
    $("#refresh").disabled =
      !state.user;
  const container = $("#account");
  container.replaceChildren();
  container.classList.toggle("signed-in", !!state.user);
  if (!state.user) $("#password-panel").hidden = true;
  $("#admin").hidden = state.user?.role !== "ADMIN";
  $("#payment-form").hidden = !state.paidEnabled;
  $("#start-request").textContent =
    state.user?.role === "ADMIN"
      ? "운영 현황 관리 ↗"
      : state.user?.role === "REVIEWER"
      ? "리뷰 의뢰 살펴보기 ↗"
      : "리뷰 의뢰하기 ↗";
  if (!state.user)
    container.append(button("로그인", async () => showAuth(), true));
  else {
    container.append(el("span", state.user.name + " 님"));
    const passwordButton = button(
      "비밀번호 변경",
      async () => {
        clearFormError($("#password-form"));
        $("#password-panel").hidden = false;
        $("#password-panel").scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
        $("#password-form").elements.currentPassword.focus({
          preventScroll: true,
        });
      },
      true
    );
    passwordButton.id = "change-password";
    container.append(passwordButton);
    container.append(
      button(
        "로그아웃",
        async () => {
          await api("/logout", {});
          state.user = null;
          clearPrivateViews();
          renderAccount();
          await loadRequests();
          announce("로그아웃했습니다.");
        },
        true
      )
    );
  }
  const amount = $("#request-form").elements.amountKrw;
  amount.readOnly = !state.paidEnabled;
  amount.min = state.paidEnabled ? "1000" : "0";
  if (!state.paidEnabled) amount.value = "0";
  $("#fee-note").textContent = !state.paidEnabled
    ? "무료 시범 운영 · 0원으로 의뢰하며 계좌 입금이 필요 없습니다."
    : Number.isFinite(state.feePercent)
    ? "서비스 수수료율 " +
      state.feePercent +
      "% · 최종 금액은 의뢰 상세에서 확인하세요."
    : "서비스 수수료 미확인";
}
async function session() {
  const data = await api("/session");
  if (String(state.user?.id || "") !== String(data.user?.id || ""))
    clearPrivateViews();
  state.user = data.user || null;
  state.configured = data.configured === true;
  state.paidEnabled = data.paidEnabled === true;
  state.feePercent = data.feePercent;
  renderAccount();
  if (!state.configured)
    announce(
      "서비스 개설 준비 중입니다. 관리자 설정 후 가입과 의뢰 등록을 이용할 수 있습니다."
    );
}
async function loadRequests() {
  const version = ++state.listVersion;
  if (!state.user) {
    state.requests = [];
    $("#request-list").replaceChildren();
    $("#board-state").textContent =
      "로그인하면 등록된 리뷰 의뢰를 볼 수 있습니다.";
    return;
  }
  $("#board-state").textContent = "의뢰를 불러오고 있습니다.";
  try {
    const data = await api("/requests");
    if (version !== state.listVersion) return;
    if (!Array.isArray(data.requests))
      throw new Error("의뢰 목록을 확인하지 못했습니다.");
    state.requests = data.requests;
    renderRequests();
  } catch (error) {
    if (version === state.listVersion) {
      $("#board-state").textContent =
        "목록 조회 실패 · 새로고침으로 다시 확인해 주세요.";
      $("#request-list").replaceChildren();
      announce(error.message, true);
    }
  }
}
function renderRequests() {
  const query = $("#search").value.trim().toLocaleLowerCase();
  const mine = $("#scope").value === "mine";
  const rows = state.requests.filter(
    (item) =>
      String(item.title || "")
        .toLocaleLowerCase()
        .includes(query) &&
      (!mine ||
        (state.user &&
          [item.clientId, item.reviewerId].some(
            (id) => String(id) === String(state.user.id)
          )))
  );
  $("#board-state").textContent =
    mine && !state.user
      ? "로그인하면 참여 중인 의뢰를 볼 수 있습니다."
      : rows.length
      ? rows.length + "개의 의뢰"
      : "조건에 맞는 의뢰가 없습니다.";
  const list = $("#request-list");
  list.replaceChildren();
  for (const item of rows) {
    const card = el("article", undefined, "request-card");
    const meta = el("div", undefined, "card-meta");
    meta.append(
      el("span", labels[item.status] || "상태 미확인", "badge"),
      el(
        "span",
        item.createdAt && Number.isFinite(Date.parse(item.createdAt))
          ? new Date(item.createdAt).toLocaleDateString("ko-KR")
          : ""
      )
    );
    card.append(
      meta,
      el("h3", item.title),
      el("p", money(item.amountKrw), "price"),
      button("의뢰 상세 보기 →", async () => openRequest(item.id), true)
    );
    list.append(card);
  }
}
function appendText(container, title, value) {
  container.append(el("h3", title), el("p", value, "preserve"));
}
async function openRequest(id) {
  state.activeId = id;
  const version = ++state.detailVersion;
  const dialog = $("#request-dialog");
  if (!dialog.open) dialog.showModal();
  $("#detail-title").textContent = "의뢰를 확인하고 있습니다";
  $("#detail-body").replaceChildren(el("p", "불러오는 중…"));
  try {
    const data = await api("/requests/" + encodeURIComponent(id));
    if (version !== state.detailVersion || !dialog.open) return;
    if (!data.request) throw new Error("의뢰 정보를 확인하지 못했습니다.");
    renderDetail(data.request, data.applications || []);
  } catch (error) {
    if (version === state.detailVersion) {
      $("#detail-title").textContent = "의뢰 조회 실패";
      $("#detail-body").replaceChildren(
        el("p", error.message),
        button("다시 확인", async () => openRequest(id))
      );
    }
  }
}
function renderDetail(request, applications) {
  const body = $("#detail-body");
  body.replaceChildren();
  $("#detail-title").textContent = request.title;
  const id = request.id;
  const client =
    state.user && String(request.clientId) === String(state.user.id);
  const reviewer =
    state.user && String(request.reviewerId) === String(state.user.id);
  const admin = state.user?.role === "ADMIN";
  body.append(
    el("span", labels[request.status] || "상태 미확인", "badge"),
    el(
      "p",
      money(request.amountKrw) + " · 서비스 수수료 " + money(request.feeKrw),
      "price"
    )
  );
  appendText(
    body,
    "의뢰 내용",
    request.details || "상세 내용은 의뢰 당사자와 관리자에게 공개됩니다."
  );
  const mutate = async (endpoint, payload, message) => {
    await api("/requests/" + encodeURIComponent(id) + endpoint, payload);
    announce(message);
    if ($("#request-dialog").open && state.activeId === id)
      await openRequest(id);
    await loadRequests();
  };
  if (!state.user)
    body.append(
      button("로그인하고 참여하기", async () => {
        $("#request-dialog").close();
        showAuth();
      })
    );
  if (state.user?.role === "REVIEWER" && !client && request.status === "OPEN")
    body.append(
      button("이 의뢰에 지원하기", async () =>
        mutate(
          "/apply",
          {},
          "지원서를 등록했습니다. 의뢰인의 선택을 기다려 주세요."
        )
      )
    );
  if (client && request.status === "OPEN") {
    body.append(el("h3", "지원한 리뷰어"));
    if (!applications.length)
      body.append(el("p", "아직 지원한 리뷰어가 없습니다."));
    for (const applicant of applications) {
      const row = el("div", undefined, "applicant");
      const reviewerId = applicant.reviewerId;
      row.append(el("span", applicant.name || "리뷰어 #" + reviewerId));
      row.append(
        button(
          "이 리뷰어 선택",
          async () => {
            if (
              window.confirm(
                state.paidEnabled
                  ? "이 리뷰어를 선택하고 입금 안내 단계로 진행할까요?"
                  : "이 리뷰어를 선택하고 무료 리뷰를 시작할까요?"
              )
            )
              await mutate(
                "/select",
                { reviewerId },
                state.paidEnabled
                  ? "리뷰어를 선택했습니다. 입금 안내를 확인하세요."
                  : "리뷰어를 선택했습니다. 입금 없이 리뷰 작업이 시작됩니다."
              );
          },
          true
        )
      );
      body.append(row);
    }
  }
  if (state.paidEnabled && request.status === "MATCHED" && (client || admin)) {
    body.append(
      button(
        "입금 계좌 확인",
        async () => {
          const result = await api(
            "/requests/" + encodeURIComponent(id) + "/payment"
          );
          if (!$("#request-dialog").open || state.activeId !== id) return;
          const box = el("div", undefined, "payment-box");
          appendText(
            box,
            "입금 안내",
            [result.bankName, result.accountNumber, result.accountHolder]
              .filter(Boolean)
              .join(" · ") ||
              "계좌가 아직 등록되지 않았습니다. 관리자에게 확인해 주세요."
          );
          box.append(
            el(
              "p",
              "입금액 " +
                money(request.amountKrw) +
                " · 입금 후 관리자의 확인을 기다려 주세요."
            )
          );
          body.append(box);
        },
        true
      )
    );
    if (admin)
      body.append(
        button("입금 확인 · 작업 시작", async () => {
          if (
            window.confirm(
              "실제 입금 내역을 확인했습니까? 확인하면 리뷰 작업이 시작됩니다."
            )
          )
            await mutate(
              "/confirm-payment",
              {},
              "입금을 확인했습니다. 리뷰 작업이 시작됩니다."
            );
        })
      );
  }
  if (reviewer && request.status === "IN_PROGRESS") {
    const form = el("form");
    const label = el("label", "리뷰 결과");
    const input = el("textarea");
    input.name = "review";
    input.required = true;
    input.maxLength = 16000;
    input.rows = 8;
    label.append(input);
    const submit = el("button", "리뷰 결과 전달");
    form.append(label, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      action(submit, async () =>
        mutate("/review", { review: input.value }, "리뷰 결과를 전달했습니다.")
      );
    });
    body.append(form);
  }
  if (request.review) appendText(body, "전달받은 리뷰 결과", request.review);
  if (client && request.status === "REVIEWED")
    body.append(
      button("결과 확인 · 의뢰 완료", async () => {
        if (window.confirm("리뷰 결과를 확인했으며 이 의뢰를 완료할까요?"))
          await mutate("/complete", {}, "의뢰를 완료했습니다.");
      })
    );
}
function bindForm(selector, work) {
  const localError = [
    "#login-form",
    "#register-form",
    "#password-form",
  ].includes(selector);
  if (localError) {
    $(selector).addEventListener("input", () => clearFormError($(selector)));
    $(selector).addEventListener(
      "invalid",
      (event) =>
        formError(
          $(selector),
          "필수 입력과 형식을 확인해 주세요. 새 비밀번호는 12자 이상이어야 합니다.",
          event.target
        ),
      true
    );
  }
  $(selector).addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (localError) clearFormError(form);
    action(
      form.querySelector("button"),
      async () => work(Object.fromEntries(new FormData(form)), form),
      localError
        ? (error) =>
            formError(form, error.message || "요청을 처리하지 못했습니다.")
        : undefined
    );
  });
}
bindForm("#login-form", async (input, form) => {
  await api("/login", input);
  await session();
  form.reset();
  $("#auth").hidden = true;
  history.replaceState(history.state, "", location.pathname + location.search);
  await loadRequests();
  announce("로그인했습니다.");
  if (state.adminDestination) await openAdminDestination();
});
bindForm("#password-form", async (input, form) => {
  if (!state.user) throw new Error("로그인한 뒤 비밀번호를 변경해 주세요.");
  if (
    !input.currentPassword ||
    input.newPassword.length < 12 ||
    input.newPassword.length > 256
  )
    throw new Error("현재 비밀번호와 12자 이상인 새 비밀번호를 입력해 주세요.");
  if (input.newPassword !== input.confirmPassword)
    throw new Error("새 비밀번호와 확인 입력이 일치하지 않습니다.");
  try {
    const result = await api("/password", {
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    });
    if (result?.ok !== true) throw new Error("Invalid response");
  } catch {
    throw new Error(
      "비밀번호를 변경하지 못했습니다. 현재 비밀번호와 연결 상태를 확인하고 다시 시도해 주세요."
    );
  } finally {
    form.reset();
  }
  state.user = null;
  clearPrivateViews();
  renderAccount();
  await loadRequests();
  showAuth();
  announce(
    "비밀번호를 변경했습니다. 모든 기기에서 로그아웃되었습니다. 새 비밀번호로 다시 로그인해 주세요."
  );
});
bindForm("#register-form", async (input, form) => {
  if (!state.configured)
    throw new Error("관리자 설정이 완료되면 가입할 수 있습니다.");
  await api("/register", input);
  await session();
  form.reset();
  $("#auth").hidden = !!state.user;
  if (state.user)
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search
    );
  else showAuth();
  announce(
    state.user
      ? "가입을 완료했습니다."
      : "가입을 완료했습니다. 로그인해 주세요."
  );
});
bindForm("#request-form", async (input, form) => {
  if (!state.configured || state.user?.role !== "CLIENT")
    throw new Error("로그인과 서비스 설정을 확인하세요.");
  const amountKrw = Number(input.amountKrw);
  if (
    !Number.isSafeInteger(amountKrw) ||
    (state.paidEnabled
      ? amountKrw < 1000 || amountKrw > 10000000
      : amountKrw !== 0)
  )
    throw new Error("금액을 정수로 입력해 주세요.");
  await api("/requests", { ...input, amountKrw });
  form.reset();
  renderAccount();
  $("#new-request").hidden = true;
  await loadRequests();
  announce("리뷰 의뢰를 등록했습니다.");
});
bindForm("#payment-form", async (input) => {
  await api("/admin/payment", input);
  announce("입금 계좌를 저장했습니다.");
});
async function loadAdmin() {
  if (state.user?.role !== "ADMIN") return;
  const [payment, users, stats] = await Promise.all([
    state.paidEnabled ? api("/admin/payment") : Promise.resolve(null),
    api("/admin/users"),
    api("/admin/stats"),
  ]);
  for (const name of ["bankName", "accountNumber", "accountHolder"])
    $("#payment-form").elements[name].value = payment?.[name] || "";
  $("#admin-revenue").textContent =
    "확인된 서비스 수익: " + money(stats.revenueKrw);
  const container = $("#admin-users");
  container.replaceChildren();
  for (const user of users.users || []) {
    const row = el("div", undefined, "applicant");
    row.append(el("span", user.name + " · " + user.email + " · " + user.role));
    if (user.role !== "ADMIN")
      row.append(
        button(
          user.role === "REVIEWER" ? "일반 회원으로 변경" : "리뷰어로 지정",
          async () => {
            await api("/admin/users/" + encodeURIComponent(user.id) + "/role", {
              role: user.role === "REVIEWER" ? "CLIENT" : "REVIEWER",
            });
            await loadAdmin();
          },
          true
        )
      );
    container.append(row);
  }
}
async function openAdminDestination() {
  state.adminDestination = true;
  if (!state.user) {
    showAuth();
    return;
  }
  if (state.user.role !== "ADMIN") {
    announce("관리자 계정으로 로그인해야 운영 현황을 볼 수 있습니다.", true);
    return;
  }
  $("#auth").hidden = true;
  history.replaceState(
    history.state,
    "",
    location.pathname + location.search + "#admin"
  );
  $("#admin").scrollIntoView({ block: "start" });
  try {
    await loadAdmin();
  } catch (error) {
    announce(error.message || "운영 현황을 불러오지 못했습니다.", true);
  }
}
$("#start-request").addEventListener("click", () => {
  if (!state.user) return showAuth();
  if (!state.configured) return announce("서비스 개설 준비 중입니다.", true);
  if (state.user.role === "ADMIN") {
    $("#admin").scrollIntoView({ behavior: "smooth" });
    return action($("#start-request"), loadAdmin);
  }
  if (state.user.role === "REVIEWER")
    return $(".requests").scrollIntoView({ behavior: "smooth" });
  $("#new-request").hidden = false;
  $("#new-request").scrollIntoView({ behavior: "smooth" });
  $("#request-form input").focus({ preventScroll: true });
});
$("#refresh").addEventListener("click", () =>
  action($("#refresh"), loadRequests)
);
$("#admin-refresh").addEventListener("click", () =>
  action($("#admin-refresh"), loadAdmin)
);
$("#search").addEventListener("input", renderRequests);
$("#scope").addEventListener("change", renderRequests);
$("#close-auth").addEventListener("click", () => {
  $("#auth").hidden = true;
  $("#login-form").reset();
  $("#register-form").reset();
  history.replaceState(history.state, "", location.pathname + location.search);
  $("#account button")?.focus();
});
$("#show-login").addEventListener("click", () => {
  if (!state.busy) showAuth("login");
});
$("#show-register").addEventListener("click", () => {
  if (!state.busy) showAuth("register");
});
window.addEventListener("hashchange", () => {
  if (location.hash === "#admin") {
    openAdminDestination();
    return;
  }
  if (!state.user && ["#login", "#register"].includes(location.hash))
    showAuth(location.hash.slice(1));
});
$("#close-password").addEventListener("click", () => {
  $("#password-form").reset();
  $("#password-panel").hidden = true;
  $("#change-password")?.focus();
});
$("#close-request").addEventListener("click", () => {
  if (
    (!$("#request-form").elements.title.value &&
      !$("#request-form").elements.details.value) ||
    window.confirm(
      "입력한 의뢰 내용은 이 화면에 유지됩니다. 입력 창을 닫을까요?"
    )
  )
    $("#new-request").hidden = true;
});
function canCloseReview() {
  return (
    !$("#detail-body textarea")?.value.trim() ||
    window.confirm(
      "작성한 리뷰 결과를 보내지 않고 닫을까요? 입력 내용은 저장되지 않습니다."
    )
  );
}
$("#close-dialog").addEventListener("click", () => {
  if (canCloseReview()) $("#request-dialog").close();
});
$("#request-dialog").addEventListener("cancel", (event) => {
  if (!canCloseReview()) event.preventDefault();
});
$("#request-dialog").addEventListener("close", () => {
  state.detailVersion++;
  $("#detail-body").replaceChildren();
});
async function start() {
  try {
    await session();
  } catch (error) {
    announce(
      "로그인 상태를 확인하지 못했습니다. 새로고침해 주세요. " + error.message,
      true
    );
    renderAccount();
  }
  if (!state.user && ["#login", "#register"].includes(location.hash))
    showAuth(location.hash.slice(1));
  if (location.hash === "#admin") await openAdminDestination();
  await loadRequests();
}
start();
