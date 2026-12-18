<template>
  <section
    class="planning-reply role-feedback"
    :data-role="activeRole"
    aria-label="역할별 결과 검토"
  >
    <div class="report-heading">
      <h3>{{ roleLabel(activeRole) }}부 업무 보고</h3>
      <label class="field">검토할 역할<select
        :value="activeRole"
        :disabled="disabled"
        @change="selectRole($event.target.value)"
      >
        <option
          v-for="step in completedSteps"
          :key="step.role"
          :value="step.role"
        >
          {{ roleLabel(step.role) }}
        </option>
      </select></label>
    </div>
    <div class="reading">
      <ReportInsights
        :key="activeRole"
        :task="task"
        :role="activeRole"
      />
      <details
        :key="'original-' + activeRole"
        class="original"
        :open="!hasBriefing(report)"
      >
        <summary>{{ roleLabel(activeRole) }} 보고서 원문</summary>
        <small class="hint">제공자
          {{
            completedSteps.find((step) => step.role === activeRole)?.provider ||
              "확인 필요"
          }}</small>
        <div
          ref="reportElement"
          class="report"
          @mouseup="captureQuote"
          @keyup="captureQuote"
          @touchend="captureQuote"
        >
          <MarkdownView :text="report" />
        </div>
        <button
          type="button"
          class="secondary"
          :disabled="disabled"
          @click="captureQuote"
        >
          원문에서 선택한 텍스트 인용
        </button>
        <p class="hint">
          원문에서 텍스트를 선택하면 인용할 수 있습니다. 모바일에서는 길게 눌러
          선택한 후 버튼을 누르세요.
        </p>
      </details>
    </div>
    <fieldset :disabled="disabled">
      <legend>대표 결정 사항</legend>
      <p class="decision-question">
        {{
          decision.question ||
            (options.length
              ? "어떤 방향으로 진행할까요?"
              : "이 보고서에는 결정할 사항이 명시되지 않았습니다.")
        }}
      </p>
      <p class="hint">
        {{
          options.length
            ? "한 가지를 선택한 뒤 아래에서 방향을 확정하세요."
            : decision.optional
              ? "회신 없이 다음 단계로 진행할 수 있습니다."
              : "무엇을 결정해야 할지 불분명하면 다시 제안받기를 눌러 재검토를 요청하세요."
        }}
      </p>
      <label
        v-for="(option, index) in options"
        :key="option"
        class="choice"
      ><input
        v-model="selected"
        type="radio"
        :name="radioName"
        :value="String(index)"
      ><span class="card-body">
        <strong>{{ optionTitle(option) }}
          <span
            v-if="recommended.test(option)"
            class="recommended-tag"
          >{{ roleLabel(activeRole) }}부 추천</span>
        </strong>
        <span>{{
          option.replace(optionPrefix, "").replace(recommended, "")
        }}</span>
      </span></label>
      <label class="choice"><input
        v-model="selected"
        type="radio"
        :name="radioName"
        value="manual"
      ><span class="card-body">직접 방향 입력</span></label>
      <label
        v-if="selected === 'manual'"
        class="field"
      >선택할 방향<input
        v-model="manual"
        maxlength="3000"
        placeholder="원하는 방향을 한 문장으로 적어주세요."
      ></label>
      <div
        v-if="quote"
        class="quote"
      >
        <strong>원문 인용</strong>
        <blockquote>{{ quote }}</blockquote>
        <button
          type="button"
          class="secondary"
          @click="quote = ''"
        >
          인용 지우기
        </button>
      </div>
      <button
        type="button"
        class="secondary retry"
        @click="requestAlternative"
      >
        다시 제안받기
      </button>
      <label class="field">자유 의견 · 재검토 요청<textarea
        ref="opinionInput"
        v-model="opinion"
        maxlength="3000"
        rows="3"
        placeholder="추가할 조건, 반대 의견 또는 수정이 필요한 부분을 적어주세요."
      />
      </label>
      <p
        class="length"
        :class="{ error: payload.length > 3000 }"
        aria-live="polite"
      >
        전달할 내용 {{ payload.length.toLocaleString() }} / 3,000자
        <span v-if="payload.length > 3000">· 선택·인용·의견의 합계를 줄여주세요.</span>
      </p>
      <p
        v-if="message"
        role="status"
      >
        {{ message }}
      </p>
      <p
        class="hint"
        role="status"
      >
        {{ draftNotice }}
      </p>
      <p class="effects">
        회신을 {{ roleLabel(activeRole) }}부에 보내고 해당 역할의 AI 작업을 한
        번 다시 실행합니다. 새 결과는 이곳에서 확인할 수 있습니다. 이전 결과는
        이력에 보관됩니다.
      </p>
      <label class="reply-consent">
        <input
          v-model="replyConsent"
          type="checkbox"
          :disabled="disabled"
        >
        <span>회신·업무 지시·앞선 결과를 연결된 외부 AI 제공자에게 전달하고, AI를
          한 번 실행하는 데 동의합니다.</span>
      </label>
      <p
        v-if="!canRun"
        class="hint"
      >
        현재 AI를 실행할 수 없습니다. 호출 한도와 업무 상태를 확인하거나
        아래에서 회신만 저장하세요.
      </p>
      <p
        v-if="
          activeRole === 'DEVELOPMENT' ||
            (choiceOnly && successor?.role === 'DEVELOPMENT')
        "
        class="hint"
      >
        개발 AI 실행은 분석 보고서를 만듭니다. 실제 파일 변경이나 코드 실행은
        하지 않습니다.
      </p>
      <div class="actions reply-run-actions">
        <button
          type="button"
          :disabled="disabled || !valid || !canRun || !replyConsent"
          @click="submit('REWORK', true)"
        >
          회신하고 다시 작업
        </button>
        <button
          v-if="choiceOnly && successor"
          type="button"
          class="secondary"
          :disabled="disabled || !valid || !canRun || !replyConsent"
          @click="submit('DECIDE', true)"
        >
          회신하고 다음 단계 실행
        </button>
      </div>
      <p
        v-if="choiceOnly && successor"
        class="hint"
      >
        다음 단계 실행은 {{ roleLabel(activeRole) }}부 결과를 유지하고 선택한
        방향을 저장한 뒤, {{ roleLabel(successor.role) }}부 AI를 한 번
        실행합니다.
      </p>
      <details class="save-only">
        <summary>AI 실행 없이 회신만 저장</summary>
        <p class="save-only-hint">
          회신만 저장하려면 아래 버튼을 사용하세요. AI는 실행하지 않습니다. 재검토
          요청은 현재 역할부터, 방향 선택은 후속 역할의 현재 결과만 초기화합니다.
        </p>
        <div class="actions">
          <button
            type="button"
            class="secondary"
            :disabled="disabled || !valid"
            @click="submit('REWORK')"
          >
            재검토 요청
          </button><button
            type="button"
            class="secondary"
            :disabled="disabled || !valid || !direction"
            @click="submit('DECIDE')"
          >
            선택한 방향 저장
          </button>
        </div>
      </details>
    </fieldset>
  </section>
