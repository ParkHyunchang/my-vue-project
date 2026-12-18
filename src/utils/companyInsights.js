const textOf = (value) => (typeof value === "string" ? value : "");

export function reportSummary(report) {
  const lines = textOf(report).split(/\r?\n/);
  const section = [],
    legacy = [];
  let inSummary = false,
    found = false,
    fence = false;
  for (const raw of lines) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    if (/^##\s+핵심 요약\s*#*\s*$/.test(raw)) {
      inSummary = true;
      found = true;
      continue;
    }
    if (/^#{1,2}\s/.test(raw)) inSummary = false;
    const bullet = raw.match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)(\S.*)$/);
    if (bullet) {
      if (inSummary && section.length < 3) section.push(bullet[1]);
      if (legacy.length < 3) legacy.push(bullet[1]);
    }
  }
  if (found) return { label: "핵심 요약", items: section };
  if (!legacy.length) {
    let code = false;
    for (const raw of lines) {
      if (/^\s*(```|~~~)/.test(raw)) {
        code = !code;
        continue;
      }
      const line = raw.trim();
      if (!code && line && !/^(#|\||>|---|___)/.test(line)) legacy.push(line);
      if (legacy.length === 3) break;
    }
  }
  return { label: "원문 발췌", items: legacy };
}

export function roleRevisions(task, role) {
  return (Array.isArray(task?.history) ? task.history : [])
    .map((entry, index) => ({
      key: String(index),
      revision: entry.revision,
      recordedAt: entry.recordedAt,
      request: textOf(entry.request),
      report: textOf(entry.steps?.find((step) => step.role === role)?.report),
    }))
    .filter((entry) => entry.report.trim())
    .sort(
      (a, b) =>
        (Number(b.revision) || 0) - (Number(a.revision) || 0) ||
        Number(b.key) - Number(a.key)
    );
}

// Count occurrences instead of a quadratic diff: bounded rendering, linear memory,
// repeated lines remain accurate. Reordering is deliberately not an addition/removal.
export function compareReportLines(previous, current, limit = 80) {
  const before = textOf(previous).replace(/\r\n/g, "\n");
  const after = textOf(current).replace(/\r\n/g, "\n");
  const oldLines = before.split("\n"),
    newLines = after.split("\n");
  const counts = (lines) => {
    const map = new Map();
    for (const line of lines) map.set(line, (map.get(line) || 0) + 1);
    return map;
  };
  const difference = (lines, other) => {
    const rows = [];
    let count = 0;
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index],
        remaining = other.get(line) || 0;
      if (remaining) other.set(line, remaining - 1);
      else {
        count++;
        if (rows.length < limit) rows.push({ number: index + 1, text: line });
      }
    }
    return { rows, count };
  };
  return {
    identical: before === after,
    removed: difference(oldLines, counts(newLines)),
    added: difference(newLines, counts(oldLines)),
  };
}
