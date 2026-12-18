"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createReviewServer } = require("./server.cjs");
const origin = "https://review.example";
test("NAS administrator bootstraps from salted hash only", async (t) => {
  const { scryptSync, randomBytes } = require("node:crypto");
  const salt = randomBytes(16).toString("hex");
  const password = randomBytes(24).toString("hex");
  const adminHash = salt + ":" + scryptSync(password, salt, 64).toString("hex");
  const { api } = await fixture(t, { adminPassword: "", adminHash });
  const login = await api("/login", { email: "admin@example.com", password });
  assert.equal(login.data.user.role, "ADMIN");
  assert.equal(JSON.stringify(login.data).includes(adminHash), false);
});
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

test("password changes verify the current password and invalidate only all owner sessions", async (t) => {
  const { api, signup } = await fixture(t);
  const owner = await signup("owner@example.com");
  const second = await api("/login", {
    email: "owner@example.com",
    password: "password-secure-123",
  });
  const other = await signup("other@example.com");
  const change = {
    currentPassword: "password-secure-123",
    newPassword: "replacement-secure-456",
  };
  assert.equal((await api("/password", change)).status, 401);
  assert.equal(
    (
      await api("/password", change, owner.cookie, {
        origin: "https://evil.example",
      })
    ).status,
    403
  );
  assert.equal(
    (await api("/password", { ...change, newPassword: "short" }, owner.cookie))
      .status,
    400
  );
  assert.equal(
    (
      await api(
        "/password",
        { ...change, currentPassword: "incorrect-current-123" },
        owner.cookie
      )
    ).status,
    403
  );
  assert.equal(
    (
      await api(
        "/password",
        { ...change, newPassword: change.currentPassword },
        owner.cookie
      )
    ).status,
    400
  );
  assert.notEqual(
    (await api("/session", undefined, second.cookie)).data.user,
    null
  );
  const result = await api("/password", change, owner.cookie);
  assert.deepEqual(result.data, { ok: true });
  assert.match(result.headers.get("set-cookie"), /Max-Age=0/);
  for (const session of [owner.cookie, second.cookie])
    assert.equal((await api("/session", undefined, session)).data.user, null);
  assert.equal(
    (await api("/session", undefined, other.cookie)).data.user.id,
    other.data.user.id
  );
  assert.equal(
    (
      await api("/login", {
        email: "owner@example.com",
        password: change.currentPassword,
      })
    ).status,
    401
  );
  assert.equal(
    (
      await api("/login", {
        email: "owner@example.com",
        password: change.newPassword,
      })
    ).status,
    200
  );
});
test("administrator password change works and incorrect-current attempts are limited", async (t) => {
  const { api, signup } = await fixture(t);
  const admin = await api("/login", {
    email: "admin@example.com",
    password: "admin-password-secure",
  });
  assert.equal(
    (
      await api(
        "/password",
        {
          currentPassword: "admin-password-secure",
          newPassword: "new-admin-password-secure",
        },
        admin.cookie
      )
    ).status,
    200
  );
  assert.equal(
    (
      await api("/login", {
        email: "admin@example.com",
        password: "new-admin-password-secure",
      })
    ).data.user.role,
    "ADMIN"
  );
  const owner = await signup("owner@example.com");
  for (let i = 0; i < 10; i++)
    assert.equal(
      (
        await api(
          "/password",
          {
            currentPassword: "incorrect-password-123",
            newPassword: "replacement-password-123",
          },
          owner.cookie
        )
      ).status,
      403
    );
  assert.equal(
    (
      await api(
        "/password",
        {
          currentPassword: "password-secure-123",
          newPassword: "replacement-password-123",
        },
        owner.cookie
      )
    ).status,
    429
  );
});

