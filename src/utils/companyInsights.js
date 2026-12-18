const textOf = (value) => (typeof value === "string" ? value : "");

const titles = ["핵심 요약", "업무 결과", "추천과 근거", "대표 결정 사항"];
function sectionsOf(report) {
  const sections = [];
  let section = null,
    fence = false;
  for (const line of textOf(report).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      if (section) section.lines.push(line);
      continue;
    }
    const heading = !fence && line.match(/^(#{1,2})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      section = { title: heading[2].replace(/\*\*/g, ""), lines: [] };
      sections.push(section);
    } else if (section) section.lines.push(line);
  }
  return sections.map((section) => ({
    ...section,
    text: section.lines.join("\n").trim(),
  }));
}
const bullets = (text) => {
  let fence = false;
  return text.split("\n").flatMap((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      return [];
    }
    const match = !fence && line.match(/^\s*[-*+]\s+(\S.*)$/);
    return match ? [match[1]] : [];
  });
};
const isGuidance = (line) =>
  /\?|？|\[[ xX]\]|체크리스트|작성하세요|제시하세요|정리하세요|검토하세요|확인하세요|답변하세요|포함하세요|설명하세요|작성하라|제시하라|검토하라|해야 합니다|해야 한다/.test(
    line
  );
const legacyContent = (section) =>
  (section?.text || "")
    .split(/\n\s*\n/)
    .filter(
      (block) =>
        block.trim() &&
        !block.split("\n").some(isGuidance) &&
        !/```|~~~/.test(block)
    )
    .join("\n\n");

export function reportBriefing(report) {
  const sections = sectionsOf(report);
  const get = (title) => sections.find((section) => section.title === title);
  const modern = titles.slice(0, 3).every((title) => get(title)?.text);
  if (modern)
    return {
      modern: true,
      summary: bullets(get("핵심 요약").text)
        .slice(0, 3)
        .map((item) => "- " + item)
        .join("\n"),
      result: get("업무 결과").text,
      recommendation: get("추천과 근거").text,
    };
  const conclusion = sections.find((section) =>
    /^(최종 결론|결론|핵심 결론|핵심 요약)$/.test(section.title)
  );
  const result = sections.find((section) =>
    /^(업무 결과|검토 결과|검증 결과|구현 결과|산출물)$/.test(section.title)
  );
  const recommendation = sections.find((section) =>
    /^(추천과 근거|추천|권고안|최종 추천|권고)$/.test(section.title)
  );
  return {
    modern: false,
    summary: legacyContent(conclusion),
    result: legacyContent(result),
    recommendation: legacyContent(recommendation),
  };
}

export function hasBriefing(report) {
  const sections = sectionsOf(report);
  const indexes = titles.map((title) =>
    sections.findIndex((section) => section.title === title)
  );
  if (
    indexes.some(
      (index, position) =>
        index < 0 || (position > 0 && index <= indexes[position - 1])
    )
  )
    return false;
  const selected = indexes.map((index) => sections[index]);
  const points = bullets(selected[0].text);
  if (
    points.length < 1 ||
    points.length > 3 ||
    !selected[1].text ||
    !selected[2].text
  )
    return false;
  const decision = selected[3].text.replace(/^\*\*/, "");
  if (/^결정 불필요/.test(decision)) return true;
  const lines = decision
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const options = lines.filter((line) =>
    /^(?:[-*]\s+)?선택안\s*\d+\s*\|\s*\S/.test(line)
  );
  return (
    lines.length > options.length && options.length >= 2 && options.length <= 4
  );
}

export function reportSummary(report) {
  const section = sectionsOf(report).find(
    (section) => section.title === "핵심 요약"
  );
  if (section)
    return { label: "핵심 요약", items: bullets(section.text).slice(0, 3) };
  const briefing = reportBriefing(report);
  return {
    label: "원문 발췌",
    items: briefing.summary
      ? briefing.summary.split("\n").filter(Boolean).slice(0, 3)
      : [],
  };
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
