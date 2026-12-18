<template>
  <details
    ref="panel"
    class="maintenance"
  >
    <summary>
      유지보수팀
      <strong aria-live="polite">
        {{
          total
            ? "확인 필요 " + total + "건"
            : error
              ? "조회 오류"
              : !loaded
                ? "조회 중"
                : "열린 이슈 없음"
        }}
      </strong>
    </summary>
    <section>
      <p>
        매시간 승인된 업무에서 검증 보고서에 남은 위험과 실제 개발 결과 미등록
        여부를 확인합니다. 점검만으로 AI를 호출하거나 코드를 바꾸지 않습니다.
      </p>
      <div class="controls">
        <button
          :disabled="locked"
          @click="recheck"
        >
          지금 점검
        </button>
        <small>승인 {{ tasks.length }}건 · 최초 점검 대기 {{ pending }}건</small>
      </div>
      <p
        v-if="error"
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
      <article
        v-for="{ task, issue, key } in openIssues"
        :key="key"
        class="maintenance-issue"
      >
        <small>{{ task.title }} · {{ time(issue.detectedAt) }}</small>
        <h3>{{ issue.title }}</h3>
        <p>{{ issue.detail }}</p>
        <div class="controls">
          <button
            class="secondary"
            :disabled="locked"
            @click="emit('open', task.taskId)"
          >
            원본 업무
          </button>
          <button
            v-if="issue.fixTaskId"
            :disabled="locked"
            @click="emit('open', issue.fixTaskId)"
          >
            수정 업무 보기
          </button>
          <button
            v-else
            :disabled="locked"
            @click="handle(task, issue, key, 'CREATE_FIX')"
          >
            수정 업무 만들기
          </button>
        </div>
        <label>{{ issue.fixTaskId ? "해결 근거" : "추가 수정 지시 또는 해결 근거" }}
          <textarea
            v-model="notes[key]"
            :disabled="working"
            rows="2"
            maxlength="3000"
            placeholder="수정할 내용이나 해결을 확인한 근거를 적어주세요."
          />
        </label>
        <button
          class="secondary"
          :disabled="locked || !notes[key]?.trim()"
          @click="handle(task, issue, key, 'RESOLVE')"
        >
          해결 처리
        </button>
      </article>
      <details v-if="tasks.length">
        <summary>업무별 점검 기록 · 해결 {{ resolved.length }}건</summary>
        <article
          v-for="task in tasks"
          :key="task.taskId"
        >
          <strong>{{ task.title }}</strong>
          <p>
            최근 점검 {{ time(task.lastCheckedAt) }} · 미해결
            {{ task.issues.filter((i) => i.status === "OPEN").length }}건
          </p>
          <p
            v-for="issue in task.issues.filter((i) => i.status === 'RESOLVED')"
            :key="issue.id"
          >
            {{ issue.title }} · {{ time(issue.resolvedAt) }} 해결<br>{{
              issue.resolution
            }}
          </p>
          <button
            class="secondary"
            :disabled="locked"
            @click="
              emit('draft', {
                title: '유지보수 · ' + task.title,
                brief:
                  '승인 업무 #' +
                  task.taskId +
                  ' ' +
                  task.title +
                  '의 수정 요청입니다.\n발생 상황과 수정할 내용\n',
              })
            "
          >
            직접 이슈 작성
          </button>
        </article>
      </details>
      <h3>최근 서버 오류 · {{ incidents.length }}건</h3>
      <p>
        내 관리자 계정의 최근 24시간 API 서버 오류를 최대 30종, 유형당
        1,000회까지 표시합니다. 서버 재시작 시 초기화됩니다.
      </p>
      <article
        v-for="incident in incidents"
        :key="incident.id"
      >
        <strong>{{ incident.method }} {{ incident.route }}</strong>
        <p>
          HTTP {{ incident.status }} · {{ incident.count }}회 ·
          {{ time(incident.lastSeenAt) }}
        </p>
        <div class="controls">
          <button
            :disabled="locked"
            @click="draftIncident(incident)"
          >
            오류 수정 지시 작성
          </button>
          <button
            class="secondary"
            :disabled="locked"
            @click="dismiss(incident.id)"
          >
            알림 닫기
          </button>
        </div>
      </article>
    </section>
  </details>
</template>

<script setup>
/* global defineEmits, defineExpose, defineProps */
import { computed, ref, onMounted, onBeforeUnmount, nextTick } from "vue";
import {
  getMaintenance,
  checkMaintenance,
  issueAction,
  getIncidents,
  dismissIncident,
} from "@/api/companyApi";
import { apiErrorMessage } from "@/utils/apiError";
const props = defineProps({ disabled: Boolean });
const emit = defineEmits(["open", "draft"]);
const panel = ref(null),
  tasks = ref([]),
  incidents = ref([]),
  notes = ref({});
const working = ref(false),
  loaded = ref(false),
  error = ref(""),
  notice = ref("");
