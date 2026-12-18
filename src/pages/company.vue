<template>
  <main class="company-page">
    <header class="office-header">
      <div>
        <p class="eyebrow">
          AI COMPANY · WORKSPACE
        </p>
        <h1>대표실</h1>
        <p>업무를 지시하고, 팀의 결과를 검토하세요.</p>
      </div>
      <button
        class="secondary"
        :disabled="busy || loading"
        @click="load"
      >
        {{ loading ? "확인 중…" : "현황 새로고침" }}
      </button>
    </header>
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
    <section
      class="overview"
      aria-label="회사 현황"
    >
      <article>
        <span>진행 중</span><strong>{{ loaded ? count("ACTIVE") : "—" }}</strong>
      </article>
      <article>
        <span>승인 대기</span><strong>{{ loaded ? count("REVIEW") : "—" }}</strong>
      </article>
      <article>
        <span>승인 완료</span><strong>{{ loaded ? count("APPROVED") : "—" }}</strong>
      </article>
      <article>
        <span>오늘 AI 호출 / 한도 (KST)</span><strong>{{ used ?? "—" }} <small>/ {{ limit ?? "—" }}</small></strong>
      </article>
    </section>
    <details
      ref="createForm"
      class="create-card"
    >
      <summary>
        새 업무 지시하기 <span>목표와 완료 조건을 팀에 전달합니다</span>
      </summary>
      <form @submit.prevent="create">
        <fieldset :disabled="busy || autoRunning">
          <button
            type="button"
            class="secondary"
            @click="useDraft(revenueDraft)"
          >
            수익형 서비스 기획 예시 불러오기
          </button>
          <label>업무 이름<input
            v-model="title"
            maxlength="200"
            required
            placeholder="예: 고객 문의 화면 개선"
          ></label><label>업무 지시<textarea
            v-model="brief"
            rows="4"
            maxlength="12000"
            required
            placeholder="목표, 참고 사항, 제약과 완료 조건을 적어주세요. 비밀번호나 인증키는 입력하지 마세요."
          /></label><button
            :disabled="!title.trim() || !brief.trim() || !loaded || !!readError"
          >
            {{ busy ? "처리 중…" : "업무 등록" }}
          </button>
        </fieldset>
      </form>
    </details>
    <CompanyRoutines
      :tasks="tasks"
      @draft="useDraft"
    />
    <nav
      class="view-tabs"
      aria-label="대표실 화면"
    >
      <button
        v-for="item in views"
        :key="item.id"
        :class="{ active: view === item.id }"
        :aria-pressed="view === item.id"
        @click="view = item.id"
      >
        {{ item.label }}
      </button>
    </nav>
    <section
      class="organization"
      aria-label="부서별 업무 필터"
    >
      <div>
        <strong>AI 팀 조직도</strong><span>기획 → 디자인 → 개발 → 검증 → 대표 승인</span>
      </div>
      <div class="department-list">
        <button
          :class="{ selected: department === 'ALL' }"
          :aria-pressed="department === 'ALL'"
          @click="department = 'ALL'"
        >
          전체 부서
        </button><button
          v-for="role in roles"
          :key="role.id"
          :class="{ selected: department === role.id }"
          :aria-pressed="department === role.id"
          @click="department = role.id"
        >
          {{ role.label }}
        </button>
      </div>
      <small>부서 필터는 현재 담당 차례를 기준으로 합니다.</small>
    </section>
    <label class="search">{{ view === "knowledge" ? "업무·회의 결과 검색" : "업무 검색"
    }}<input
      v-model="query"
      type="search"
      placeholder="업무명, 지시 또는 역할별 결과 검색"
    ></label>
    <div class="workspace">
      <section
        class="task-list"
        aria-label="업무 목록"
      >
        <h2>
          {{
            view === "approvals"
              ? "승인함"
              : view === "knowledge"
                ? "지식 검색 결과"
                : "프로젝트"
          }}
          <small>{{ filtered.length }}</small>
        </h2>
        <p v-if="loading && !loaded">
          업무를 불러오고 있습니다.
        </p>
        <p
          v-else-if="!filtered.length"
          class="empty"
        >
          {{
            readError
              ? "업무 목록을 확인하지 못했습니다."
              : "조건에 맞는 업무가 없습니다."
          }}
        </p>
        <button
          v-for="task in filtered"
          :key="task.id"
          class="task-row"
          :class="{ selected: selectedId === task.id }"
          :disabled="busy || autoRunning"
          :aria-pressed="selectedId === task.id"
          @click="select(task.id)"
        >
          <span class="task-top"><span class="badge">{{ statusLabel(task.status) }}</span><small>{{ time(task.updatedAt) }}</small></span><strong>{{ task.title }}</strong><span class="task-brief">{{ task.brief }}</span><span class="progress-label">{{ completed(task) }} / {{ (task.steps || []).length }} 역할 완료 ·
            {{ roleLabel(nextRole(task)) }}</span>
        </button>
      </section>
      <section
        ref="detail"
        class="task-detail"
        aria-label="업무 상세"
        tabindex="-1"
      >
        <template v-if="selected">
          <header>
            <span class="eyebrow">PROJECT BRIEF</span>
            <h2>{{ selected.title }}</h2>
            <span class="badge">{{ statusLabel(selected.status) }}</span>
          </header>
          <p class="brief">
            {{ selected.brief }}
          </p>
          <p class="meta">
            등록 {{ time(selected.createdAt) }} · 최근 갱신
            {{ time(selected.updatedAt) }}
          </p>
          <p
            v-if="selected.feedback"
            class="feedback"
          >
            <strong>최근 처리 안내</strong><br>{{ selected.feedback }}
          </p>
          <p
            v-if="selected.revisionBrief"
            class="feedback"
          >
            <strong>대표 수정 지시</strong><br>{{ selected.revisionBrief }}
          </p>
          <div
            class="workflow"
            aria-label="역할 진행"
          >
            <div
              v-for="role in assignedRoles(selected)"
              :key="role.id"
              :class="{
                done: reportFor(selected, role.id),
                current: nextRole(selected) === role.id,
              }"
            >
              <small>{{ role.label }}</small><strong>{{
                reportFor(selected, role.id)
                  ? "결과 등록"
                  : nextRole(selected) === role.id
                    ? "현재 차례"
                    : "미수행"
              }}</strong>
            </div>
          </div>
          <PlanningReply
            v-if="['ACTIVE', 'REVIEW'].includes(selected.status) && completed(selected) > 0 && !autoRunning"
            :key="selected.id + ':' + selected.version"
            :task="selected"
            :disabled="busy || !canAct"
            @reply="reply"
            @dirty="replyDirty = $event"
          />
          <section
            v-if="selected.status === 'ACTIVE'"
            class="action-panel"
          >
            <h3>{{ roleLabel(nextRole(selected)) }} 작업</h3>
            <p>
              실행하면 업무 지시와 앞선 역할의 결과가 연결된 외부 AI 제공자에게
              전달됩니다. 방향을 정하는 중이라면 한 역할씩 실행하세요.
            </p>
            <p
              v-if="used !== null && limit !== null && used >= limit"
              class="feedback"
            >
              AI 호출 한도에 도달했습니다. 실제 개발 결과 등록은 아래에서 진행할
              수 있습니다.
            </p>
            <label class="check"><input
              v-model="externalConfirmed"
              type="checkbox"
              :disabled="busy || autoRunning"
            ><span>전달할 내용을 확인했으며 외부 AI 호출에 동의합니다.</span></label><button
              :disabled="
                busy ||
                  autoRunning ||
                  !canAct ||
                  !externalConfirmed ||
                  !nextRole(selected) ||
                  used === null ||
                  limit === null ||
                  used >= limit
              "
              @click="act('RUN')"
            >
              {{
                busy ? "처리 중…" : roleLabel(nextRole(selected)) + " AI 실행"
              }}
            </button>
            <div class="auto-actions">
              <button
                class="secondary"
                :disabled="
                  busy ||
                    autoRunning ||
                    !canAct ||
                    !externalConfirmed ||
                    nextRole(selected) === 'DEVELOPMENT' ||
                    used === null ||
                    limit === null ||
                    used >= limit
                "
                @click="runSequence(false)"
              >
                개발 전까지 자동 진행
              </button><button
                v-if="selected.steps.length - completed(selected) > 1"
                class="secondary"
                :disabled="busy || autoRunning || !canAct || !externalConfirmed || used === null || limit === null || used >= limit"
                @click="runSequence(true)"
              >
                마지막까지 AI 검토
              </button><button
                v-if="autoRunning"
                class="secondary"
                @click="autoStop = true"
              >
                다음 호출 중지
              </button>
              <p v-if="autoRunning">
                순서대로 진행 중입니다. 중지하면 현재 요청은 마친 뒤 다음 호출을
                멈춥니다.
              </p>
              <p>
                실제 개발을 맡기려면 개발 전에 멈추세요. 마지막까지 진행하면
                AI 보고서만 생성하고 대표 승인을 기다립니다.
              </p>
            </div>
            <template v-if="nextRole(selected) === 'DEVELOPMENT'">
              <p>
                개발 AI 실행은 분석 보고서를 생성하며 파일 변경이나 코드 실행을
                수행하지 않습니다. 실제 개발 결과는 아래에서 검토 후 등록하세요.
              </p>
              <CodexBridge
                :key="selected.id + ':' + selected.version"
                :task="selected"
                @result="reviewResult"
              /><label>실제 개발 결과 검토<textarea
                maxlength="20000"
                v-model="codeResult"
                rows="5"
                :disabled="busy || autoRunning"
                placeholder="전달받은 실제 변경·검증 결과를 확인한 뒤 등록하세요."
              /></label><button
                class="secondary"
                :disabled="busy || autoRunning || !canAct || !codeResult.trim()"
                @click="act('CODEX_RESULT', codeResult)"
              >
                검토한 실제 개발 결과 등록
              </button>
            </template>
          </section>
          <section
            v-if="selected.status === 'REVIEW'"
            class="action-panel"
          >
            <h3>대표 검토 · 승인</h3>
            <p>
              역할별 결과를 확인한 뒤 승인하거나 수정 지시를 남기세요. 업무
              승인은 배포나 실거래 실행을 뜻하지 않습니다.
            </p>
            <label class="check"><input
              v-model="approvalConfirmed"
              type="checkbox"
              :disabled="busy || autoRunning"
            ><span>검증 결과와 미완료 사항을 확인했습니다.</span></label><button
              :disabled="busy || autoRunning || !canAct || !approvalConfirmed"
              @click="act('APPROVE')"
            >
              업무 승인
            </button><label>전체 재작업 지시<textarea
              maxlength="20000"
              v-model="feedback"
              rows="3"
              :disabled="busy || autoRunning"
              placeholder="어떤 부분을 어떻게 수정해야 하는지 적어주세요."
            /></label><button
              class="secondary"
              :disabled="busy || autoRunning || !canAct || !feedback.trim()"
              @click="act('REVISE', feedback)"
            >
              처음부터 다시 요청
            </button>
          </section>
          <section class="meeting">
            <h3>팀 회의 · 역할별 결과</h3>
            <p>
              아래 내용은 각 역할의 실제 반환 결과입니다. 아직 실행하지 않은
              역할은 미수행으로 표시합니다.
            </p>
            <details
              v-for="role in assignedRoles(selected)"
              :key="role.id"
              :open="!!reportFor(selected, role.id)"
            >
              <summary>
                {{ role.label }}
                <span>{{
                  reportFor(selected, role.id) ? "결과 보기" : "미수행"
                }}</span>
              </summary>
              <template v-if="reportFor(selected, role.id)">
                <small>제공자
                  {{
                    stepFor(selected, role.id)?.provider || "확인 필요"
                  }}</small><MarkdownView :text="reportFor(selected, role.id)" />
              </template>
              <p v-else>
                등록된 결과가 없습니다.
              </p>
            </details>
          </section>
          <details
            v-if="selected.history?.length"
            class="history"
          >
            <summary>이전 수정 회차 · {{ selected.history.length }}개</summary>
            <article
              v-for="(entry, index) in selected.history"
              :key="entry.revision ?? index"
            >
              <h3>{{ entry.revision }}회차 · {{ time(entry.recordedAt) }}</h3>
              <p v-if="entry.request">
                수정 지시: {{ entry.request }}
              </p>
              <p>{{ entry.feedback }}</p>
              <details
                v-for="step in entry.steps || []"
                :key="step.role"
              >
                <summary>
                  {{ roleLabel(step.role) }} ·
                  {{ step.report ? "기록된 결과" : "미수행" }}
                </summary>
                <MarkdownView
                  v-if="step.report"
                  :text="step.report"
                />
              </details>
            </article>
          </details>
          <button
            v-if="['ACTIVE', 'REVIEW'].includes(selected.status)"
            class="cancel secondary"
            :disabled="busy || autoRunning || !canAct"
            @click="cancel"
          >
            업무 취소
          </button>
        </template>
        <div
          v-else
          class="empty-detail"
        >
          <h2>검토할 업무를 선택하세요</h2>
          <p>팀의 진행 상황과 역할별 결과를 이곳에서 확인합니다.</p>
        </div>
      </section>
    </div>
  </main>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { useStore } from "vuex";
