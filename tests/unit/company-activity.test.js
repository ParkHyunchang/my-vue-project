import { reportChoices, attentionReason, activityLog } from "@/utils/companyActivity";

const report = "## 결론\n1. 일반 항목\n~~~\n선택안 9 | 예시\n~~~\n선택안 1 | 요금제 A\n| 선택안 2 | 요금제 B |";
const task = { status: "ACTIVE", steps: [{role:"PLANNING", report}] };

test("only explicit choices in the latest completed role need a decision", () => {
  expect(reportChoices(report)).toEqual(["선택안 1 | 요금제 A", "선택안 2 | 요금제 B"]);
  expect(attentionReason(task)).toBe("방향 선택");
  expect(attentionReason({...task, steps:[...task.steps, {role:"DESIGN",report:"## 요약"}]})).toBe("");
  expect(attentionReason({...task, activities:[{action:"DECIDE"}]})).toBe("");
  expect(attentionReason({...task, revisionBrief:"PLANNING: [방향 확정] 요금제 A"})).toBe("");
});

test("failure, review and closed tasks take precedence over choices", () => {
  expect(attentionReason({...task, activities:[{action:"RUN_FAILED"}]})).toBe("실행 실패");
  expect(attentionReason({...task, status:"REVIEW"})).toBe("최종 승인");
  for (const status of ["CANCELED", "APPROVED"]) expect(attentionReason({...task,status})).toBe("");
});

test("legacy snapshots are not labelled as rework and exact actions are not duplicated", () => {
  const old = {createdAt:"2026-01-01",history:[{revision:1,recordedAt:"2026-01-02"}]};
  expect(activityLog(old).map(e=>e.action)).toEqual(["SNAPSHOT","CREATE"]);
  const activities = [{action:"CREATE",recordedAt:old.createdAt},{action:"DECIDE",recordedAt:"2026-01-02",revision:1}];
  expect(activityLog({...old, activities}).map(e=>e.action)).toEqual(["DECIDE","CREATE"]);
  expect(activities[0].action).toBe("CREATE");
});
