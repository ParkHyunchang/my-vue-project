const plain = text => text.replace(/\*\*|__|`/g, "").trim();

export function reportChoices(report) {
  const candidates = new Set();
  let fence = "";
  for (const raw of (report || "").split(/\r?\n/)) {
    const marker = raw.match(/^\s*(```|~~~)/)?.[1];
    if (marker) {
      if (!fence || fence === marker) fence = fence ? "" : marker;
      continue;
    }
    if (fence) continue;
    const line = plain(raw.replace(/^\s*(?:[-*]\s+|#{1,6}\s+|\d+[.)]\s+)?/, ""));
    if (/^선택안\s*\d+\s*\|\s*\S/.test(line)) candidates.add(line);
    else if (/^\|.+\|$/.test(line)) {
      const cells = line.slice(1, -1).split("|").map(plain).filter(Boolean);
      if (cells.length > 1 && /^선택안\s*\d+$/.test(cells[0]))
        candidates.add(cells[0] + " | " + cells.slice(1).join(" · "));
    }
  }
  return [...candidates];
}

export function attentionReason(task) {
  if (task.status === "REVIEW") return "최종 승인";
  if (task.status !== "ACTIVE") return "";
  const latest = task.activities?.at(-1);
  if (latest?.action === "RUN_FAILED" || (!latest && task.feedback?.startsWith("역할 실행에 실패")))
    return "실행 실패";
  const last = task.steps?.filter(step => step.report?.trim()).at(-1);
  if (!last || !reportChoices(last.report).length) return "";
  if (["REWORK", "DECIDE"].includes(latest?.action)) return "";
  if (task.revisionBrief?.split("\n").some(line => line.startsWith(last.role + ": [방향 확정]")))
    return "";
  return "방향 선택";
}

export function activityLog(task) {
  const events = [...(task.activities || [])];
  const actions = new Set(events.map(event => event.action));
  const revisions = new Set(events.map(event => event.revision));
  if (task.createdAt && !actions.has("CREATE"))
    events.unshift({action:"CREATE", recordedAt:task.createdAt});
  for (const entry of task.history || []) {
    if (!revisions.has(entry.revision))
      events.push({action:"SNAPSHOT", revision:entry.revision, recordedAt:entry.recordedAt});
  }
  if (task.updatedAt && !task.activities?.length) {
    const end = {APPROVED:"APPROVE", CANCELED:"CANCEL", CANCELLED:"CANCEL"}[task.status];
    if (end) events.push({action:end, recordedAt:task.updatedAt});
  }
  return events.reverse().sort((a,b) =>
    (Date.parse(b.recordedAt) || 0) - (Date.parse(a.recordedAt) || 0)
  );
}
