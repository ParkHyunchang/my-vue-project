<template>
  <section
    class="planning-reply role-feedback"
    :data-role="activeRole"
    aria-label="역할별 결과 검토"
  >
    <h3>역할별 결과 검토</h3>
    <p>역할별 결과를 읽고 방향을 선택하거나 재검토 의견을 남겨주세요.</p>
    <label class="field">검토할 역할<select
      :value="activeRole"
      :disabled="disabled"
      @change="changeRole"
    >
      <option
        v-for="step in completedSteps"
        :key="step.role"
        :value="step.role"
      >
        {{ roleLabel(step.role) }}
      </option>
    </select></label>
    <details
      class="original"
      open
    >
      <summary>{{ roleLabel(activeRole) }} 보고서 원문</summary>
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
    <fieldset :disabled="disabled">
      <legend>진행할 방향</legend>
      <p class="hint">
        보고서에서 가져온 후보입니다. 카드 하나를 누르거나 직접 입력하세요.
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
        <strong v-if="optionTitle(option)">{{ optionTitle(option) }}</strong>
        <span>{{ option.replace(optionPrefix, "") }}</span>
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
      <label class="field">자유 의견 · 재검토 요청<textarea
        v-model="opinion"
        maxlength="3000"
        rows="4"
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
      <div class="effects">
        <p>
          <strong>역할 재검토:</strong> 선택한 역할부터 후속 역할의 현재 결과를
          초기화하고 다시 검토합니다.
        </p>
        <p>
          <strong>방향 선택:</strong> 선택한 역할의 결과는 유지하고 후속 역할 결과만
          초기화합니다. 마지막 역할이면 대표 검토 상태를 유지합니다.
        </p>
        <p>
          이전 결과는 이력에 보존됩니다. 의견을 전달해도 AI 실행·개발·배포가
          자동으로 시작되지는 않습니다.
        </p>
      </div>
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
          :disabled="disabled || !valid || !direction"
          @click="submit('DECIDE')"
        >
          선택한 방향으로 진행
        </button>
      </div>
    </fieldset>
  </section>
</template>
<script setup>
/* global defineProps, defineEmits */
import { computed, ref, watch } from "vue";
import MarkdownView from "@/components/common/MarkdownView.vue";
const props = defineProps({
  task: { type: Object, required: true },
  disabled: Boolean,
});
const emit = defineEmits(["reply", "dirty"]);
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
function changeRole(event) {
  if (selected.value || manual.value || opinion.value || quote.value) {
    if (
      !window.confirm("작성 중인 의견과 선택을 버리고 검토 역할을 바꿀까요?")
    ) {
      event.target.value = activeRole.value;
      return;
    }
  }
  activeRole.value = event.target.value;
  selected.value = "";
  manual.value = "";
  opinion.value = "";
  quote.value = "";
  message.value = "";
}
const radioName = computed(
  () =>
    `planning-direction-${props.task.id}-${props.task.version}-${activeRole.value}`
);
const plain = (text) =>
  text
    .replace(/\*\*|__/g, "")
    .replace(/`/g, "")
    .trim();
const optionPrefix = /^(선택안\s*\d+)\s*\|\s*(?=\S)/;
const optionTitle = (option) => option.match(optionPrefix)?.[1];
const options = computed(() => {
  const lines = report.value.split(/\r?\n/);
  const explicit = lines
    .map((line) => plain(line.replace(/^\s*(?:[-*]\s+|#{1,6}\s+)?/, "")))
    .filter((line) => /^선택안\s*\d+\s*\|\s*\S/.test(line));
  if (explicit.length) return [...new Set(explicit)];
  const candidates = [];
  let code = false;
  for (const raw of lines) {
    if (/^\s*(```|~~~)/.test(raw)) {
      code = !code;
      continue;
    }
    if (code) continue;
    const line = raw.trim();
    if (/^\d+[.)]\s+\S/.test(line) || /^#{1,6}\s+\S/.test(line))
      candidates.push(plain(line.replace(/^#{1,6}\s+/, "")));
    else if (/^\|.+\|$/.test(line) && !/^\|[\s:|-]+\|$/.test(line)) {
      const cells = line.slice(1, -1).split("|").map(plain).filter(Boolean);
      if (
        cells.length &&
        /선택안|대안|방안|옵션|^\d+[.)]?$/.test(cells[0]) &&
        !/^(선택안|대안|방안|옵션)$/.test(cells[0])
      )
        candidates.push(cells.join(" · "));
    }
  }
  return [...new Set(candidates)].filter(Boolean);
});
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
watch(
  () => !!(selected.value || manual.value || opinion.value || quote.value),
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
function submit(action) {
  if (
    props.disabled ||
    !report.value.trim() ||
    !valid.value ||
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
    hasLater &&
    !window.confirm(
      action === "REWORK"
        ? "선택한 역할과 후속 역할의 현재 결과를 초기화하고 재검토를 요청할까요? 이전 결과는 이력에 보존됩니다."
        : "선택한 방향으로 후속 역할의 현재 결과를 초기화할까요? 선택한 역할의 결과와 이전 이력은 보존됩니다."
    )
  )
    return;
  emit("reply", action, payload.value, activeRole.value);
}
</script>
<style scoped>
.planning-reply {
  margin: 20px 0;
  padding: 20px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-card);
  background: var(--surface);
  color: var(--text-primary);
}
h3 {
  font-size: 18px;
  margin: 0 0 10px;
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
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
legend {
  font-size: 15px;
  font-weight: 700;
  margin: 14px 0 8px;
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
input:not([type="radio"]) {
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
.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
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
@media (max-width: 600px) {
  .planning-reply {
    padding: 14px;
  }
  .actions {
    flex-direction: column;
  }
  .actions button {
    width: 100%;
  }
  .report {
    max-height: 360px;
  }
}
</style>