test("office entry consumes a hashed ticket once, replaces the current session and grants 30 minutes", async (t) => {
  const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os"),
    { createHash } = require("node:crypto");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-entry-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const entryFile = path.join(dir, "entries.json");
  const ticket = "a".repeat(64),
    hash = createHash("sha256").update(ticket).digest("hex");
  fs.writeFileSync(
    entryFile,
    JSON.stringify([{ hash, expires: Date.now() + 60000 }])
  );
  const { api, signup } = await fixture(t, { entryFile });
  const old = await signup("client@example.com");
  const result = await api("/office-entry", { ticket }, old.cookie);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { ok: true });
  assert.match(result.headers.get("set-cookie"), /Max-Age=1800/);
  assert.match(result.headers.get("set-cookie"), /HttpOnly.*Secure/);
  const session = await api("/session", undefined, result.cookie);
  assert.equal(session.data.user.role, "ADMIN");
  assert.equal(session.data.user.email, "admin@example.com");
  assert.equal((await api("/session", undefined, old.cookie)).data.user, null);
  fs.unlinkSync(entryFile);
  assert.equal((await api("/office-entry", { ticket })).status, 401);
  assert.doesNotMatch(JSON.stringify(result.data), new RegExp(ticket));
});
test("office entry rejects missing configuration, invalid origin, malformed and unsynchronized tickets", async (t) => {
  const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os"),
    { createHash } = require("node:crypto");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-entry-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const entryFile = path.join(dir, "entries.json"),
    ticket = "b".repeat(64),
    hash = createHash("sha256").update(ticket).digest("hex");
  const { api } = await fixture(t, { entryFile });
  assert.equal((await api("/office-entry", { ticket })).status, 409);
  assert.equal(
    (
      await api("/office-entry", { ticket }, "", {
        origin: "https://evil.example",
      })
    ).status,
    403
  );
  assert.equal(
    (
      await api("/office-entry", { ticket }, "", {
        "content-type": "text/plain",
      })
    ).status,
    415
  );
  assert.equal(
    (await api("/office-entry", { ticket: ticket.toUpperCase() })).status,
    400
  );
  for (const entries of [
    [],
    [{ hash, expires: Date.now() - 1 }],
    [{ hash, expires: Date.now() + 120000 }],
    Array(6).fill({ hash, expires: Date.now() + 60000 }),
    {},
  ]) {
    fs.writeFileSync(entryFile, JSON.stringify(entries));
    assert.equal((await api("/office-entry", { ticket })).status, 409);
  }
  fs.writeFileSync(
    entryFile,
    JSON.stringify([{ hash, expires: Date.now() + 60000 }])
  );
  assert.equal(
    (await api("/office-entry", { ticket: "c".repeat(64) })).status,
    409
  );
  const races = await Promise.all([
    api("/office-entry", { ticket }),
    api("/office-entry", { ticket }),
  ]);
  assert.deepEqual(races.map((r) => r.status).sort(), [200, 401]);
  const disabled = await fixture(t, { entryFile: "" });
  assert.equal((await disabled.api("/office-entry", { ticket })).status, 503);
  const unconfigured = await fixture(t, {
    entryFile,
    adminEmail: "",
    adminPassword: "",
  });
  assert.equal(
    (await unconfigured.api("/office-entry", { ticket })).status,
    503
  );
});
test("entry page assets have explicit HTML and JavaScript MIME and remain behind publication gate", async (t) => {
  const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-entry-static-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, "entry.html"),
    "<!doctype html><title>Entry</title>"
  );
  fs.writeFileSync(path.join(dir, "entry.js"), '"use strict";');
  const { base } = await fixture(t, { staticDir: dir });
  assert.match(
    (await fetch(base + "/review/entry.html")).headers.get("content-type"),
    /^text\/html/
  );
  assert.match(
    (await fetch(base + "/review/entry.js")).headers.get("content-type"),
    /^text\/javascript/
  );
  const closed = await fixture(t, {
    staticDir: dir,
    gateFile: path.join(dir, "missing"),
    commit: "test",
  });
  assert.equal((await fetch(closed.base + "/review/entry.html")).status, 503);
  assert.equal(
    (await closed.api("/office-entry", { ticket: "a".repeat(64) })).status,
    503
  );
});

test("office entry requires the configured administrator and consumption persists across server instances", async (t) => {
  const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os"),
    { createHash } = require("node:crypto"),
    { DatabaseSync } = require("node:sqlite");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-entry-db-")),
    dbPath = path.join(dir, "test.sqlite"),
    entryFile = path.join(dir, "entries.json");
  const ticket = "d".repeat(64),
    hash = createHash("sha256").update(ticket).digest("hex");
  fs.writeFileSync(
    entryFile,
    JSON.stringify([{ hash, expires: Date.now() + 60000 }])
  );
  const first = await fixture(t, { dbPath, entryFile });
  const db = new DatabaseSync(dbPath);
  try {
    db.prepare("UPDATE users SET role='CLIENT' WHERE email=?").run(
      "admin@example.com"
    );
    assert.equal((await first.api("/office-entry", { ticket })).status, 403);
    assert.equal(
      db.prepare("SELECT COUNT(*) n FROM office_entries").get().n,
      0
    );
    db.prepare("UPDATE users SET role='ADMIN' WHERE email=?").run(
      "admin@example.com"
    );
    assert.equal((await first.api("/office-entry", { ticket })).status, 200);
    const saved = db.prepare("SELECT hash FROM office_entries").get();
    assert.equal(saved.hash, hash);
    assert.notEqual(saved.hash, ticket);
  } finally {
    db.close();
  }
  const second = await fixture(t, { dbPath, entryFile });
  assert.equal((await second.api("/office-entry", { ticket })).status, 401);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
});
