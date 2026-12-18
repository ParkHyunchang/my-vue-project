"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomBytes } = require("node:crypto");
const { Script } = require("node:vm");
const { compute } = require("./build-compute.cjs");
const digest = (html) =>
  createHash("sha256").update(html, "utf8").digest("hex");
const invalid = (code) => Object.assign(new Error("Invalid build"), { code });
function verifyCases(spec) {
  if (
    !spec ||
    !["text", "calculator", "checklist", "search"].includes(spec.kind) ||
    !Array.isArray(spec.items) ||
    spec.items.length < 1 ||
    spec.items.length > 60 ||
    !Array.isArray(spec.cases) ||
    spec.cases.length < 2 ||
    spec.cases.length > 8
  )
    throw invalid("FUNCTION");
  const seen = new Set();
  const numeric = (value) =>
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= 1e15;
  function expression(expr, depth = 0) {
    if (depth > 16) throw invalid("FUNCTION");
    if (numeric(expr)) return;
    if (
      typeof expr === "string" &&
      /^x([0-9]|1[01])$/.test(expr) &&
      Number(expr.slice(1)) < spec.items.length
    )
      return;
    if (
      !Array.isArray(expr) ||
      expr.length !== 3 ||
      !["+", "-", "*", "/", "min", "max", "pow"].includes(expr[0])
    )
      throw invalid("FUNCTION");
    expression(expr[1], depth + 1);
    expression(expr[2], depth + 1);
  }
  if (spec.kind === "calculator") expression(spec.formula);
  for (const example of spec.cases) {
    if (!Array.isArray(example) || example.length !== 2)
      throw invalid("FUNCTION");
    const [input, expected] = example;
    if (seen.has(JSON.stringify(input))) throw invalid("FUNCTION");
    seen.add(JSON.stringify(input));
    if (["calculator", "checklist"].includes(spec.kind)) {
      if (
        !Array.isArray(input) ||
        input.length !== spec.items.length ||
        !input.every((value) =>
          spec.kind === "calculator"
            ? numeric(value)
            : typeof value === "boolean"
        ) ||
        !numeric(expected)
      )
        throw invalid("FUNCTION");
    } else if (
      typeof input !== "string" ||
      input.length > 500 ||
      (spec.kind === "text"
        ? typeof expected !== "string" || expected.length > 500
        : !numeric(expected))
    )
      throw invalid("FUNCTION");
    let actual;
    try {
      actual = compute(spec, input);
    } catch {
      throw invalid("FUNCTION");
    }
    if (
      typeof actual === "number"
        ? !Number.isFinite(actual) || Math.abs(actual - expected) >= 0.000001
        : actual !== expected
    )
      throw invalid("FUNCTION");
  }
}
function validate(build) {
  if (
    !build ||
    !Number.isSafeInteger(build.taskId) ||
    build.taskId < 1 ||
    !["apps", "tools"].includes(build.target) ||
    !["DEPLOYING", "LIVE", "STOPPED"].includes(build.status)
  )
    throw invalid("STORAGE");
  if (
    typeof build.title !== "string" ||
    !build.title.trim() ||
    build.title.length > 200 ||
    !/^([a-f0-9]{64})$/.test(build.sha256)
  )
    throw invalid("HASH");
  if (build.status === "STOPPED") return build;
  const html = build.html;
  if (
    typeof html !== "string" ||
    Buffer.byteLength(html) > 262144 ||
    digest(html) !== build.sha256
  )
    throw invalid("HASH");
  if (
    !/^<!doctype html>/i.test(html) ||
    !/<main\b[^>]*\bid=["']app["']/i.test(html) ||
    !/<h1\b/i.test(html) ||
    !/<form\b[^>]*\bid=["']tool["']/i.test(html) ||
    !/<output\b[^>]*\bid=["']result["']/i.test(html)
  )
    throw invalid("FUNCTION");
  if (
    /<(iframe|object|embed|base)\b/i.test(html) ||
    /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i.test(html) ||
    /<script\b[^>]*\bsrc\s*=/i.test(html)
  )
    throw invalid("FUNCTION");
  let executable = 0,
    spec = false;
  for (const match of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
  )) {
    if (/\btype\s*=\s*["']application\/json["']/i.test(match[1])) {
      try {
        const value = JSON.parse(match[2]);
        if (!value || typeof value !== "object") throw Error();
      } catch {
        throw invalid("FUNCTION");
      }
      if (/\bid\s*=\s*["']spec["']/i.test(match[1])) {
        verifyCases(JSON.parse(match[2]));
        spec = true;
      }
    } else {
      try {
        new Script(match[2], { filename: "tool.js" });
        executable++;
      } catch {
        throw invalid("FUNCTION");
      }
    }
  }
  const trusted = html
    .replace(/\r\n/g, "\n")
    .match(/\/\/ COMPUTE_START\n([\s\S]*?)\/\/ COMPUTE_END/);
  if (
    !trusted ||
    trusted[1].trim() !== compute.toString().replace(/\r\n/g, "\n").trim() ||
    !spec ||
    !executable
  )
    throw invalid("FUNCTION");
  return build;
}
function store(directory = "/gate/builds", { create = true } = {}) {
  if (create) fs.mkdirSync(directory, { recursive: true });
  function file(target, id) {
    if (
      !["apps", "tools"].includes(target) ||
      !Number.isSafeInteger(id) ||
      id < 1
    )
      throw invalid("STORAGE");
    return path.join(directory, target + "-" + id + ".json");
  }
  function read(target, id) {
    const name = file(target, id);
    try {
      const artifact = validate(JSON.parse(fs.readFileSync(name, "utf8")));
      if (artifact.target !== target || artifact.taskId !== id)
        throw invalid("STORAGE");
      return artifact;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }
  function atomic(name, value) {
    const temporary = name + "." + randomBytes(8).toString("hex") + ".tmp";
    try {
      fs.writeFileSync(temporary, value, { mode: 0o600 });
      fs.renameSync(temporary, name);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }
  return {
    read,
    publish(build) {
      validate(build);
      const name = file(build.target, build.taskId);
      const previous = fs.existsSync(name) ? fs.readFileSync(name) : null;
      if (previous) atomic(name + ".previous", previous);
      atomic(name, JSON.stringify(build));
      return previous;
    },
    restore(target, id, previous) {
      const name = file(target, id);
      if (previous) atomic(name, previous);
      else if (fs.existsSync(name)) fs.unlinkSync(name);
    },
    remove(target, id) {
      const name = file(target, id);
      for (const candidate of [name, name + ".previous"])
        if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
    },
    list() {
      const out = [];
      let names;
      try {
        names = fs.readdirSync(directory);
      } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
      }
      for (const name of names) {
        const m = name.match(/^(apps|tools)-(\d+)\.json$/);
        if (!m) continue;
        try {
          const value = read(m[1], Number(m[2]));
          if (value && value.status !== "STOPPED") out.push(value);
        } catch {
          /* Invalid artifacts are never public. */
        }
      }
      return out.sort((a, b) => b.taskId - a.taskId);
    },
  };
}
module.exports = { validate, store, digest };