import { revenueDraft, takeDraft } from "@/utils/companyDraft";
import { getCompany, createTask, actOnTask } from "@/api/companyApi";
import MarkdownView from "@/components/common/MarkdownView.vue";
import CompanyRoutines from "@/components/company/CompanyRoutines.vue";
import CodexBridge from "@/components/company/CodexBridge.vue";
import PlanningReply from "@/components/company/PlanningReply.vue";
import { apiErrorMessage } from "@/utils/apiError";
const roles = [
  { id: "PLANNING", label: "기획부" },
  { id: "DESIGN", label: "디자인부" },
  { id: "DEVELOPMENT", label: "개발부" },
  { id: "VERIFICATION", label: "검증부" },
];
const views = [
  { id: "tasks", label: "업무 현황" },
  { id: "approvals", label: "승인함" },
  { id: "knowledge", label: "지식 검색" },
];
const tasks = ref([]),
  used = ref(null),
  limit = ref(null),
  loaded = ref(false),
  loading = ref(false),
  busy = ref(false),
  readError = ref(""),
  actionError = ref(""),
  notice = ref("");
const selectedId = ref(null),
  view = ref("tasks"),
  department = ref("ALL"),
  query = ref(""),
  title = ref(""),
  brief = ref(""),
  feedback = ref(""),
  replyDirty = ref(false),
  codeResult = ref(""),
  externalConfirmed = ref(false),
  approvalConfirmed = ref(false),
  detail = ref(null);
