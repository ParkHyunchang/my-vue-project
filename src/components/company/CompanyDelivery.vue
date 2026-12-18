<template>
  <section
    class="company-delivery"
    aria-label="개발 및 출시"
  >
    <header>
      <div>
        <p class="eyebrow">
          리뷰데스크 본체 전용
        </p>
        <h3>리뷰데스크 출시 관리</h3>
      </div>
      <button
        class="secondary"
        :disabled="loading || working || disabled"
        @click="load"
      >
        {{ loading ? "확인 중…" : "현황 새로고침" }}
      </button>
    </header>
    <p class="delivery-task">
      <strong>{{ task.title }}</strong> 업무의 리뷰데스크 본체 출시 기록입니다.
      새 도구를 만들거나 수정할 때는 위의 자동 개발을 이용하세요.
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
      class="delivery-status"
      role="status"
    >
      <strong>{{ error ? "최신 상태 확인 필요" : statusLabel }}</strong><span v-if="data?.updatedAt">최근 변경 {{ time(data.updatedAt) }}</span>
    </div>
    <p
      v-if="data && error"
      class="hint"
    >
      아래 내용은 마지막으로 조회한 기록입니다. 새로고침 전에는 실행을 승인할 수
      없습니다.
    </p>
    <p
      v-if="data?.status === 'QUEUED'"
      class="hint"
    >
      시놀로지 별도 HTTPS 포트와 실행기 연결 후 작업이 시작됩니다. 대기만으로 개발이나 공개가
      완료되지는 않습니다.
    </p>
    <p
      v-if="data?.summary"
      class="delivery-summary"
    >
      {{ data.summary }}
    </p>
    <form
      v-if="data?.status === 'NONE' && eligible"
      class="delivery-approval"
      @submit.prevent="approve"
    >
      <h4>리뷰데스크 무료 시범 출시</h4>
      <p>
        <strong>개발자 이력서 첨삭·코드 리뷰 직거래 · 시놀로지 HTTPS 3311번 /review/</strong>
      </p>
      <p>
        미리 개발한 버전을 다시 테스트하고 통과하면 공개합니다. 보고서는 외부 AI에
        보내지 않습니다. 서비스 계정과 데이터베이스는 따로 관리합니다.
        무료 운영 중에는 입금과 수수료가 없습니다.
      </p>
      <label class="delivery-consent"><input
        v-model="confirmed"
        type="checkbox"
        :disabled="locked"
      ><span>선택한 업무와 전용 서비스 실행 범위를 확인했으며, 자동 검증과 공개 출시에
        동의합니다.</span></label>
      <button
        class="delivery-approve"
        :disabled="locked || !confirmed || task.status !== 'APPROVED'"
      >
        {{ working ? "승인 처리 중…" : "검증 후 무료 출시 승인" }}
      </button>
      <p class="hint">
        승인 후에는 이 화면에서 진행과 증빙을 확인하세요. 실행 작업자가 연결되지
        않으면 대기 상태로 남습니다.
      </p>
    </form>
    <p
      v-if="data?.status === 'NONE' && !eligible"
      class="hint"
    >
      이 업무는 현재 지원하는 리뷰 직거래 서비스 출시 대상이 아닙니다.
    </p>
    <template v-if="data && data.status !== 'NONE'">
      <ol
        class="delivery-stages"
        aria-label="출시 단계"
      >
        <li
          v-for="stage in stages"
          :key="stage.id"
          :class="{ current: data.status === stage.id }"
          :aria-current="data.status === stage.id ? 'step' : undefined"
        >
          {{ stage.label }}
        </li>
      </ol>
      <div class="delivery-evidence">
        <section>
          <h4>실행 증빙</h4>
          <dl>
            <dt>코드 버전</dt>
            <dd class="commit">
              {{ data.commitSha || "미등록" }}
            </dd>
            <dt>테스트 결과</dt>
            <dd>
              {{ data.testSummary || "아직 결과가 등록되지 않았습니다." }}
            </dd>
            <dt>공개 주소</dt>
            <dd>
              <a
                v-if="siteHref"
                :href="siteHref"
                target="_blank"
                rel="noopener noreferrer"
              >{{ data.siteUrl }} ↗</a><span v-else>미등록 또는 확인 불가</span>
            </dd>
          </dl>
        </section>
        <section>
          <h4>운영·수익 현황</h4>
          <dl>
            <dt>서비스 상태</dt>
            <dd>{{ healthLabel }}</dd>
            <dt>최근 운영 확인</dt>
            <dd>{{ time(data.checkedAt) }}</dd>
            <dt>확인된 수익 (원)</dt>
            <dd class="delivery-revenue">
              {{ revenue }}
            </dd>
          </dl>
          <p class="hint">
            수익이 수집되지 않았으면 ‘미확인’으로 표시합니다. 공개 완료가 수익
            발생을 뜻하지 않습니다.
          </p>
        </section>
      </div>
      <details
        v-if="history.length"
        class="delivery-history"
      >
        <summary>실제 진행 기록 · {{ history.length }}건</summary>
        <ol>
          <li
            v-for="(entry, index) in history"
            :key="index"
          >
            <strong>{{ labels[entry.status] || "상태 확인 필요" }}</strong><time>{{ time(entry.at) }}</time>
            <p>{{ entry.summary || "상세 설명 없음" }}</p>
          </li>
        </ol>
      </details>
      <p class="hint">
        30초마다 진행 상태를 확인합니다. 이 조회로 AI 실행이나 배포를 다시
        요청하지 않습니다.
      </p>
    </template>
  </section>
