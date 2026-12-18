<template>
  <section
    class="company-build"
    aria-label="자동 개발"
  >
    <header>
      <div>
        <p class="eyebrow">
          승인한 기획을 실제 서비스로
        </p>
        <h3>자동 개발</h3>
      </div>
      <button
        class="secondary"
        :disabled="disabled || loading || working"
        @click="load"
      >
        현황 새로고침
      </button>
    </header>
    <p>
      <strong>{{ task.title }}</strong> 업무의 승인된 기획과 보고서를 바탕으로
      개발합니다. 보고서 승인과 개발·공개 실행 승인은 별개입니다.
    </p>
    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      role="status"
    >
      {{ notice }}
    </p>
    <div
      class="build-status"
      role="status"
    >
      <strong>{{
        error
          ? "최신 상태 확인 필요"
          : data
            ? labels[data.status]
            : "상태 조회 중"
      }}</strong><span>{{
        data?.summary || "서버에서 확인한 진행 내용이 여기에 표시됩니다."
      }}</span>
    </div>
    <p
      v-if="error && data"
      class="hint"
    >
      마지막으로 확인한 기록입니다. 새로고침 전에는 실행할 수 없습니다.
    </p>
    <p
      v-if="data?.enabled === false"
      class="hint"
    >
      자동 개발 실행이 비활성화되어 있습니다. 운영 설정과 실행기 연결을
      확인하세요.
    </p>
    <p
      v-if="data?.status === 'QUEUED'"
      class="hint"
    >
      실행기 작업을 기다리고 있습니다. 대기 상태는 개발·공개 완료를 의미하지
      않습니다.
    </p>
    <template v-if="data">
      <form
        v-if="['NONE', 'FAILED', 'STOPPED', 'LIVE'].includes(data.status)"
        class="build-form"
        @submit.prevent="perform(primaryAction)"
      >
        <fieldset :disabled="locked || !data.enabled">
          <legend>
            {{
              data.status === "NONE"
                ? "개발할 프로젝트 선택"
                : data.status === "LIVE"
                  ? "공개 서비스 개선"
                  : "개발 다시 시도"
            }}
          </legend>
          <div
            v-if="data.status === 'NONE'"
            class="build-targets"
          >
            <label><input
              v-model="target"
              type="radio"
              value="apps"
              name="build-target"
            ><span><strong>독립 웹 도구</strong><small>별도 주소 /review/apps/{{ task.id }}/</small><small>계산·텍스트 가공·체크리스트·정보·검색 도구</small></span></label>
            <label><input
              v-model="target"
              type="radio"
              value="tools"
              name="build-target"
            ><span><strong>리뷰데스크 확장 기능</strong><small>통합 대상 /review/tools/{{ task.id }}/</small><small>리뷰데스크와 연결할 독립 기능 화면</small></span></label>
          </div>
          <p
            v-else
            class="build-target-label"
          >
            실행 대상: {{ targetLabel }} · 기존 대상을 유지합니다.
          </p>
          <p class="hint">
            회원·결제·데이터베이스·서버 코드 개발은 지원하지 않습니다.
            브라우저에서 동작하는 독립 웹앱 범위입니다.
          </p>
          <label class="instruction">{{
            data.status === "LIVE"
              ? "수정 지시 (필수)"
              : "추가 개발 요구사항 (선택)"
          }}<textarea
            v-model="instruction"
            rows="4"
            maxlength="2000"
            :required="data.status === 'LIVE'"
            placeholder="구체적인 기능, 입력과 출력, 화면 구성, 완료 조건을 적어주세요."
          />
          </label>
          <p class="hint">
            {{ instruction.length }} / 2,000자 · 비밀번호·인증키·개인정보를
            입력하지 마세요.
          </p>
          <p
            v-if="data.status === 'LIVE'"
            class="hint"
          >
            수정 작업 중에는 기존 공개 서비스를 유지하고, 새 배포가 성공하면
            교체합니다.
          </p>
          <div class="build-limits">
            <strong>실행·자동 수정 한도</strong>
            <p>
              기존 AI 작업과 합산하여 소유자별 하루 20회입니다. 최초 개발 실패
              시 자동 재작업 1회, 운영 오류 시 자동 수정 1회가 실행될 수
              있습니다. 한도가 소진되면 서버에서 실행을 제한합니다.
            </p>
          </div>
          <label class="build-consent"><input
            v-model="consent"
            type="checkbox"
          ><span>이 업무의 기획·보고서·지시를 외부 AI에 전달하고, 한도 내 자동
            개발·검증·공개 및 오류 수정·재배포를 실행하는 데 동의합니다.</span></label>
          <button
            class="build-submit"
            :disabled="!canSubmit"
          >
            {{ working ? "요청 처리 중…" : primaryLabel }}
          </button>
        </fieldset>
      </form>
      <section
        v-if="data.status !== 'NONE'"
        class="build-evidence"
      >
        <div>
          <h4>실제 실행 증빙</h4>
          <dl>
            <dt>공개 주소</dt>
            <dd>
              <a
                v-if="siteHref"
                :href="siteHref"
                target="_blank"
                rel="noopener noreferrer"
              >{{ data.siteUrl }} ↗</a><span v-else>미등록</span>
            </dd>
            <dt>검증 결과</dt>
            <dd>{{ data.testSummary || "검증 결과 미등록" }}</dd>
            <dt>배포 파일 해시 (SHA-256)</dt>
            <dd class="hash">
              {{ data.sha256 || "미등록" }}
            </dd>
            <dt>최근 확인</dt>
            <dd>{{ time(data.checkedAt) }}</dd>
          </dl>
        </div>
        <div>
          <h4>운영과 자동 수정</h4>
          <p>
            서버가 기록한 개발·검증·공개·자동 수정·재배포 결과는 아래 이력에서
            확인할 수 있습니다.
          </p>
          <p
            v-if="data.status === 'STOPPED'"
            class="hint"
          >
            공개 중단을 요청했습니다. 실제 공개 파일 삭제는 실행기의 다음
            동기화에 반영됩니다. 이미 진행 중인 AI 요청의 결과는 폐기됩니다.
          </p>
          <button
            v-if="data.status !== 'STOPPED'"
            class="secondary build-stop"
            :disabled="locked"
            @click="stop"
          >
            공개·자동 개발 중지
          </button>
          <p
            v-if="data.status !== 'STOPPED'"
            class="hint"
          >
            중지는 공개 중단을 요청합니다. 진행 중인 AI 통신 자체가 즉시
            취소되지는 않습니다.
          </p>
        </div>
      </section>
      <details
        v-if="history.length"
        class="build-history"
      >
        <summary>개발·운영 이력 · {{ history.length }}건</summary>
        <ol>
          <li
            v-for="(entry, index) in history"
            :key="index"
          >
            <strong>{{ labels[entry.status] || entry.status }}</strong><time>{{ time(entry.at) }}</time>
            <p>{{ entry.summary || "상세 설명 미등록" }}</p>
          </li>
        </ol>
      </details>
      <p class="hint">
        20초마다 상태를 조회합니다. 상태 조회만으로 개발을 다시 시작하지
        않습니다.
      </p>
    </template>
  </section>
