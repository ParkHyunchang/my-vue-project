import {
  reportSummary,
  roleRevisions,
  compareReportLines,
  hasBriefing,
  reportBriefing,
} from "@/utils/companyInsights";

test("extracts only three actual summary bullets and stops at next section", () => {
  expect(
    reportSummary(
      "# 결과\n## 핵심 요약\n- 첫째\n- 둘째\n- 셋째\n- 넷째\n## 이후\n- 제외"
    )
  ).toEqual({ label: "핵심 요약", items: ["첫째", "둘째", "셋째"] });
});
test("legacy excerpts are labelled and fenced examples are excluded", () => {
  expect(
    reportSummary("```md\n## 핵심 요약\n- 예시\n```\n# 결과\n1. 실제 결과")
  ).toEqual({ label: "원문 발췌", items: [] });
  expect(reportSummary("## 핵심 요약\n## 다른 항목\n- 본문").items).toEqual([]);
  expect(reportSummary(null).items).toEqual([]);
});
const modernReport =
  "## 핵심 요약\n- 검증 6건 통과\n## 업무 결과\n**산출물:** 회귀 테스트 6개를 추가했습니다.\n## 추천과 근거\n- 이유: 회귀 방지\n- 위험: 시각 검증 미수행\n- 다음 행동: 모바일 확인\n## 대표 결정 사항\n결정 불필요 · 검증 결과를 전달합니다.";
test("new briefing exposes real result and rationale, excluding decision section", () => {
  expect(hasBriefing(modernReport)).toBe(true);
  const briefing = reportBriefing(modernReport);
  expect(briefing.result).toContain("**산출물:**");
  expect(briefing.recommendation).toContain("시각 검증 미수행");
  expect(JSON.stringify(briefing)).not.toContain("결정 불필요");
});
test("only valid ordered four-section briefings permit collapsed original", () => {
  expect(
    hasBriefing(
      modernReport.replace(
        "결정 불필요 · 검증 결과를 전달합니다.",
        "어느 방향으로 진행할까요?\n선택안 1 | 개선 [추천]\n선택안 2 | 유지"
      )
    )
  ).toBe(true);
  expect(
    hasBriefing(modernReport.replace("## 업무 결과", "## 작업 질문"))
  ).toBe(false);
  expect(
    hasBriefing(modernReport.replace("- 검증 6건 통과", "- A\n- B\n- C\n- D"))
  ).toBe(false);
  expect(
    hasBriefing(
      modernReport.replace("결정 불필요 · 검증 결과를 전달합니다.", "미정")
    )
  ).toBe(false);
});
test("legacy checklists and instructions never become claimed results", () => {
  const checklist =
    "# 작업 안내\n- 화면을 확인하세요\n- 어떤 화면이 필요한가요?\n## 검토 결과\n- [ ] 테스트를 작성하세요\n## 결론\n결과를 정리하세요";
  expect(reportBriefing(checklist)).toEqual({
    modern: false,
    summary: "",
    result: "",
    recommendation: "",
  });
  expect(hasBriefing(checklist)).toBe(false);
  expect(reportSummary(checklist).items).toEqual([]);
});
test("legacy explicit conclusion and recommendation retain their original markdown", () => {
  const result = reportBriefing(
    "## 결론\n**안 A**가 적합합니다.\n## 추천\n- 캐시를 권장합니다.\n## 체크리스트\n- API를 작성하세요"
  );
  expect(result.summary).toBe("**안 A**가 적합합니다.");
  expect(result.recommendation).toBe("- 캐시를 권장합니다.");
  expect(result.result).toBe("");
});
test("selects only matching completed role revisions newest first", () => {
  const result = roleRevisions(
    {
      history: [
        { revision: 1, steps: [{ role: "DESIGN", report: "old" }] },
        { revision: 3, steps: [{ role: "PLANNING", report: "other" }] },
        { revision: 2, steps: [{ role: "DESIGN", report: "new" }] },
      ],
    },
    "DESIGN"
  );
  expect(result.map((entry) => entry.report)).toEqual(["new", "old"]);
});
test("reports real additions and removals including duplicate occurrences", () => {
  const diff = compareReportLines(
    "same\nrepeat\nrepeat\nold",
    "same\nrepeat\nnew"
  );
  expect(diff.removed.rows).toEqual([
    { number: 3, text: "repeat" },
    { number: 4, text: "old" },
  ]);
  expect(diff.added.rows).toEqual([{ number: 3, text: "new" }]);
});
test("distinguishes identical content from moved lines and retains exact whitespace", () => {
  expect(compareReportLines("a\r\nb", "a\nb").identical).toBe(true);
  const moved = compareReportLines("a\nb", "b\na");
  expect(moved.identical).toBe(false);
  expect(moved.added.count).toBe(0);
  expect(compareReportLines("a", " a").added.rows[0].text).toBe(" a");
});
test("bounds displayed rows while counting all changes in long reports", () => {
  const report = Array.from(
    { length: 10000 },
    (_, index) => "line " + index
  ).join("\n");
  const diff = compareReportLines("before", report);
  expect(diff.added.count).toBe(10000);
  expect(diff.added.rows).toHaveLength(80);
  expect(diff.removed.count).toBe(1);
});