const createForm = ref(null),
  autoRunning = ref(false),
  autoStop = ref(false);
let disposed = false,
  revision = 0;
const error = computed(() =>
  [readError.value, actionError.value].filter(Boolean).join(" ")
);
const canAct = computed(
  () => loaded.value && !loading.value && !readError.value
);
const selected = computed(() =>
  tasks.value.find((t) => t.id === selectedId.value)
);
const stepFor = (task, role) => (task.steps || []).find((s) => s.role === role);
const reportFor = (task, role) => stepFor(task, role)?.report || "";
const assignedRoles = (task) =>
  (task.steps || []).map((step) => ({
    id: step.role,
    label: roleLabel(step.role),
  }));
const completed = (task) =>
  (task.steps || []).filter((step) => step.report?.trim()).length;
const nextRole = (task) =>
  task.status === "ACTIVE"
    ? (task.steps || []).find((step) => !step.report?.trim())?.role
    : null;
const roleLabel = (role) =>
  roles.find((r) => r.id === role)?.label || "대표 검토";
const statusLabel = (status) =>
  ({
    ACTIVE: "진행 중",
    REVIEW: "승인 대기",
    APPROVED: "승인 완료",
    CANCELED: "취소됨",
    CANCELLED: "취소됨",
  }[status] || "상태 확인 필요");
