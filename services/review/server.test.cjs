"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createReviewServer } = require("./server.cjs");
const origin = "https://review.example";
async function fixture(t, extra = {}) {
  const server = createReviewServer({
    dbPath: ":memory:",
    origin,
    adminEmail: "admin@example.com",
    adminPassword: "admin-password-secure",
    statsToken: "x".repeat(32),
    feePercent: 10,
    ...extra,
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = "http://127.0.0.1:" + server.address().port;
  async function api(url, body, cookie = "", headers = {}) {
    const r = await fetch(base + "/review/api" + url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin,
        "content-type": "application/json",
        cookie,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: r.status,
      data: await r.json(),
      cookie: r.headers.get("set-cookie")?.split(";")[0],
      headers: r.headers,
    };
  }
  async function signup(email) {
    return api("/register", {
      email,
      password: "password-secure-123",
      name: email,
    });
  }
  return { api, signup, base };
}
test("free flow isolates details, enforces roles and stores completed fee zero", async (t) => {
  const { api, signup } = await fixture(t);
  const admin = await api("/login", {
    email: "admin@example.com",
    password: "admin-password-secure",
  });
  const a = await signup("a@example.com"),
    b = await signup("b@example.com"),
    c = await signup("c@example.com");
  assert.match(
    a.headers.get("set-cookie"),
    /Path=\/review\/; HttpOnly; SameSite=Strict.*Secure/
  );
  assert.equal((await api("/admin/users", undefined, a.cookie)).status, 403);
  assert.equal(
    (
      await api(
        "/admin/users/" + b.data.user.id + "/role",
        { role: "REVIEWER" },
        admin.cookie
      )
    ).status,
    200
  );
  assert.equal(
    (
      await api(
        "/requests",
        { title: "review", details: "private", amountKrw: 1000 },
        a.cookie
      )
    ).status,
    400
  );
  const create = await api(
    "/requests",
    { title: "review", details: "private", amountKrw: 0 },
    a.cookie
  );
  const id = create.data.request.id;
  assert.equal(
    (await api("/requests/" + id, undefined, c.cookie)).data.request.details,
    undefined
  );
  assert.equal(
    (await api("/requests/" + id + "/apply", {}, b.cookie)).status,
    200
  );
  assert.equal(
    (
      await api(
        "/requests/" + id + "/select",
        { reviewerId: b.data.user.id },
        c.cookie
      )
    ).status,
    403
  );
  assert.equal(
    (
      await api(
        "/requests/" + id + "/select",
        { reviewerId: b.data.user.id },
        a.cookie
      )
    ).data.request.status,
    "IN_PROGRESS"
  );
  assert.equal(
    (await api("/requests/" + id + "/payment", undefined, a.cookie)).status,
    403
  );
  assert.equal(
    (await api("/requests/" + id + "/review", { review: "done" }, c.cookie))
      .status,
    403
  );
  assert.equal(
    (await api("/requests/" + id + "/review", { review: "done" }, b.cookie))
      .data.request.status,
    "REVIEWED"
  );
  assert.equal(
    (await api("/requests/" + id + "/complete", {}, a.cookie)).data.request
      .status,
    "COMPLETED"
  );
  assert.equal(
    (await api("/requests/" + id + "/complete", {}, a.cookie)).status,
    409
  );
  assert.equal(
    (await api("/admin/stats", undefined, admin.cookie)).data.revenueKrw,
    0
  );
  await api("/logout", {}, a.cookie);
  assert.equal((await api("/requests", undefined, a.cookie)).status, 401);
});
test("paid flow requires admin bank and confirmation; only completed fees count", async (t) => {
  const { api, signup, base } = await fixture(t, { paidEnabled: true });
  const admin = await api("/login", {
      email: "admin@example.com",
      password: "admin-password-secure",
    }),
    a = await signup("a@example.com"),
    b = await signup("b@example.com"),
    c = await signup("c@example.com");
  await api(
    "/admin/users/" + b.data.user.id + "/role",
    { role: "REVIEWER" },
    admin.cookie
  );
  const id = (
    await api(
      "/requests",
      { title: "resume", details: "secret", amountKrw: 10000 },
      a.cookie
    )
  ).data.request.id;
  await api("/requests/" + id + "/apply", {}, b.cookie);
  await api(
    "/requests/" + id + "/select",
    { reviewerId: b.data.user.id },
    a.cookie
  );
  assert.equal(
    (await api("/requests/" + id + "/review", { review: "early" }, b.cookie))
      .status,
    409
  );
  assert.equal(
    (await api("/requests/" + id + "/confirm-payment", {}, admin.cookie))
      .status,
    409
  );
  await api(
    "/admin/payment",
    { bankName: "test", accountNumber: "test-only", accountHolder: "test" },
    admin.cookie
  );
  assert.equal(
    (await api("/requests/" + id + "/payment", undefined, c.cookie)).status,
    403
  );
  assert.equal(
    (await api("/requests/" + id + "/payment", undefined, a.cookie)).data
      .accountNumber,
    "test-only"
  );
  assert.equal(
    (await api("/requests/" + id + "/confirm-payment", {}, a.cookie)).status,
    403
  );
  await api("/requests/" + id + "/confirm-payment", {}, admin.cookie);
  await api("/requests/" + id + "/review", { review: "complete" }, b.cookie);
  assert.equal(
    (await api("/admin/stats", undefined, admin.cookie)).data.revenueKrw,
    0
  );
  await api("/requests/" + id + "/complete", {}, a.cookie);
  const stat = await fetch(base + "/review/internal/stats", {
    headers: { authorization: "Bearer " + "x".repeat(32) },
  });
  assert.deepEqual(await stat.json(), { revenueKrw: 1000 });
  assert.equal((await fetch(base + "/review/internal/stats")).status, 403);
});
test("CSRF, disabled bootstrap, private files and brute force are blocked", async (t) => {
  const { api, base } = await fixture(t);
  assert.equal(
    (
      await api(
        "/login",
        { email: "admin@example.com", password: "admin-password-secure" },
        "",
        { origin: "https://evil.example" }
      )
    ).status,
    403
  );
  assert.equal((await fetch(base + "/review/server.cjs")).status, 404);
  assert.equal((await fetch(base + "/review/data/review.sqlite")).status, 404);
  for (let i = 0; i < 20; i++)
    assert.equal(
      (
        await api("/login", {
          email: "missing@example.com",
          password: "incorrect-password",
        })
      ).status,
      401
    );
  assert.equal(
    (
      await api("/login", {
        email: "missing@example.com",
        password: "incorrect-password",
      })
    ).status,
    429
  );
  const disabled = await fixture(t, {
    adminEmail: "",
    adminPassword: "",
    statsToken: "",
  });
  assert.equal((await disabled.api("/session")).data.configured, false);
  assert.equal((await disabled.signup("a@example.com")).status, 503);
  assert.equal(
    (
      await fetch(disabled.base + "/review/internal/stats", {
        headers: { authorization: "Bearer " },
      })
    ).status,
    403
  );
});

test("publication gate fails closed and health exposes no secrets", async (t) => {
  const fs = require("node:fs"),
    os = require("node:os"),
    path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-gate-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const gate = path.join(dir, "approved");
  const { api, base } = await fixture(t, { gateFile: gate, commit: "abc123" });
  assert.equal((await api("/session")).status, 503);
  let health = await (await fetch(base + "/review/health")).json();
  assert.deepEqual(health, {
    ok: true,
    commitSha: "abc123",
    configured: true,
    published: false,
  });
  fs.writeFileSync(gate, "wrong");
  assert.equal((await api("/session")).status, 503);
  fs.writeFileSync(gate, "abc123\n");
  assert.equal((await api("/session")).status, 200);
  assert.equal(
    (await (await fetch(base + "/review/health")).json()).published,
    true
  );
  const root = await fetch(base + "/", { redirect: "manual" });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("location"), "/review/");
});