</template>
<script setup>
/* global defineProps, defineEmits */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { getCompanyBuild, actOnCompanyBuild } from "@/api/companyBuildApi";
import { apiErrorMessage } from "@/utils/apiError";
const props = defineProps({
  task: { type: Object, required: true },
  disabled: Boolean,
});
const emit = defineEmits(["updated", "dirty"]);
const labels = {
  NONE: "실행 승인 전",
  QUEUED: "실행 대기",
  BUILDING: "개발 중",
  TESTING: "검증 중",
  DEPLOYING: "공개 준비 중",
  LIVE: "공개·운영 중",
  REPAIRING: "자동 수정 중",
  FAILED: "실행 실패",
  STOPPED: "중지 요청됨",
};
const data = ref(null),
  error = ref(""),
  notice = ref(""),
  loading = ref(false),
  working = ref(false),
  consent = ref(false),
  target = ref("apps"),
  instruction = ref("");
let disposed = false,
  generation = 0,
  timer;
const locked = computed(
  () =>
    props.disabled ||
    loading.value ||
    working.value ||
    !!error.value ||
    !data.value
);
const primaryAction = computed(() =>
  data.value?.status === "NONE"
    ? "START"
    : data.value?.status === "LIVE"
    ? "UPDATE"
    : "RETRY"
);
const primaryLabel = computed(
  () =>
    ({
      START: "자동 개발·공개 승인",
      UPDATE: "수정 개발·재배포 승인",
      RETRY: "개발 다시 시도",
    }[primaryAction.value])
);
const targetLabel = computed(() =>
  data.value?.target === "apps"
    ? "독립 웹 도구"
    : data.value?.target === "tools"
    ? "리뷰데스크 확장 기능"
    : "대상 미확인"
);
const canSubmit = computed(
  () =>
    !locked.value &&
    data.value?.enabled === true &&
    consent.value &&
    props.task.status === "APPROVED" &&
    ["NONE", "LIVE", "FAILED", "STOPPED"].includes(data.value.status) &&
    instruction.value.length <= 2000 &&
    (primaryAction.value !== "UPDATE" || !!instruction.value.trim()) &&
    (data.value.status === "NONE" ||
      ["apps", "tools"].includes(data.value.target))
);
const history = computed(() =>
  Array.isArray(data.value?.history) ? data.value.history : []
);
const siteHref = computed(() => {
  try {
    const url = new URL(data.value?.siteUrl);
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
});
const time = (value) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })
    : "미확인";