</template>
<script setup>
/* global defineProps, defineEmits */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import {
  getCompanyDelivery,
  approveCompanyDelivery,
} from "@/api/companyDeliveryApi";
import { apiErrorMessage } from "@/utils/apiError";
const props = defineProps({
  task: { type: Object, required: true },
  disabled: Boolean,
});
const emit = defineEmits(["updated"]);
const eligible = computed(
  () =>
    props.task.revisionBrief?.includes(
      "개발자 이력서 첨삭 및 코드 리뷰 직거래"
    ) === true
);
const labels = {
  NONE: "실행 승인 전",
  QUEUED: "실행 대기",
  BUILDING: "출시 버전 준비 중",
  TESTING: "테스트 중",
  DEPLOYING: "공개 준비 중",
  LIVE: "공개 완료",
  FAILED: "실행 실패",
};
const stages = [
  { id: "QUEUED", label: "대기" },
  { id: "BUILDING", label: "버전 준비" },
  { id: "TESTING", label: "테스트" },
  { id: "DEPLOYING", label: "공개 준비" },
  { id: "LIVE", label: "공개" },
];
const data = ref(null),
  loading = ref(false),
  working = ref(false),
  error = ref(""),
  notice = ref(""),
  confirmed = ref(false);
let generation = 0,
  disposed = false,
  timer;