</template>
<script setup>
/* global defineProps, defineEmits, defineExpose */
import { computed, ref, watch } from "vue";
import MarkdownView from "@/components/common/MarkdownView.vue";
import ReportInsights from "./ReportInsights.vue";
import { decisionOf } from "@/utils/companyActivity";
import { hasBriefing } from "@/utils/companyInsights";
const props = defineProps({
  task: { type: Object, required: true },
  disabled: Boolean,
  canRun: Boolean,
  draftKey: { type: String, default: "" },
});
const emit = defineEmits(["reply", "dirty"]);
const replyConsent = ref(false);
const selected = ref(""),
  manual = ref(""),
  opinion = ref(""),
  quote = ref(""),
  message = ref(""),
  reportElement = ref(null);
const completedSteps = computed(() =>
  (props.task.steps || []).filter((step) => step.report?.trim())
);
const activeRole = ref(completedSteps.value.at(-1)?.role || "PLANNING");
watch(
  () => [props.task.id, props.task.version, props.draftKey, activeRole.value],
  () => {
    replyConsent.value = false;
  }
);
const successor = computed(() => {
  const steps = props.task.steps || [];
  const index = steps.findIndex((step) => step.role === activeRole.value);
  return index >= 0 ? steps[index + 1] : null;
});
const drafts = ref({});
const draftNotice = ref("");
let restoring = false;
function restoreRole() {
  restoring = true;
  const draft = drafts.value[activeRole.value] || {};
  selected.value = draft.selected || "";
  manual.value = draft.manual || "";
  opinion.value = draft.opinion || "";
  quote.value = draft.quote || "";
  message.value = "";
  restoring = false;
}
function saveDraft() {
  if (restoring) return;
  drafts.value[activeRole.value] = {
    selected: selected.value,
    manual: manual.value,
    opinion: opinion.value,
    quote: quote.value,
  };
  if (!props.draftKey) {
    draftNotice.value =
      "역할을 바꿔도 의견은 유지됩니다. 이 화면을 벗어나면 보존되지 않습니다.";
    return;
  }
  try {
    sessionStorage.setItem(
      props.draftKey,
      JSON.stringify({ activeRole: activeRole.value, roles: drafts.value })
    );
    draftNotice.value =
      "이 탭에 역할별 회신을 임시 저장했습니다. 아직 전달하지 않았습니다.";
  } catch {
    draftNotice.value =
      "임시 저장을 사용할 수 없습니다. 화면을 벗어나기 전에 의견을 복사해 주세요.";
  }
}
watch(
  () => props.draftKey,
  (key) => {
    drafts.value = {};
    activeRole.value = completedSteps.value.at(-1)?.role || "PLANNING";
    draftNotice.value = key
      ? "작성한 회신은 이 탭에 임시 저장됩니다."
      : "이 화면을 벗어나면 회신 초안이 보존되지 않습니다.";
    if (key) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) || "null");
        for (const step of completedSteps.value) {
          const draft = saved?.roles?.[step.role];
          if (
            draft &&
            ["selected", "manual", "opinion", "quote"].every(
              (field) =>
                typeof draft[field] === "string" && draft[field].length <= 3000
            )
          )
            drafts.value[step.role] = draft;
        }
        if (
          completedSteps.value.some((step) => step.role === saved?.activeRole)
        )
          activeRole.value = saved.activeRole;
        if (Object.keys(drafts.value).length)
          draftNotice.value =
            "이 탭에 저장된 역할별 회신을 복원했습니다. 아직 전달하지 않았습니다.";
      } catch {
        draftNotice.value =
          "임시 저장 내용을 읽지 못했습니다. 새 의견은 이 화면에서 작성할 수 있습니다.";
      }
    }
    restoreRole();
  },
  { immediate: true }
);
watch([selected, manual, opinion, quote], saveDraft, { flush: "sync" });
const roleLabel = (role) =>
  ({
    PLANNING: "기획",
    DESIGN: "디자인",
    DEVELOPMENT: "개발",
    VERIFICATION: "검증",
  }[role] || role);
