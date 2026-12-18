import {
  reportSummary,
  roleRevisions,
  compareReportLines,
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
  ).toEqual({ label: "원문 발췌", items: ["실제 결과"] });
  expect(reportSummary("## 핵심 요약\n## 다른 항목\n- 본문").items).toEqual([]);
  expect(reportSummary(null).items).toEqual([]);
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