const locked = computed(
  () =>
    props.disabled ||
    loading.value ||
    working.value ||
    !!error.value ||
    !data.value
);
const statusLabel = computed(() =>
  data.value
    ? labels[data.value.status]
    : loading.value
    ? "상태 조회 중"
    : "미확인"
);
const healthLabel = computed(
  () =>
    ({
      OK: "정상 확인",
      ERROR: "운영 오류",
      ROLLED_BACK: "이전 버전으로 복구됨",
    }[data.value?.health] || "미확인")
);
const revenue = computed(() =>
  Number.isFinite(data.value?.revenueKrw)
    ? data.value.revenueKrw.toLocaleString("ko-KR") + "원"
    : "미확인"
);
const history = computed(() =>
  Array.isArray(data.value?.history) ? data.value.history : []
);
const siteHref = computed(() => {
  try {
    const url = new URL(data.value?.siteUrl);
    return ["http:", "https:"].includes(url.protocol) &&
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
    throw new Error("출시 상태 응답을 확인하지 못했습니다.");
  return value;
}
function schedule() {
  clearTimeout(timer);
  if (!disposed)
    timer = setTimeout(() => {
      if (document.hidden || props.disabled) schedule();
      else load();
    }, 30000);
}
async function load() {
  if (working.value || disposed) return;
  const current = ++generation,
    id = props.task.id;
  loading.value = true;
  try {
    const result = validate(await getCompanyDelivery(id));
    if (disposed || current !== generation || id !== props.task.id) return;
    data.value = result;
    error.value = "";
  } catch (failure) {
    if (!disposed && current === generation)
      error.value = apiErrorMessage(
        failure,
        "개발·출시 상태를 불러오지 못했습니다. 다시 확인하세요."
      );
  } finally {
    if (!disposed && current === generation) {
      loading.value = false;
      schedule();
    }
  }
}
async function approve() {
  if (
    locked.value ||
    !eligible.value ||
    !confirmed.value ||
    props.task.status !== "APPROVED" ||
    data.value.status !== "NONE"
  )
    return;
  const current = ++generation,
    id = props.task.id;
  working.value = true;
  notice.value = "";
  clearTimeout(timer);
  try {
    const result = validate(
      await approveCompanyDelivery(id, props.task.version)
    );
    if (disposed || current !== generation || id !== props.task.id) return;
    data.value = result;
    confirmed.value = false;
    notice.value =
      "선택한 업무의 실행 승인을 등록했습니다. 아래에서 실제 진행 상태를 확인하세요.";
    emit("updated");
  } catch (failure) {
    if (!disposed && current === generation)
      error.value = apiErrorMessage(
        failure,
        "승인 결과를 확인하지 못했습니다. 재승인 전에 현황을 새로고침하세요."
      );
  } finally {
    if (!disposed && current === generation) {
      working.value = false;
      schedule();
    }
  }
}
watch(
  () => [props.task.id, props.task.version],
  () => {
    ++generation;
    clearTimeout(timer);
    data.value = null;
    confirmed.value = false;
    working.value = false;
    error.value = "";
    notice.value = "";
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
.company-delivery {
  border: 1px solid var(--card-border);
  border-radius: var(--radius-card);
  padding: 20px;
  margin: 20px 0;
  background: var(--surface);
  color: var(--text-primary);
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
h3,
h4 {
  margin: 0 0 10px;
}
h3 {
  font-size: 20px;
}
h4 {
  font-size: 16px;
}
p,
dd,
li,
label {
  font-size: 14px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.eyebrow,
.hint,
dt,
time {
  font-size: 12px;
  color: var(--text-secondary);
}
.delivery-status {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  padding: 14px;
  border-radius: var(--radius-control);
  background: var(--surface-2);
}
.delivery-status span {
  font-size: 12px;
  color: var(--text-secondary);
}
.delivery-summary,
dd {
  white-space: pre-wrap;
}
.delivery-approval {
  margin-top: 18px;
  border-top: 1px solid var(--card-border);
  padding-top: 18px;
}
.delivery-consent {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 0;
  min-height: 44px;
  cursor: pointer;
}
.delivery-consent input {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  margin-top: 4px;
  accent-color: var(--accent);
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
summary:focus-visible,
a:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.delivery-stages {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  list-style: none;
  padding: 0;
  margin: 18px 0;
}
.delivery-stages li {
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  padding: 6px 10px;
  font-size: 12px;
}
.delivery-stages .current {
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 700;
}
.delivery-evidence {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.delivery-evidence section {
  min-width: 0;
  padding: 16px;
  background: var(--surface-2);
  border-radius: var(--radius-control);
}
dl {
  margin: 0;
}
dt {
  margin-top: 12px;
}
dd {
  margin: 4px 0 12px;
}
a {
  color: var(--accent);
}
.commit {
  font-family: monospace;
}
.error {
  color: var(--danger-color);
}
summary {
  min-height: 44px;
  padding: 12px 0;
  cursor: pointer;
  font-weight: 600;
}
.delivery-history ol {
  padding-left: 20px;
}
.delivery-history time {
  display: block;
}
@media (max-width: 800px) {
  .company-delivery {
    padding: 14px;
  }
  .delivery-evidence {
    grid-template-columns: 1fr;
  }
  .delivery-approve {
    width: 100%;
  }
}
</style>