const locked = computed(() => props.disabled || working.value);
const pending = computed(
  () => tasks.value.filter((t) => !t.lastCheckedAt).length
);
const issues = computed(() =>
  tasks.value.flatMap((task) =>
    task.issues.map((issue) => ({
      task,
      issue,
      key: task.taskId + "-" + issue.id,
    }))
  )
);
const openIssues = computed(() =>
  issues.value.filter((row) => row.issue.status === "OPEN")
);
const resolved = computed(() =>
  issues.value.filter((row) => row.issue.status === "RESOLVED")
);
const total = computed(() => openIssues.value.length + incidents.value.length);
const time = (value) =>
  value
    ? new Date(value).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
        dateStyle: "short",
        timeStyle: "short",
      })
    : "대기 중";
let timer,
  generation = 0;
async function refresh() {
  if (working.value) return;
  const current = ++generation;
  const [a, b] = await Promise.allSettled([getMaintenance(), getIncidents()]);
  if (current !== generation) return;
  const failures = [];
  if (Array.isArray(a.value?.tasks)) tasks.value = a.value.tasks;
  else failures.push("업무 점검");
  if (Array.isArray(b.value)) incidents.value = b.value;
  else failures.push("서버 오류");
  error.value = failures.length
    ? failures.join(", ") + " 정보를 가져오지 못했습니다."
    : "";
  loaded.value = true;
}
async function perform(operation) {
  if (locked.value) return;
  generation++;
  working.value = true;
  notice.value = "";
  error.value = "";
  try {
    await operation();
  } catch (e) {
    if (e.response?.status === 409) {
      working.value = false;
      await refresh();
    }
    error.value = apiErrorMessage(
      e,
      "점검 요청을 처리하지 못했습니다. 다시 확인하세요."
    );
  } finally {
    working.value = false;
  }
}
function recheck() {
  return perform(async () => {
    tasks.value = (await checkMaintenance()).tasks;
    notice.value =
      "승인 업무 점검 완료 · 미해결 " + openIssues.value.length + "건";
  });
}
function handle(task, issue, key, action) {
  return perform(async () => {
    const result = await issueAction(task.taskId, issue.id, {
      action,
      version: task.version,
      text: notes.value[key]?.trim() || "",
    });
    tasks.value = result.tasks;
    delete notes.value[key];
    if (action === "RESOLVE") {
      notice.value = "해결 근거를 점검 기록에 남겼습니다.";
      return;
    }
    const link = result.tasks
      .find((t) => t.taskId === task.taskId)
      ?.issues.find((i) => i.id === issue.id)?.fixTaskId;
    if (link) emit("open", link);
    else
      error.value =
        "수정 업무 연결을 확인하지 못했습니다. 점검 기록을 확인하세요.";
  });
}
function draftIncident(item) {
  emit("draft", {
    title: "서버 오류 수정 · " + item.route,
    brief:
      item.method +
      " " +
      item.route +
      " HTTP " +
      item.status +
      " 오류 " +
      item.count +
      "회, 최근 " +
      time(item.lastSeenAt) +
      " (한국 시간). 원인 조사와 수정, 재발 방지 검증을 진행하세요. 실제 확인한 결과와 가설을 구분하세요.",
  });
}
function dismiss(id) {
  return perform(async () => {
    incidents.value = await dismissIncident(id);
  });
}
async function reveal() {
  panel.value.open = true;
  await nextTick();
  panel.value?.scrollIntoView({ block: "start" });
  await refresh();
}
const countFor = id => openIssues.value.filter(row => row.task.taskId === id).length;
defineExpose({ refresh, reveal, countFor });
function visibleRefresh() {
  if (!document.hidden) refresh();
}
onMounted(() => {
  refresh();
  timer = setInterval(visibleRefresh, 300000);
  document.addEventListener("visibilitychange", visibleRefresh);
});
onBeforeUnmount(() => {
  generation++;
  clearInterval(timer);
  document.removeEventListener("visibilitychange", visibleRefresh);
});
</script>

<style scoped>
.maintenance {
  margin-top: 12px;
  background: var(--surface);
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  scroll-margin-top: 82px;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
  min-height: 44px;
  padding: 14px;
  font-size: 14px;
  font-weight: 700;
}
summary strong {
  color: var(--accent);
  margin-left: 10px;
}
section {
  padding: 0 14px 14px;
  font-size: 14px;
}
article {
  border: 1px solid var(--card-border);
  padding: 14px;
  margin: 14px 0;
  border-radius: var(--radius-control);
  background: var(--surface-2);
}
h3 {
  font-size: 16px;
  margin: 14px 0 8px;
}
p,
small {
  color: var(--text-secondary);
  line-height: 1.7;
  white-space: pre-wrap;
}
p[role="alert"] {
  color: var(--danger-color);
}
.controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 12px 0;
}
button,
textarea {
  padding: 10px 12px;
  min-height: 44px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  font: inherit;
}
textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  resize: vertical;
  margin: 8px 0;
  font-size: 16px;
}
button {
  background: var(--accent);
  color: var(--text-on-accent);
  cursor: pointer;
  font-weight: 700;
}
.secondary,
textarea {
  background: var(--surface);
  color: var(--text-primary);
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