function validate(value) {
  if (!value || !Object.hasOwn(labels, value.status))
    throw new Error("자동 개발 상태 응답을 확인하지 못했습니다.");
  return value;
}
function schedule() {
  clearTimeout(timer);
  if (!disposed)
    timer = setTimeout(() => {
      if (document.hidden || props.disabled) schedule();
      else load();
    }, 20000);
}
function assign(value) {
  if (
    data.value?.version !== value.version ||
    data.value?.status !== value.status
  )
    consent.value = false;
  data.value = value;
}
async function load() {
  if (disposed || working.value) return;
  const current = ++generation,
    id = props.task.id;
  loading.value = true;
  try {
    const result = validate(await getCompanyBuild(id));
    if (disposed || current !== generation || id !== props.task.id) return;
    assign(result);
    error.value = "";
  } catch (failure) {
    if (!disposed && current === generation)
      error.value = apiErrorMessage(
        failure,
        "자동 개발 상태를 불러오지 못했습니다. 새로고침해 주세요."
      );
  } finally {
    if (!disposed && current === generation) {
      loading.value = false;
      schedule();
    }
  }
}
async function perform(action) {
  if (action === "STOP" ? locked.value : !canSubmit.value) return;
  const current = ++generation,
    id = props.task.id;
  const version = action === "START" ? props.task.version : data.value.version;
  if (!Number.isFinite(version)) {
    error.value = "버전 정보를 확인하지 못했습니다. 새로고침해 주세요.";
    return;
  }
  working.value = true;
  clearTimeout(timer);
  notice.value = "";
  try {
    const result = validate(
      await actOnCompanyBuild(id, {
        action,
        version,
        target: action === "START" ? target.value : data.value.target,
        confirm: true,
        instruction: action === 'STOP' ? '' : instruction.value.trim(),
      })
    );
    if (disposed || current !== generation || id !== props.task.id) return;
    assign(result);
    consent.value = false;
    if (action !== "STOP") instruction.value = "";
    notice.value =
      action === "STOP"
        ? "공개와 자동 개발 중지를 요청했습니다. 실행기 반영 상태를 확인하세요."
        : "실행 요청을 등록했습니다. 실제 진행과 검증 결과를 확인하세요.";
    emit("updated");
  } catch (failure) {
    if (!disposed && current === generation) {
      error.value = apiErrorMessage(
        failure,
        "실행 결과를 확인하지 못했습니다. 재요청 전 상태를 새로고침하세요."
      );
      consent.value = false;
    }
  } finally {
    if (!disposed && current === generation) {
      working.value = false;
      schedule();
    }
  }
}
function stop() {
  if (
    !locked.value &&
    window.confirm(
      "공개 서비스를 중단하고 진행 중인 개발 결과를 폐기하도록 요청할까요? 실제 공개 중단은 실행기의 다음 동기화에 반영됩니다."
    )
  )
    perform("STOP");
}
watch(
  () => [instruction.value, props.task.version],
  () => emit("dirty", !!instruction.value.trim()),
  { immediate: true }
);
watch(
  () => props.task.id,
  () => {
    ++generation;
    clearTimeout(timer);
    data.value = null;
    error.value = "";
    notice.value = "";
    instruction.value = "";
    target.value = "apps";
    consent.value = false;
    working.value = false;
    load();
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  disposed = true;
  ++generation;
  clearTimeout(timer);
});
</script>
<style scoped>
.company-build {
  margin: 20px 0;
  padding: 20px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-card);
  background: var(--surface);
  color: var(--text-primary);
}
header {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}
h3 {
  font-size: 20px;
  margin: 0 0 8px;
}
h4 {
  font-size: 16px;
  margin: 0 0 12px;
}
p,
dd,
label {
  font-size: 14px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.eyebrow,
.hint,
dt,
time {
  color: var(--text-secondary);
  font-size: 12px;
}
.build-status {
  display: grid;
  gap: 8px;
  padding: 14px;
  border-radius: var(--radius-control);
  background: var(--surface-2);
}
.build-status span {
  font-size: 13px;
  white-space: pre-wrap;
}
.build-form {
  margin: 20px 0;
}
fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
legend {
  font-size: 16px;
  font-weight: 700;
  margin-bottom: 12px;
}
.build-targets {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.build-targets label {
  display: flex;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  cursor: pointer;
}
.build-targets label:has(input:checked) {
  border-color: var(--accent);
  background: var(--surface-2);
}
.build-targets span {
  display: grid;
  gap: 5px;
  min-width: 0;
}
.build-targets small {
  font-size: 12px;
  color: var(--text-secondary);
}
input[type="radio"],
input[type="checkbox"] {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  accent-color: var(--accent);
  margin: 3px 0;
}
.instruction {
  display: grid;
  gap: 8px;
  margin: 16px 0 6px;
}
textarea {
  width: 100%;
  min-width: 0;
  resize: vertical;
  min-height: 100px;
  padding: 12px;
  font: inherit;
  font-size: 14px;
  border: 1px solid var(--input-border);
  border-radius: var(--radius-control);
  background: var(--input-bg);
  color: var(--input-text);
}
.build-consent {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-height: 44px;
  margin: 16px 0;
  cursor: pointer;
}
.build-limits {
  padding: 14px;
  background: var(--surface-2);
  border-radius: var(--radius-control);
  margin: 14px 0;
}
.build-limits strong {
  font-size: 13px;
}
.build-limits p {
  font-size: 12px;
  margin: 6px 0 0;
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
input:focus-visible,
textarea:focus-visible,
summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.build-evidence {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 20px;
}
.build-evidence > div {
  min-width: 0;
  padding: 16px;
  background: var(--surface-2);
  border-radius: var(--radius-control);
}
dl {
  margin: 0;
}
dd {
  margin: 4px 0 14px;
  white-space: pre-wrap;
}
.hash {
  font-family: monospace;
}
.error {
  color: var(--danger-color);
}
a {
  color: var(--accent);
}
summary {
  min-height: 44px;
  padding: 12px 0;
  cursor: pointer;
}
.build-history ol {
  padding-left: 20px;
}
.build-history time {
  display: block;
}
.build-history p {
  white-space: pre-wrap;
}
@media (max-width: 800px) {
  .company-build {
    padding: 14px;
  }
  .build-targets,
  .build-evidence {
    grid-template-columns: 1fr;
  }
  .build-submit,
  .build-stop {
    width: 100%;
  }
  textarea {
    font-size: 16px;
  }
}
</style>