const count = (status) => tasks.value.filter((t) => t.status === status).length;
const time = (value) =>
  value && !Number.isNaN(Date.parse(value))
    ? new Date(value).toLocaleString("ko-KR", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Seoul",
      })
    : "시각 미확인";
const filtered = computed(() =>
  tasks.value.filter(
    (task) =>
      (view.value !== "approvals" || task.status === "REVIEW") &&
      (department.value === "ALL" || nextRole(task) === department.value) &&
      (!query.value.trim() ||
        [task.title, task.brief, ...(task.steps || []).map((s) => s.report)]
          .join(" ")
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()))
  )
);
function resetReview() {
  replyDirty.value = false;
  externalConfirmed.value = false;
  approvalConfirmed.value = false;
  feedback.value = "";
  codeResult.value = "";
}
async function select(id) {
  if (busy.value || autoRunning.value) return;
  if (
    (replyDirty.value || feedback.value || codeResult.value) &&
    !window.confirm("입력 중인 수정 지시·개발 결과를 버리고 업무를 바꿀까요?")
  )
    return;
  selectedId.value = id;
  resetReview();
  await nextTick();
  if (window.innerWidth < 800)
    detail.value?.scrollIntoView({ block: "start", behavior: "smooth" });
  detail.value?.focus({ preventScroll: true });
}
async function load() {
  if (loading.value || busy.value) return;
  const current = ++revision;
  loading.value = true;
  readError.value = "";
  try {
    const data = await getCompany();
    if (disposed || current !== revision) return;
    if (!Array.isArray(data?.tasks))
      throw new Error("Invalid company response");
    const previousVersion = selected.value?.version;
    const refreshed = data.tasks.find((task) => task.id === selectedId.value);
    if (
      refreshed &&
      previousVersion !== undefined &&
      refreshed.version !== previousVersion
    ) {
      resetReview();
    }
    tasks.value = data.tasks;
    used.value = Number.isFinite(data.used) ? data.used : null;
    limit.value = Number.isFinite(data.limit) ? data.limit : null;
    loaded.value = true;
    if (!tasks.value.some((t) => t.id === selectedId.value)) {
      selectedId.value = tasks.value[0]?.id ?? null;
      resetReview();
    }
  } catch (failure) {
    if (!disposed && current === revision)
      readError.value = apiErrorMessage(
        failure,
        "업무 현황을 불러오지 못했습니다. 다시 조회해 주세요."
      );
  } finally {
    if (!disposed && current === revision) loading.value = false;
  }
}
async function create() {
  if (busy.value || !canAct.value || !title.value.trim() || !brief.value.trim())
    return;
  if (!confirmDiscard()) return;
  busy.value = true;
  actionError.value = "";
  notice.value = "";
  try {
    const previousIds = new Set(tasks.value.map((task) => task.id));
    const response = await createTask({
      title: title.value.trim(),
      brief: brief.value.trim(),
    });
    if (disposed) return;
    const created = response?.tasks?.find((task) => !previousIds.has(task.id));
    if (created) {
      selectedId.value = created.id;
      resetReview();
      view.value = "tasks";
      department.value = "ALL";
      query.value = "";
    }
    if (disposed) return;
    title.value = "";
    brief.value = "";
    notice.value = "업무를 등록했습니다.";
  } catch (failure) {
    if (!disposed)
      actionError.value = apiErrorMessage(
        failure,
        "업무 등록에 실패했습니다. 입력 내용을 유지했습니다."
      );
  } finally {
    if (!disposed) busy.value = false;
  }
  if (!disposed) await load();
}
function confirmDiscard(action) {
  const pending = (replyDirty.value && !["REWORK", "DECIDE"].includes(action)) ||
    (feedback.value && action !== "REVISE") ||
    (codeResult.value && action !== "CODEX_RESULT");
  return !pending || window.confirm("저장하지 않은 회신이나 입력 내용을 버리고 진행할까요?");
}
function reply(action, text, role) {
  return act(action, text, false, role);
}
async function act(action, text, automatic = false, role) {
  if (
    busy.value ||
    !canAct.value ||
    !selected.value ||
    (autoRunning.value && !automatic)
  )
    return false;
  if (action === "RUN" && !automatic && !externalConfirmed.value) return false;
  if (action === "APPROVE" && !approvalConfirmed.value) return false;
  if (!automatic && !confirmDiscard(action)) return false;
  const task = selected.value,
    expected = nextRole(task),
    before = task.version;
  busy.value = true;
  actionError.value = "";
  notice.value = "";
  let success = false,
    resultVersion = null;
  try {
    const response = await actOnTask(task.id, {
      action,
      version: before,
      role,
      ...(text ? { text: text.trim() } : {}),
    });
    if (disposed) return false;
    const updated = response?.tasks?.find((item) => item.id === task.id);
    resultVersion = updated?.version;
    if (
      action === "RUN" &&
      (!updated ||
        !reportFor(updated, expected)?.trim() ||
        updated.version <= before)
    ) {
      actionError.value =
        updated?.feedback ||
        "역할 결과가 생성되지 않았습니다. 현황을 확인한 뒤 다시 시도하세요.";
    } else {
      resetReview();
      notice.value = action === "REWORK"
        ? roleLabel(role) + "부터 다시 진행합니다. 실행 버튼을 눌러주세요."
        : action === "DECIDE" ? "선택한 방향을 저장했습니다." : "업무 상태를 반영했습니다.";
      success = true;
    }
  } catch (failure) {
    if (!disposed)
      actionError.value = apiErrorMessage(
        failure,
        "요청을 처리하지 못했습니다. 최신 상태를 확인한 뒤 다시 시도하세요."
      );
  } finally {
    if (!disposed) busy.value = false;
  }
  if (!disposed) await load();
  return (
    success &&
    !readError.value &&
    (!automatic ||
      (selected.value?.id === task.id &&
        selected.value?.version === resultVersion))
  );
}
async function runSequence(throughReview) {
  if (
    autoRunning.value ||
    busy.value ||
    !externalConfirmed.value ||
    !canAct.value
  )
    return;
  const id = selected.value?.id;
  if (!id || !confirmDiscard()) return;
  const remaining = selected.value.steps.length - completed(selected.value);
  if (throughReview && !window.confirm(
    `검증까지 최대 ${remaining}회 외부 AI를 호출합니다. 오늘 남은 한도는 ${limit.value - used.value}회입니다. 개발은 분석 보고서만 작성하며 코드 변경, 승인, 배포는 하지 않습니다. 진행할까요?`
  )) return;
  autoRunning.value = true;
  autoStop.value = false;
  try {
    for (let turn = 0; turn < roles.length; turn++) {
      const task = selected.value,
        role = task && nextRole(task);
      if (
        disposed ||
        autoStop.value ||
        task?.id !== id ||
        task.status !== "ACTIVE" ||
        !role ||
        (!throughReview && role === "DEVELOPMENT") ||
        used.value === null ||
        limit.value === null ||
        used.value >= limit.value
      )
        break;
      if (!(await act("RUN", undefined, true))) break;
      if (nextRole(selected.value) === role) break;
    }
  } finally {
    autoRunning.value = false;
  }
}
async function useDraft(draft) {
  if (busy.value || autoRunning.value || !draft) return;
  if (
    (title.value || brief.value) &&
    !window.confirm("작성 중인 업무 지시를 선택한 초안으로 바꿀까요?")
  )
    return;
  title.value = String(draft.title || "").slice(0, 200);
  brief.value = String(draft.brief || "").slice(0, 12000);
  await nextTick();
  if (createForm.value) {
    createForm.value.open = true;
    createForm.value.scrollIntoView({ block: "start", behavior: "smooth" });
    createForm.value.querySelector("input")?.focus({ preventScroll: true });
  }
}
function reviewResult(text) {
  if (!busy.value && typeof text === "string") codeResult.value = text;
}
function cancel() {
  if (window.confirm("이 업무를 취소할까요?")) act("CANCEL");
}
const store = useStore();
onMounted(() => {
  load();
  const draft = takeDraft(store.getters["auth/user"]);
  if (draft) {
    useDraft(draft);
    notice.value = "채팅에서 가져온 초안입니다. 등록 전에 내용을 확인하세요. 새로고침하면 사라집니다.";
  }
});
onBeforeUnmount(() => {
  disposed = true;
  autoStop.value = true;
  revision++;
});
</script>
<style scoped>
.company-page {
  max-width: var(--page-width);
  margin: auto;
  padding: 28px 24px 60px;
  color: var(--text-primary);
}
.office-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20px;
  margin-bottom: 24px;
}
.eyebrow {
  font-size: 11px !important;
  letter-spacing: 0.12em;
  color: var(--accent) !important;
  font-weight: 700;
}
h1 {
  font-size: 30px;
  margin: 6px 0;
}
h2 {
  font-size: 20px;
}
h3 {
  font-size: 16px;
}
p {
  font-size: 13px;
  line-height: 1.75;
  color: var(--text-secondary);
}
button,
input,
textarea {
  font: inherit;
}
button {
  min-height: 44px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-control);
  padding: 10px 16px;
  background: var(--accent);
  color: var(--text-on-accent);
  cursor: pointer;
  font-size: 13px;
  font-weight: 700;
}
button.secondary {
  background: var(--surface);
  color: var(--text-secondary);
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
.overview {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 22px;
}
.overview article {
  padding: 20px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.overview span {
  display: block;
  font-size: 12px;
  color: var(--text-muted);
}
.overview strong {
  display: block;
  font-size: 28px;
  margin-top: 10px;
}
.overview small {
  font-size: 16px;
  color: var(--text-muted);
}
.create-card,
.organization,
.task-list,
.task-detail {
  border: 1px solid var(--card-border);
  border-radius: var(--radius-card);
  background: var(--surface);
}
summary {
  padding: 16px;
  cursor: pointer;
  min-height: 44px;
  font-size: 14px;
  font-weight: 700;
}
summary span {
  font-size: 12px;
  font-weight: 400;
  color: var(--text-muted);
  margin-left: 12px;
}
form {
  padding: 0 18px 18px;
}
fieldset {
  padding: 0;
  border: 0;
  min-width: 0;
}
label {
  display: grid;
  gap: 8px;
  font-size: 13px;
  margin: 14px 0;
}
input:not([type="checkbox"]),
textarea {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: var(--input-text);
  border-radius: var(--radius-control);
  padding: 12px;
}
textarea {
  resize: vertical;
}
.view-tabs,
.department-list {
  display: flex;
  gap: 8px;
  overflow-x: auto;
}
.view-tabs {
  margin: 22px 0 16px;
}
.view-tabs button,
.department-list button {
  white-space: nowrap;
  background: transparent;
  color: var(--text-secondary);
}
.view-tabs .active,
.department-list .selected {
  background: var(--accent-dim);
  color: var(--accent);
  border-color: var(--accent);
}
.organization {
  padding: 16px;
}
.organization > div:first-child {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.organization span,
.organization small {
  color: var(--text-muted);
  font-size: 12px;
}
.organization small {
  display: block;
  margin-top: 10px;
}
.search {
  max-width: 640px;
  margin: 20px 0;
}
.workspace {
  display: grid;
  grid-template-columns: minmax(260px, 0.8fr) minmax(0, 1.7fr);
  gap: 18px;
  align-items: start;
}
.task-list {
  padding: 16px;
}
.task-list h2 {
  margin: 0 0 16px;
}
.task-list h2 small {
  color: var(--text-muted);
}
.task-row {
  display: grid;
  gap: 10px;
  width: 100%;
  text-align: left;
  background: var(--surface-2);
  color: var(--text-primary);
  margin-bottom: 10px;
  font-weight: 400;
}
.task-row.selected {
  border-color: var(--accent);
}
.task-top {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: space-between;
}
.badge {
  display: inline-block;
  padding: 4px 8px;
  background: var(--accent-dim);
  color: var(--accent);
  border-radius: 6px;
  font-size: 11px;
}
.task-top small,
.progress-label {
  font-size: 11px;
  color: var(--text-muted);
}
.task-brief {
  font-size: 12px;
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.task-detail {
  padding: 24px;
  min-width: 0;
  scroll-margin-top: 86px;
}
.brief {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.meta {
  color: var(--text-muted);
  font-size: 11px;
}
.workflow {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  margin: 20px 0;
}
.workflow > div {
  padding: 12px 8px;
  border-radius: 8px;
  background: var(--surface-2);
}
.workflow small,
.workflow strong {
  display: block;
  font-size: 11px;
}
.workflow strong {
  margin-top: 6px;
  color: var(--text-muted);
}
.workflow .done strong {
  color: var(--accent);
}
.workflow .current {
  outline: 1px solid var(--accent);
}
.action-panel {
  padding: 18px;
  background: var(--surface-2);
  border-radius: var(--radius-control);
  margin: 18px 0;
}
.check {
  display: flex;
  align-items: flex-start;
  line-height: 1.7;
}
.check input {
  margin-top: 4px;
}
.feedback {
  padding: 12px;
  border-left: 3px solid var(--accent);
  background: var(--surface-2);
  white-space: pre-wrap;
}
.meeting details {
  border-top: 1px solid var(--card-border);
}
.meeting details > small {
  display: block;
  color: var(--text-muted);
  padding: 0 16px;
}
.meeting :deep(.md-body) {
  padding: 12px 16px;
  overflow-wrap: anywhere;
}
.cancel {
  margin-top: 24px;
  color: var(--danger-color) !important;
}
.error {
  color: var(--danger-color);
}
.empty,
.empty-detail {
  padding: 24px;
  color: var(--text-muted);
}
@media (max-width: 800px) {
  .company-page {
    padding: 20px 14px 40px;
  }
  .overview {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .overview article {
    padding: 14px;
  }
  .office-header {
    align-items: flex-start;
    flex-direction: column;
  }
  .office-header button {
    width: 100%;
  }
  .workspace {
    grid-template-columns: 1fr;
  }
  .task-detail {
    padding: 16px;
  }
  .task-list {
    max-height: 420px;
    overflow-y: auto;
  }
  .action-panel {
    padding: 14px;
  }
  .action-panel > button {
    width: 100%;
  }
  summary span {
    display: block;
    margin: 6px 0 0;
  }
}
</style>