const report = computed(
  () =>
    completedSteps.value.find((step) => step.role === activeRole.value)
      ?.report || ""
);
function selectRole(role) {
  if (
    props.disabled ||
    !completedSteps.value.some((step) => step.role === role)
  )
    return;
  saveDraft();
  activeRole.value = role;
  restoreRole();
  saveDraft();
}
defineExpose({ selectRole });
const radioName = computed(
  () =>
    `planning-direction-${props.task.id}-${props.task.version}-${activeRole.value}`
);
const optionPrefix = /^(선택안\s*\d+)\s*\|\s*(?=\S)/;
const optionTitle = (option) => option.match(optionPrefix)?.[1];
const recommended = /\s*\[추천\]\s*$/;
const decision = computed(() => decisionOf(report.value));
const options = computed(() => decision.value.options);
const opinionInput = ref(null);
function requestAlternative() {
  if (props.disabled) return;
  const focus = {
    PLANNING:
      "각 대안의 대상, 비용, 기대 효과와 위험을 비교하고 가장 적합한 안을 추천해 주세요.",
    DESIGN:
      "화면별 배치와 실제 사용 흐름을 PC와 모바일로 나누고 차이를 설명해 주세요.",
    DEVELOPMENT:
      "구현 방법별 작업 범위, 의존성, 위험과 검증 방법을 비교해 주세요.",
    VERIFICATION:
      "발견한 문제와 근거, 미확인 항목, 수정 우선순위와 승인 가능 여부를 구분해 주세요.",
  }[activeRole.value];
  const text =
    "기존 지시를 바탕으로 실제 결과와 새로운 대안을 제시해 주세요. " +
    focus +
    " 제가 결정할 질문과 구체적인 선택지, 추천 이유를 명시해 주세요.";
  if (
    selected.value &&
    !window.confirm("선택해 둔 방향을 해제하고 재검토 의견을 작성할까요?")
  )
    return;
  if (!opinion.value.includes(text)) {
    const combined = [opinion.value, text].filter(Boolean).join("\n");
    if (combined.length + quote.value.length + 20 > 3000) {
      message.value = "입력한 내용을 줄인 뒤 다시 시도하세요.";
      return;
    }
    opinion.value = combined;
  }
  selected.value = "";
  manual.value = "";
  message.value =
    "의견을 확인한 뒤 회신하고 다시 작업을 눌러주세요. 아직 전송하지 않았습니다.";
  opinionInput.value?.focus();
}
const direction = computed(() =>
  selected.value === "manual"
    ? manual.value.trim()
    : selected.value !== ""
    ? options.value[Number(selected.value)] || ""
    : ""
);
const payload = computed(() =>
  [
    direction.value && `선택 방향: ${direction.value}`,
    quote.value.trim() && `원문 인용:\n${quote.value.trim()}`,
    opinion.value.trim() && `의견:\n${opinion.value.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n")
);
const valid = computed(() => !!payload.value && payload.value.length <= 3000);
const choiceOnly = computed(
  () =>
    !!direction.value &&
    selected.value !== "manual" &&
    !opinion.value.trim() &&
    !quote.value.trim()
);
watch(
  () =>
    !!(selected.value || manual.value || opinion.value || quote.value) ||
    Object.values(drafts.value).some((draft) =>
      Object.values(draft).some(Boolean)
    ),
  (value) => emit("dirty", value),
  { immediate: true }
);
function captureQuote() {
  if (props.disabled) return;
  const selection = window.getSelection();
  if (
    !selection ||
    !reportElement.value?.contains(selection.anchorNode) ||
    !reportElement.value.contains(selection.focusNode) ||
    !selection.toString().trim()
  ) {
    message.value = "원문에서 인용할 텍스트를 먼저 선택해 주세요.";
    return;
  }
  const text = selection.toString().trim();
  if (text.length > 3000) {
    message.value = "인용은 3,000자 이하로 선택해 주세요.";
    return;
  }
  quote.value = text;
  message.value = "선택한 원문을 인용에 담았습니다. 전송 전에 확인해 주세요.";
}
function submit(action, runAfter = false) {
  if (
    props.disabled ||
    !report.value.trim() ||
    !valid.value ||
    (runAfter && (!props.canRun || !replyConsent.value)) ||
    (runAfter &&
      action === "DECIDE" &&
      (!choiceOnly.value || !successor.value)) ||
    (action === "DECIDE" && !direction.value)
  )
    return;
  const roleIndex = (props.task.steps || []).findIndex(
    (step) => step.role === activeRole.value
  );
  const hasLater =
    roleIndex >= 0 &&
    props.task.steps.slice(roleIndex + 1).some((step) => step.report?.trim());
  if (
    Object.entries(drafts.value).some(
      ([role, draft]) =>
        role !== activeRole.value && Object.values(draft).some(Boolean)
    ) &&
    !window.confirm(
      "이번 회신을 보내면 다른 역할에 작성한 미전송 초안도 지워집니다. 계속할까요?"
    )
  )
    return;
  if (
    hasLater &&
    !window.confirm(
      action === "REWORK"
        ? "선택한 역할과 후속 역할의 현재 결과를 초기화하고 재검토를 요청할까요? 이전 결과는 이력에 보존됩니다."
        : "선택한 방향으로 후속 역할의 현재 결과를 초기화할까요? 선택한 역할의 결과와 이전 이력은 보존됩니다."
    )
  )
    return;
  emit("reply", action, payload.value, activeRole.value, runAfter);
}
</script>
<style scoped>
.planning-reply {
  margin: 20px 0;
  padding: 0;
  color: var(--text-primary);
}
.save-only {
  margin-top: 16px;
  border-top: 1px solid var(--card-border);
  font-size: 14px;
}
.report-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.report-heading .field {
  display: flex;
  align-items: center;
  white-space: nowrap;
  margin: 0;
  color: var(--text-secondary);
}
.report-heading select {
  width: auto;
}
.reading {
  min-width: 0;
}
h3 {
  font-size: 20px;
  margin: 0;
}
p {
  font-size: 13px;
  line-height: 1.75;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
.original {
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  padding: 0 14px;
  margin: 16px 0;
}
summary {
  min-height: 44px;
  padding: 12px 0;
  font-weight: 700;
  cursor: pointer;
}
.report {
  max-height: 480px;
  overflow: auto;
  overflow-wrap: anywhere;
}
.report :deep(.md-body) {
  min-width: 0;
}
.report :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
}
fieldset {
  border: 1px solid var(--card-border);
  border-radius: var(--radius-card);
  padding: 12px 18px 18px;
  margin: 12px 0 0;
  min-width: 0;
  align-self: start;
}
legend {
  font-size: 14px;
  font-weight: 700;
  padding: 0 6px;
  color: var(--accent);
}
.decision-question {
  margin: 0 0 6px;
  font-size: 18px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.5;
  word-break: keep-all;
}
.recommended-tag {
  display: inline-block;
  border-radius: 6px;
  background: var(--accent-dim);
  color: var(--accent);
  padding: 3px 8px;
  margin-left: 6px;
  font-size: 12px;
}
button.retry {
  width: 100%;
  color: var(--accent);
}
.choice {
  position: relative;
  display: block;
  margin: 10px 0;
  cursor: pointer;
}
.card-body {
  display: grid;
  gap: 5px;
  box-sizing: border-box;
  padding: 14px;
  min-height: 52px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  background: var(--surface-2);
  color: var(--text-primary);
  font-size: 15px;
  line-height: 1.6;
  word-break: keep-all;
  overflow-wrap: anywhere;
}
.card-body strong {
  font-size: 13px;
  color: var(--text-secondary);
}
.choice input {
  position: absolute;
  inset: 0;
  margin: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: inherit;
}
.choice input:focus-visible + .card-body {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.choice input:checked + .card-body {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface));
}
.choice input:checked + .card-body::after {
  content: "✓ 선택됨";
  justify-self: start;
  border-radius: 6px;
  padding: 2px 8px;
  background: var(--accent);
  color: var(--text-on-accent);
  font-size: 12px;
  font-weight: 700;
}
.choice input:disabled {
  cursor: not-allowed;
}
.field {
  display: grid;
  gap: 8px;
  font-size: 13px;
  margin: 16px 0;
}
select,
textarea,
input:not([type="radio"]):not([type="checkbox"]) {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 12px;
  background: var(--input-bg);
  color: var(--input-text);
  border: 1px solid var(--input-border);
  border-radius: var(--radius-control);
  font: inherit;
}
textarea {
  resize: vertical;
}
.quote {
  padding: 14px;
  background: var(--surface-2);
  border-radius: var(--radius-control);
}
blockquote {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 10px 0;
  font-size: 13px;
  color: var(--text-secondary);
}
.hint,
.length {
  font-size: 12px;
  color: var(--text-muted);
}
.error {
  color: var(--danger-color);
}
.effects {
  border-top: 1px solid var(--card-border);
  margin: 16px 0;
  padding-top: 10px;
}
.reply-consent {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-height: 44px;
  margin: 12px 0;
  font-size: 13px;
  line-height: 1.7;
  cursor: pointer;
}
.reply-consent input {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  margin: 2px 0 0;
  accent-color: var(--accent);
}
.reply-run-actions {
  margin: 12px 0;
}
.save-only-hint {
  margin-top: 20px;
  border-top: 1px solid var(--card-border);
  padding-top: 14px;
}
.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.actions button {
  flex: 1 1 auto;
}
@container report-area (min-width: 850px) {
  .planning-reply {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(330px, 35%);
    column-gap: 24px;
  }
  .report-heading {
    grid-column: 1 / -1;
  }
  fieldset {
    margin-top: 0;
  }
}
button {
  min-height: 44px;
  padding: 10px 16px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  background: var(--accent);
  color: var(--text-on-accent);
  font-weight: 700;
  cursor: pointer;
}
button.secondary {
  background: var(--surface-2);
  color: var(--text-primary);
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
button:focus-visible,
summary:focus-visible,
input:focus-visible,
textarea:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
@media (max-width: 800px) {
  .report-heading h3 {
    font-size: 17px;
  }
  .report-heading .field {
    font-size: 12px;
    gap: 4px;
  }
  .report-heading select {
    padding: 8px;
  }
  fieldset {
    padding: 10px 12px 14px;
  }
  .decision-question {
    font-size: 16px;
  }
  textarea,
  .field input {
    font-size: 16px;
  }
  .actions {
    flex-direction: column;
  }
  .actions button {
    width: 100%;
  }
  .report {
    max-height: none;
    overflow: visible;
  }
}
</style>
