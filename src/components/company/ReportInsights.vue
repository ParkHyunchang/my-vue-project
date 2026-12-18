<template>
  <section
    class="report-insights"
    aria-label="보고서 요약과 변경 비교"
  >
    <section class="report-summary">
      <h4>{{ briefing.modern ? "핵심 요약" : "이전 보고서" }}</h4>
      <p
        v-if="!briefing.modern && briefing.summary"
        class="hint"
      >
        원문에 적힌 요약이나 결론을 발췌했습니다.
      </p>
      <MarkdownView
        v-if="briefing.summary"
        :text="briefing.summary"
      />
      <p v-else>
        보고서에서 명확한 결론을 찾지 못했습니다. 아래 원문을 읽어보세요.
        구체적인 제안이 없다면 ‘다시 제안받기’로 재검토 의견을 작성할 수 있습니다.
      </p>
    </section>
    <div class="briefing-sections">
      <section
        v-if="briefing.result"
        class="report-result"
      >
        <h4>업무 결과 <small v-if="!briefing.modern">· 원문 발췌</small></h4>
        <MarkdownView :text="briefing.result" />
      </section>
      <section
        v-if="briefing.recommendation"
        class="report-recommendation"
      >
        <h4>추천과 근거 <small v-if="!briefing.modern">· 원문 발췌</small></h4>
        <MarkdownView :text="briefing.recommendation" />
      </section>
    </div>
    <details class="report-compare">
      <summary>
        이전 회차와 비교
        <span v-if="revisions.length">· {{ revisions.length }}개 회차</span>
      </summary>
      <p v-if="!revisions.length">
        이 역할의 이전 보고서가 없습니다.
      </p>
      <template v-else>
        <label>비교할 이전 회차<select v-model="selectedKey">
          <option
            v-for="entry in revisions"
            :key="entry.key"
            :value="entry.key"
          >
            {{ entry.revision }}회차{{
              entry.recordedAt ? " · " + localTime(entry.recordedAt) : ""
            }}
          </option>
        </select></label>
        <p class="hint">
          선택한 이전 회차 → 현재 보고서. 줄의 내용과 등장 횟수를 비교하며, 순서
          이동은 추가·삭제로 세지 않습니다.
        </p>
        <details v-if="previous?.request">
          <summary>이전 회차 수정 지시</summary>
          <p class="request">
            {{ previous.request }}
          </p>
        </details>
        <p
          v-if="comparison.identical"
          role="status"
        >
          이전 회차와 내용이 같습니다.
        </p>
        <p
          v-else-if="!comparison.added.count && !comparison.removed.count"
          role="status"
        >
          줄의 내용은 같고 순서만 달라졌습니다.
        </p>
        <div
          v-else
          class="changes"
        >
          <section class="removed">
            <h4>삭제된 줄 · {{ comparison.removed.count }}개</h4>
            <ul>
              <li
                v-for="line in comparison.removed.rows"
                :key="line.number"
              >
                <span class="line-number">이전 {{ line.number }}행 · −</span><del>{{ excerpt(line.text) || "(빈 줄)" }}</del>
              </li>
            </ul>
            <p v-if="comparison.removed.count > comparison.removed.rows.length">
              처음 {{ comparison.removed.rows.length }}개만 표시합니다. 전체
              내용은 원문과 이전 회차에서 확인하세요.
            </p>
          </section>
          <section class="added">
            <h4>추가된 줄 · {{ comparison.added.count }}개</h4>
            <ul>
              <li
                v-for="line in comparison.added.rows"
                :key="line.number"
              >
                <span class="line-number">현재 {{ line.number }}행 · +</span><ins>{{ excerpt(line.text) || "(빈 줄)" }}</ins>
              </li>
            </ul>
            <p v-if="comparison.added.count > comparison.added.rows.length">
              처음 {{ comparison.added.rows.length }}개만 표시합니다. 전체
              내용은 원문과 이전 회차에서 확인하세요.
            </p>
          </section>
        </div>
      </template>
    </details>
  </section>
</template>
<script setup>
/* global defineProps */
import { computed, ref, watch } from "vue";
import {
  reportBriefing,
  roleRevisions,
  compareReportLines,
} from "@/utils/companyInsights";
import MarkdownView from "@/components/common/MarkdownView.vue";
const localTime = (value) =>
  Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("ko-KR", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "Asia/Seoul",
      })
    : "시각 미확인";
const props = defineProps({
  task: { type: Object, required: true },
  role: { type: String, required: true },
});
const report = computed(
  () => props.task.steps?.find((step) => step.role === props.role)?.report || ""
);
const briefing = computed(() => reportBriefing(report.value));
const revisions = computed(() => roleRevisions(props.task, props.role));
const selectedKey = ref("");
watch(
  () => [props.task.id, props.task.version, props.role],
  () => {
    selectedKey.value = revisions.value[0]?.key || "";
  },
  { immediate: true }
);
const previous = computed(
  () =>
    revisions.value.find((entry) => entry.key === selectedKey.value) ||
    revisions.value[0]
);
const comparison = computed(() =>
  compareReportLines(previous.value?.report, report.value)
);
const excerpt = (value) =>
  value.length > 1200
    ? value.slice(0, 1200) + "… (긴 문장 일부 표시 · 원문 참조)"
    : value;
</script>
<style scoped>
.report-insights {
  margin: 0 0 16px;
  min-width: 0;
  color: var(--text-primary);
}
.report-summary,
.report-result,
.report-recommendation,
.report-compare {
  padding: 14px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  background: var(--surface-2);
  margin: 10px 0;
}
.report-summary {
  border-left: 3px solid var(--accent);
}
.briefing-sections > section {
  min-width: 0;
}
.report-insights :deep(.md-body) {
  font-size: 14px;
  line-height: 1.8;
  overflow-wrap: anywhere;
  min-width: 0;
}
.report-insights :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
}
h4 small {
  font-size: 12px;
  font-weight: 400;
  color: var(--text-secondary);
}
@media (max-width: 800px) {
  .briefing-sections {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
h4 {
  margin: 0 0 10px;
  font-size: 15px;
}
p,
li {
  font-size: 13px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
ul {
  padding-left: 20px;
  margin: 8px 0;
}
.hint,
.line-number {
  color: var(--text-secondary);
  font-size: 12px;
}
summary {
  min-height: 44px;
  padding: 10px 0;
  cursor: pointer;
  font-weight: 600;
}
label {
  display: grid;
  gap: 8px;
  font-size: 13px;
}
select {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 10px;
  border: 1px solid var(--input-border);
  border-radius: var(--radius-control);
  background: var(--input-bg);
  color: var(--input-text);
}
summary:focus-visible,
select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.changes {
  display: grid;
  gap: 12px;
}
.changes section {
  min-width: 0;
  padding: 12px;
  border-radius: var(--radius-control);
  background: var(--surface);
}
.removed {
  border-left: 3px solid var(--danger-color);
}
.added {
  border-left: 3px solid var(--accent);
}
.changes ul {
  list-style: none;
  padding: 0;
}
.changes li {
  padding: 8px 0;
  border-bottom: 1px solid var(--card-border);
  white-space: pre-wrap;
}
.line-number {
  display: block;
}
ins {
  text-decoration: none;
}
.request {
  white-space: pre-wrap;
}
</style>
