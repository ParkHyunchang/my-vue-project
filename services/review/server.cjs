"use strict";
const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} = require("node:crypto");
const fs = require("node:fs");
const { store: buildStore } = require("./build-store.cjs");
const path = require("node:path");
const hash = (value) => createHash("sha256").update(value).digest("hex");
function createReviewServer(options = {}) {
  const config = {
    dbPath:
      options.dbPath ||
      process.env.REVIEW_DB_PATH ||
      path.join(__dirname, "data", "review.sqlite"),
    origin:
      options.origin || process.env.REVIEW_ORIGIN || "http://localhost:3300",
    secureCookies: options.secureCookies !== false,
    adminEmail: options.adminEmail ?? process.env.REVIEW_ADMIN_EMAIL ?? "",
    adminHash: options.adminHash ?? process.env.REVIEW_ADMIN_HASH ?? "",
    adminPassword:
      options.adminPassword ?? process.env.REVIEW_ADMIN_PASSWORD ?? "",
    statsToken: options.statsToken ?? process.env.REVIEW_STATS_TOKEN ?? "",
    paidEnabled:
      options.paidEnabled ?? process.env.REVIEW_PAID_ENABLED === "true",
    feePercent: Number(
      options.feePercent ?? process.env.REVIEW_FEE_PERCENT ?? 0
    ),
    staticDir: options.staticDir || __dirname,
    entryFile: options.entryFile ?? process.env.REVIEW_ENTRY_FILE ?? "",
    buildsDir:
      options.buildsDir || process.env.REVIEW_BUILDS_DIR || "/gate/builds",
    gateFile: options.gateFile ?? process.env.REVIEW_GATE_FILE ?? "",
    commit: options.commit ?? process.env.REVIEW_COMMIT ?? "",
    trustProxy: options.trustProxy ?? process.env.REVIEW_TRUST_PROXY === "true",
  };
  if (
    !Number.isFinite(config.feePercent) ||
    config.feePercent < 0 ||
    config.feePercent > 100
  )
    throw new Error("Invalid REVIEW_FEE_PERCENT");
  if (config.dbPath !== ":memory:")
    fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const db = new DatabaseSync(config.dbPath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS office_entries(hash TEXT PRIMARY KEY,used_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY,title TEXT NOT NULL,details TEXT NOT NULL,amount INTEGER NOT NULL,fee INTEGER NOT NULL,status TEXT NOT NULL,client_id INTEGER NOT NULL REFERENCES users(id),reviewer_id INTEGER REFERENCES users(id),review TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS applications(request_id INTEGER NOT NULL REFERENCES requests(id),reviewer_id INTEGER NOT NULL REFERENCES users(id),PRIMARY KEY(request_id,reviewer_id));
    CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),bank TEXT NOT NULL,account TEXT NOT NULL,holder TEXT NOT NULL);`);
  function passwordHash(password) {
    const salt = randomBytes(16).toString("hex");
    return salt + ":" + scryptSync(password, salt, 64).toString("hex");
  }
  function passwordMatches(password, stored) {
    const [salt, key] = stored.split(":");
    const actual = scryptSync(password, salt, 64);
    return timingSafeEqual(actual, Buffer.from(key, "hex"));
  }
  const hasBootstrapHash = /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(
    config.adminHash
  );
  const configured =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.adminEmail) &&
    (hasBootstrapHash || config.adminPassword.length >= 12);
  if (
    configured &&
    !db
      .prepare("SELECT id FROM users WHERE email=?")
      .get(config.adminEmail.toLowerCase())
  )
    db.prepare(
      "INSERT INTO users(email,name,password,role) VALUES(?,?,?,?)"
    ).run(
      config.adminEmail.toLowerCase(),
      "관리자",
      hasBootstrapHash ? config.adminHash : passwordHash(config.adminPassword),
      "ADMIN"
    );
  const rate = new Map();
  function fail(status, message) {
    const e = new Error(message);
    e.status = status;
    throw e;
  }
  function text(value, max, min = 1) {
    if (
      typeof value !== "string" ||
      value.trim().length < min ||
      value.length > max
    )
      fail(400, "입력 길이를 확인하세요.");
    return value.trim();
  }
  function userDto(u) {
    return { id: u.id, email: u.email, name: u.name, role: u.role };
  }
  function isParty(r, u) {
    return (
      u &&
      (u.role === "ADMIN" || u.id === r.client_id || u.id === r.reviewer_id)
    );
  }
  function dto(r, u) {
    return {
      id: r.id,
      title: r.title,
      amountKrw: r.amount,
      feeKrw: r.fee,
      status: r.status,
      clientId: r.client_id,
      reviewerId: r.reviewer_id,
      createdAt: r.created_at,
      ...(isParty(r, u) ? { details: r.details, review: r.review } : {}),
    };
  }
  function revenue() {
    return {
      revenueKrw: db
        .prepare(
          "SELECT COALESCE(SUM(fee),0) n FROM requests WHERE status='COMPLETED'"
        )
        .get().n,
    };
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    );
    function send(status, body) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(body));
    }
    try {
      const url = new URL(req.url, "http://internal");
      const route = url.pathname;
      let published = !config.gateFile;
      if (config.gateFile) {
        try {
          published =
            !!config.commit &&
            fs.readFileSync(config.gateFile, "utf8").trim() === config.commit;
        } catch {
          published = false;
        }
      }
      if (req.method === "GET" && route === "/review/health")
        return send(200, {
          ok: true,
          commitSha: config.commit || null,
          configured,
          published,
        });
      if (
        req.method === "GET" &&
        (route === "/review/tools/" ||
          /^\/review\/(apps|tools)\/\d+\/$/.test(route))
      ) {
        if (route.startsWith("/review/tools/") && !published)
          fail(503, "출시 승인 확인 후 서비스를 사용할 수 있습니다.");
        const files = buildStore(config.buildsDir, { create: false });
        if (route === "/review/tools/") {
          const escape = (value) =>
            String(value).replace(
              /[&<>"']/g,
              (c) =>
                ({
                  "&": "&amp;",
                  "<": "&lt;",
                  ">": "&gt;",
                  '"': "&quot;",
                  "'": "&#39;",
                }[c])
            );
          const tools = files.list().filter((item) => item.target === "tools");
          const links = tools
            .map(
              (item) =>
                `<li><a href="/review/${item.target}/${item.taskId}/">${escape(
                  item.title
                )}</a> <span>${
                  item.target === "apps" ? "독립 도구" : "리뷰 도구"
                }</span></li>`
            )
            .join("");
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          return res.end(
            `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>도구 · 리뷰데스크</title><link rel="stylesheet" href="/review/style.css"><body><header class="site-header"><a class="brand" href="/review/">리뷰데스크</a></header><main><h1>바로 쓰는 도구</h1><p>입력은 도구 화면 안에서 처리되며 서버에 저장되지 않습니다.</p>${
              tools.length
                ? "<ul>" + links + "</ul>"
                : "<p>공개된 도구가 아직 없습니다.</p>"
            }</main></body></html>`
          );
        }
        const match = route.match(/^\/review\/(apps|tools)\/(\d+)\/$/);
        let artifact;
        try {
          artifact = files.read(match[1], Number(match[2]));
        } catch {
          fail(404, "공개된 도구가 없습니다.");
        }
        if (!artifact || artifact.status === "STOPPED")
          fail(404, "공개된 도구가 없습니다.");
        res.setHeader(
          "Content-Security-Policy",
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
        );
        res.setHeader("X-Review-SHA256", artifact.sha256);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(artifact.html);
      }
      if (!published)
        fail(503, "출시 승인 확인 후 서비스를 사용할 수 있습니다.");
      if (req.method === "GET" && route === "/") {
        res.writeHead(302, { Location: "/review/" });
        return res.end();
      }
      if (req.method === "GET" && route === "/review/internal/stats") {
        const provided = req.headers.authorization || "";
        if (
          config.statsToken.length < 32 ||
          !timingSafeEqual(
            Buffer.from(hash(provided)),
            Buffer.from(hash("Bearer " + config.statsToken))
          )
        )
          fail(403, "접근할 수 없습니다.");
        return send(200, revenue());
      }
      if (
        req.method === "GET" &&
        [
          "/review/",
          "/review/app.js",
          "/review/style.css",
          "/review/entry.html",
          "/review/entry.js",
        ].includes(route)
      ) {
        const file =
          route === "/review/" ? "index.html" : route.split("/").pop();
        if (!fs.existsSync(path.join(config.staticDir, file)))
          fail(404, "화면 준비 중입니다.");
        res.writeHead(200, {
          "Content-Type": file.endsWith(".js")
            ? "text/javascript; charset=utf-8"
            : file.endsWith(".css")
            ? "text/css; charset=utf-8"
            : "text/html; charset=utf-8",
        });
        return res.end(fs.readFileSync(path.join(config.staticDir, file)));
      }
      if (!route.startsWith("/review/api/"))
        fail(404, "경로를 찾을 수 없습니다.");
      let body = {};
      if (req.method === "POST") {
        if (req.headers.origin !== config.origin)
          fail(403, "같은 사이트에서 요청해 주세요.");
        if (!(req.headers["content-type"] || "").startsWith("application/json"))
          fail(415, "JSON 요청이 필요합니다.");
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 32768) fail(413, "요청이 너무 큽니다.");
          chunks.push(chunk);
        }
        try {
          body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
        } catch {
          fail(400, "JSON 형식이 올바르지 않습니다.");
        }
        if (!body || typeof body !== "object" || Array.isArray(body))
          fail(400, "입력 형식을 확인하세요.");
      } else if (req.method !== "GET") fail(405, "지원하지 않는 요청입니다.");
      const token = (req.headers.cookie || "")
        .split(";")
        .map((v) => v.trim())
        .find((v) => v.startsWith("review_session="))
        ?.slice(15);
      const user = token
        ? db
            .prepare(
              "SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token=? AND s.expires>?"
            )
            .get(hash(token), Date.now())
        : null;
      const api = route.slice("/review/api".length);
      const needUser = () => {
        if (!user) fail(401, "로그인이 필요합니다.");
      };
      const admin = () => {
        needUser();
        if (user.role !== "ADMIN") fail(403, "관리자 권한이 필요합니다.");
      };
      const cookie = (value, age) =>
        res.setHeader(
          "Set-Cookie",
          `review_session=${value}; Path=/review/; HttpOnly; SameSite=Strict; Max-Age=${age}${
            config.secureCookies ? "; Secure" : ""
          }`
        );
      if (api === "/office-entry" && req.method === "POST") {
        if (!config.entryFile || !configured)
          fail(503, "관리자 연결이 설정되지 않았습니다.");
        if (
          typeof body.ticket !== "string" ||
          !/^[a-f0-9]{64}$/.test(body.ticket)
        )
          fail(400, "인증 요청을 확인하세요.");
        const ticketHash = hash(body.ticket),
          now = Date.now();
        if (
          db
            .prepare("SELECT hash FROM office_entries WHERE hash=?")
            .get(ticketHash)
        )
          fail(401, "이미 사용한 인증 요청입니다.");
        let entries;
        try {
          if (fs.statSync(config.entryFile).size > 4096) throw Error();
          entries = JSON.parse(fs.readFileSync(config.entryFile, "utf8"));
          if (!Array.isArray(entries) || entries.length > 5) throw Error();
        } catch {
          fail(409, "실행기 동기화를 기다린 뒤 다시 시도하세요.");
        }
        const valid = entries.filter(
          (item) =>
            item &&
            /^[a-f0-9]{64}$/.test(item.hash) &&
            Number.isSafeInteger(item.expires) &&
            item.expires > now &&
            item.expires <= now + 90000
        );
        if (!valid.length)
          fail(409, "실행기 동기화를 기다린 뒤 다시 시도하세요.");
        if (
          !valid.some((item) =>
            timingSafeEqual(Buffer.from(item.hash), Buffer.from(ticketHash))
          )
        )
          fail(409, "실행기 동기화를 기다린 뒤 다시 시도하세요.");
        const account = db
          .prepare("SELECT * FROM users WHERE email=? AND role='ADMIN'")
          .get(config.adminEmail.toLowerCase());
        if (!account) fail(403, "관리자 연결을 확인하세요.");
        const next = randomBytes(32).toString("hex");
        db.exec("BEGIN IMMEDIATE");
        try {
          if (
            db
              .prepare("SELECT hash FROM office_entries WHERE hash=?")
              .get(ticketHash)
          )
            fail(401, "이미 사용한 인증 요청입니다.");
          db.prepare(
            "INSERT INTO office_entries(hash,used_at) VALUES(?,?)"
          ).run(ticketHash, now);
          if (token)
            db.prepare("DELETE FROM sessions WHERE token=?").run(hash(token));
          db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
          db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
            hash(next),
            account.id,
            now + 1800000
          );
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        cookie(next, 1800);
        return send(200, { ok: true });
      }
      if (api === "/session" && req.method === "GET")
        return send(200, {
          user: user ? userDto(user) : null,
          feePercent: config.feePercent,
          paidEnabled: config.paidEnabled,
          configured,
        });
      if ((api === "/register" || api === "/login") && req.method === "POST") {
        if (!configured)
          fail(503, "관리자 설정 후 가입과 로그인을 사용할 수 있습니다.");
        const key =
          config.trustProxy && typeof req.headers["x-real-ip"] === "string"
            ? req.headers["x-real-ip"].slice(0, 80)
            : req.socket.remoteAddress;
        const now = Date.now();
        let entry = rate.get(key);
        if (!entry || entry.until < now) {
          if (rate.size >= 10000) {
            for (const [k, v] of rate) if (v.until < now) rate.delete(k);
            if (rate.size >= 10000) fail(429, "잠시 후 다시 시도하세요.");
          }
          entry = { count: 0, until: now + 15 * 60 * 1000 };
          rate.set(key, entry);
        }
        if (++entry.count > 20)
          fail(429, "시도가 많습니다. 15분 후 다시 시도하세요.");
        if (rate.size > 10000)
          for (const [k, v] of rate) if (v.until < now) rate.delete(k);
        const email = text(body.email, 254).toLowerCase();
        const password = text(body.password, 256, 12);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          fail(400, "이메일 형식을 확인하세요.");
        let account = db
          .prepare("SELECT * FROM users WHERE email=?")
          .get(email);
        if (api === "/register") {
          if (account) fail(409, "가입할 수 없는 이메일입니다.");
          const name = text(body.name, 80);
          const result = db
            .prepare(
              "INSERT INTO users(email,name,password,role) VALUES(?,?,?,?)"
            )
            .run(email, name, passwordHash(password), "CLIENT");
          account = db
            .prepare("SELECT * FROM users WHERE id=?")
            .get(Number(result.lastInsertRowid));
        } else if (!account || !passwordMatches(password, account.password))
          fail(401, "이메일 또는 비밀번호를 확인하세요.");
        if (token)
          db.prepare("DELETE FROM sessions WHERE token=?").run(hash(token));
        db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
        const next = randomBytes(32).toString("hex");
        db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
          hash(next),
          account.id,
          now + 8 * 3600000
        );
        cookie(next, 8 * 3600);
        return send(200, { user: userDto(account) });
      }
      if (api === "/logout" && req.method === "POST") {
        if (token)
          db.prepare("DELETE FROM sessions WHERE token=?").run(hash(token));
        cookie("", 0);
        return send(200, { ok: true });
      }
      needUser();
      if (api === "/password" && req.method === "POST") {
        const currentPassword = text(body.currentPassword, 256, 12);
        const newPassword = text(body.newPassword, 256, 12);
        const key = "password:" + user.id;
        const now = Date.now();
        let attempts = rate.get(key);
        if (!attempts || attempts.until <= now) {
          attempts = { count: 0, until: now + 15 * 60 * 1000 };
          rate.set(key, attempts);
        }
        if (++attempts.count > 10)
          fail(429, "시도가 많습니다. 15분 후 다시 시도하세요.");
        if (!passwordMatches(currentPassword, user.password))
          fail(403, "현재 비밀번호를 확인하세요.");
        if (newPassword === currentPassword)
          fail(400, "현재와 다른 새 비밀번호를 입력하세요.");
        const replacement = passwordHash(newPassword);
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare("UPDATE users SET password=? WHERE id=?").run(
            replacement,
            user.id
          );
          db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        rate.delete(key);
        cookie("", 0);
        return send(200, { ok: true });
      }
      if (api === "/admin/users" && req.method === "GET") {
        admin();
        return send(200, {
          users: db
            .prepare("SELECT * FROM users ORDER BY id")
            .all()
            .map(userDto),
        });
      }
      let match = api.match(/^\/admin\/users\/(\d+)\/role$/);
      if (match && req.method === "POST") {
        admin();
        if (!["CLIENT", "REVIEWER"].includes(body.role))
          fail(400, "역할을 확인하세요.");
        const target = db
          .prepare("SELECT * FROM users WHERE id=?")
          .get(Number(match[1]));
        if (!target || target.role === "ADMIN")
          fail(409, "변경할 수 없는 계정입니다.");
        if (
          db
            .prepare(
              "SELECT id FROM requests WHERE reviewer_id=? AND status!='COMPLETED'"
            )
            .get(target.id)
        )
          fail(409, "진행 중인 리뷰를 먼저 완료하세요.");
        db.prepare("UPDATE users SET role=? WHERE id=?").run(
          body.role,
          target.id
        );
        return send(200, { ok: true });
      }
      if (api === "/admin/payment") {
        admin();
        if (req.method === "POST")
          db.prepare(
            "INSERT INTO settings VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET bank=excluded.bank,account=excluded.account,holder=excluded.holder"
          ).run(
            text(body.bankName, 80),
            text(body.accountNumber, 80),
            text(body.accountHolder, 80)
          );
        const p = db.prepare("SELECT * FROM settings WHERE id=1").get();
        return send(
          200,
          p
            ? {
                bankName: p.bank,
                accountNumber: p.account,
                accountHolder: p.holder,
              }
            : null
        );
      }
      if (api === "/admin/stats" && req.method === "GET") {
        admin();
        return send(200, revenue());
      }
      if (api === "/requests") {
        if (req.method === "POST") {
          if (!configured) fail(503, "관리자 설정이 필요합니다.");
          if (user.role !== "CLIENT") fail(403, "의뢰인 계정으로 등록하세요.");
          if (
            !Number.isSafeInteger(body.amountKrw) ||
            (config.paidEnabled
              ? body.amountKrw < 1000 || body.amountKrw > 10000000
              : body.amountKrw !== 0)
          )
            fail(
              400,
              config.paidEnabled
                ? "금액은 1,000원~10,000,000원 정수로 입력하세요."
                : "무료 시범 운영에서는 금액을 0원으로 입력하세요."
            );
          const r = db
            .prepare(
              "INSERT INTO requests(title,details,amount,fee,status,client_id,created_at) VALUES(?,?,?,?,?,?,?)"
            )
            .run(
              text(body.title, 160),
              text(body.details, 12000),
              body.amountKrw,
              Math.floor((body.amountKrw * config.feePercent) / 100),
              "OPEN",
              user.id,
              new Date().toISOString()
            );
          return send(201, {
            request: dto(
              db
                .prepare("SELECT * FROM requests WHERE id=?")
                .get(Number(r.lastInsertRowid)),
              user
            ),
          });
        }
        return send(200, {
          requests: db
            .prepare("SELECT * FROM requests ORDER BY id DESC LIMIT 200")
            .all()
            .map((r) => dto(r, user)),
        });
      }
      match = api.match(
        /^\/requests\/(\d+)(?:\/(apply|select|payment|confirm-payment|review|complete))?$/
      );
      if (!match) fail(404, "경로를 찾을 수 없습니다.");
      const id = Number(match[1]);
      const request = db.prepare("SELECT * FROM requests WHERE id=?").get(id);
      if (!request) fail(404, "의뢰를 찾을 수 없습니다.");
      const operation = match[2];
      if (!operation && req.method === "GET")
        return send(200, {
          request: dto(request, user),
          applications: isParty(request, user)
            ? db
                .prepare(
                  "SELECT u.id reviewerId,u.name FROM applications a JOIN users u ON u.id=a.reviewer_id WHERE a.request_id=? AND u.role='REVIEWER'"
                )
                .all(id)
            : [],
        });
      if (operation === "payment" && req.method === "GET") {
        if (!config.paidEnabled)
          fail(403, "무료 시범 운영에서는 입금 계좌를 제공하지 않습니다.");
        if (!isParty(request, user) || request.status === "OPEN")
          fail(403, "매칭된 당사자만 확인할 수 있습니다.");
        const p = db.prepare("SELECT * FROM settings WHERE id=1").get();
        if (!p) fail(409, "관리자가 입금 계좌를 설정하지 않았습니다.");
        return send(200, {
          bankName: p.bank,
          accountNumber: p.account,
          accountHolder: p.holder,
        });
      }
      if (req.method !== "POST") fail(405, "지원하지 않는 요청입니다.");
      if (operation === "apply") {
        if (user.role !== "REVIEWER" || request.client_id === user.id)
          fail(403, "리뷰어만 신청할 수 있습니다.");
        if (request.status !== "OPEN") fail(409, "모집이 종료되었습니다.");
        db.prepare("INSERT OR IGNORE INTO applications VALUES(?,?)").run(
          id,
          user.id
        );
      } else if (operation === "select") {
        if (request.client_id !== user.id)
          fail(403, "의뢰인만 선택할 수 있습니다.");
        if (request.status !== "OPEN") fail(409, "이미 매칭되었습니다.");
        if (
          !Number.isSafeInteger(body.reviewerId) ||
          !db
            .prepare(
              "SELECT a.reviewer_id FROM applications a JOIN users u ON u.id=a.reviewer_id WHERE a.request_id=? AND a.reviewer_id=? AND u.role='REVIEWER'"
            )
            .get(id, body.reviewerId)
        )
          fail(400, "신청한 리뷰어를 선택하세요.");
        db.prepare("UPDATE requests SET reviewer_id=?,status=? WHERE id=?").run(
          body.reviewerId,
          config.paidEnabled ? "MATCHED" : "IN_PROGRESS",
          id
        );
      } else if (operation === "confirm-payment") {
        admin();
        if (!config.paidEnabled)
          fail(409, "무료 운영에서는 입금 확인을 사용하지 않습니다.");
        if (
          request.status !== "MATCHED" ||
          !db.prepare("SELECT id FROM settings WHERE id=1").get()
        )
          fail(409, "매칭과 입금 계좌 설정 후 확인하세요.");
        db.prepare("UPDATE requests SET status='IN_PROGRESS' WHERE id=?").run(
          id
        );
      } else if (operation === "review") {
        if (request.reviewer_id !== user.id || user.role !== "REVIEWER")
          fail(403, "담당 리뷰어만 제출할 수 있습니다.");
        if (request.status !== "IN_PROGRESS")
          fail(409, "입금 확인 후 제출하세요.");
        db.prepare(
          "UPDATE requests SET review=?,status='REVIEWED' WHERE id=?"
        ).run(text(body.review, 16000), id);
      } else if (operation === "complete") {
        if (request.client_id !== user.id)
          fail(403, "의뢰인만 완료할 수 있습니다.");
        if (request.status !== "REVIEWED")
          fail(409, "리뷰 제출 후 완료하세요.");
        db.prepare("UPDATE requests SET status='COMPLETED' WHERE id=?").run(id);
      } else fail(404, "경로를 찾을 수 없습니다.");
      return send(200, {
        request: dto(
          db.prepare("SELECT * FROM requests WHERE id=?").get(id),
          user
        ),
      });
    } catch (error) {
      send(error.status || 500, {
        error: error.status
          ? error.message
          : "요청 처리 중 오류가 발생했습니다.",
      });
    }
  });
  server.on("close", () => db.close());
  return server;
}
module.exports = { createReviewServer };
if (require.main === module)
  createReviewServer().listen(
    Number(process.env.REVIEW_PORT || 3300),
    "0.0.0.0"
  );
