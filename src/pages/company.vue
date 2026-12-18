<template>
  <main
    class="company-page"
    :class="{ 'detail-mode': mobileDetail }"
  >
    <header
      v-show="!mobileDetail"
      class="office-header"
    >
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
    <ReviewEntry v-if="loaded && !mobileDetail" />
    <div
      v-if="mobileDetail"
      class="detail-nav"
    >
      <button
        class="secondary"
        aria-label="업무 목록"
        @click="backToList"
      >
        ← 업무 목록
      </button>
      <span>오늘 AI {{ used ?? "—" }} / {{ limit ?? "—" }}</span>
      <button
        class="secondary"
        :disabled="busy || loading || autoRunning"
        @click="load"
      >
        새로고침
      </button>
    </div>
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
      v-show="!mobileDetail"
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
        <span title="한국 시간 기준">오늘 AI</span><strong>{{ used ?? "—" }} <small>/ {{ limit ?? "—" }}</small></strong>
      </article>
    </section>
    <details
      v-show="!mobileDetail"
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
      v-show="!mobileDetail"
      :tasks="tasks"
      @draft="useDraft"
    />
    <CompanyMaintenance
      v-show="!mobileDetail"
      ref="maintenance"
      :disabled="busy || loading || autoRunning || !canAct"
      @open="openMaintenanceTask"
      @draft="useDraft"
    />
    <button
      v-show="!mobileDetail"
      class="attention-filter secondary"
      aria-label="대표 확인 필요"
      :aria-pressed="view === 'attention'"
      :disabled="busy || autoRunning || loading"
      @click="canLeaveDetail() && changeView(view === 'attention' ? 'tasks' : 'attention')"
    >
      <span>대표 확인 필요 <strong>{{ attentionCount }}</strong></span>
      <small>{{ view === 'attention' ? '전체 보기' : '방향 선택 · 실패 · 승인' }}</small>
    </button>
    <nav
      v-show="!mobileDetail"
      class="view-tabs"
      aria-label="대표실 화면"
    >
      <button
        v-for="item in views"
        :key="item.id"
        :class="{ active: view === item.id }"
        :aria-pressed="view === item.id"
        :disabled="busy || autoRunning || loading"
        @click="canLeaveDetail() && changeView(item.id)"
      >
        {{ item.label }}
      </button>
    </nav>
    <section
      v-show="!mobileDetail && !['approvals', 'done', 'attention'].includes(view)"
      class="organization"
      aria-label="부서별 업무 필터"
    >
      <div>
        <strong>AI 팀 조직도</strong><span>기획 → 디자인 → 개발 → 검증 → 대표 승인</span>
      </div>
      <div class="department-list">
        <button
          :disabled="busy || autoRunning || loading"
          :class="{ selected: department === 'ALL' }"
          :aria-pressed="department === 'ALL'"
          @click="canLeaveDetail() && (department = 'ALL')"
        >
          전체 부서
        </button><button
          v-for="role in roles"
          :disabled="busy || autoRunning || loading"
          :key="role.id"
          :class="{ selected: department === role.id }"
          :aria-pressed="department === role.id"
          @click="canLeaveDetail() && (department = role.id)"
        >
          {{ role.label }}
        </button>
      </div>
      <small>부서 필터는 현재 담당 차례를 기준으로 합니다.</small>
    </section>
    <label
      v-show="!mobileDetail"
      class="search"
    ><span>{{ view === "knowledge" ? "업무·회의 결과 검색" : "업무 검색"
    }}</span><input
      :disabled="busy || autoRunning || loading"
      :value="query"
      @input="searchTasks"
      type="search"
      placeholder="업무명, 지시 또는 역할별 결과 검색"
    ></label>
    <div class="workspace">
      <section
        v-show="!mobileDetail"
        class="task-list"
        aria-label="업무 목록"
      >
        <h2>
          {{
            view === 'attention' ? '대표 확인 필요' : views.find(item => item.id === view)?.label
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
          :class="{ selected: !mobile && selectedId === task.id, pending: task.status === 'REVIEW' }"
          :disabled="busy || autoRunning || loading"
          :aria-pressed="!mobile && selectedId === task.id"
          @click="select(task.id)"
        >
          <span class="task-top">
            <span
              v-if="attention.get(task.id)"
              class="attention-badge"
            >대표 확인 필요 · {{ attention.get(task.id) }}</span>
            <span
              v-else
              class="badge"
            >{{ statusLabel(task.status) }}</span>
            <small>{{ time(task.updatedAt) }}</small>
          </span><strong>{{ task.title }}</strong><span class="task-brief">{{ task.brief }}</span><span class="progress-label">{{ completed(task) }} / {{ (task.steps || []).length }} 역할 완료 ·
            {{ nextRole(task) ? roleLabel(nextRole(task)) : statusLabel(task.status) }}</span>
        </button>
      </section>
      <section
        v-if="!mobile || mobileDetail"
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
            <span
              v-if="attention.get(selected.id)"
              class="attention-badge"
            >
              대표 확인 필요 · {{ attention.get(selected.id) }}
            </span>
          </header>
          <details
            :key="selected.id"
            :open="!completed(selected)"
            class="brief-info"
          >
            <summary>업무 지시 · 상세 정보</summary>
            <p class="brief">
              {{ selected.brief }}
            </p>
            <p class="meta">
              등록 {{ time(selected.createdAt) }} · 최근 갱신 {{ time(selected.updatedAt) }}
            </p>
          </details>
          <section
            v-if="progress && progress.id === selected.id && progress.version === selected.version"
            class="reply-progress"
            role="status"
            aria-live="polite"
          >
            <strong>{{ progress.title }}</strong>
            <p>{{ progress.message }}</p>
            <ul v-if="progress.items?.length">
              <li
                v-for="(item, i) in progress.items"
                :key="i"
              >
                {{ item }}
              </li>
            </ul>
            <button
              v-if="progress.done"
              class="secondary"
              @click="showReport(progress.role)"
            >
              {{ roleLabel(progress.role) }} 결과 보기
            </button>
          </section>
          <p
            v-if="selected.feedback && !selected.revisionBrief?.includes(selected.feedback)"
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
            <button
              v-for="role in assignedRoles(selected)"
              :key="role.id"
              :disabled="busy || autoRunning || loading || !reportFor(selected, role.id)"
              @click="showReport(role.id)"
              :class="{
                done: reportFor(selected, role.id),
                current: nextRole(selected) === role.id,
              }"
            >
              <small>{{ role.label }}</small><strong>{{
                reportFor(selected, role.id)
                  ? "결과 보기"
                  : nextRole(selected) === role.id
                    ? "현재 차례"
                    : "미수행"
              }}</strong>
            </button>
          </div>
          <PlanningReply
            ref="replyPanel"
            v-if="['ACTIVE', 'REVIEW'].includes(selected.status) && completed(selected) > 0 && (!autoRunning || replying)"
            :key="selected.id + ':' + selected.version"
            :task="selected"
            :draft-key="draftKey"
            :can-run="canRun"
            :disabled="busy || autoRunning || !canAct"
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
                수행하지 않습니다. 웹 도구는 보고서 검토와 업무 승인을 마친 뒤
                ‘자동 개발’에서 공개할 수 있습니다. 별도로 개발한 결과가 있다면 아래에 등록하세요.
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
          <CompanyBuild
            v-if="selected.status === 'APPROVED'"
            :key="'build-' + selected.id"
            :task="selected"
            :disabled="busy || loading || autoRunning || !canAct"
            @updated="load"
            @dirty="buildDirty = $event"
          />
          <CompanyDelivery
            v-if="selected.status === 'APPROVED'"
            :key="'delivery-' + selected.id"
            :task="selected"
            :disabled="busy || loading || autoRunning || !canAct"
            @updated="load"
          />
          <section
            v-if="!['ACTIVE', 'REVIEW'].includes(selected.status)"
            class="meeting"
          >
            <div
              v-if="selected.status === 'APPROVED'"
              class="maintenance-link"
            >
              <strong>승인 후 유지보수 · 보고서 점검</strong>
              <p>검증 기록과 개발 결과 등록 여부를 매시간 점검합니다. 승인한 결과를 유지하면서 수정할 내용을 새 업무로 보낼 수 있습니다.</p>
              <p
                v-if="maintenance?.countFor(selected.id)"
                role="status"
              >
                이 업무에 확인할 항목이 {{ maintenance.countFor(selected.id) }}건 있습니다.
              </p>
              <button
                class="secondary"
                @click="showMaintenance"
              >
                유지보수팀 점검 보기
              </button>
              <button @click="followUp(selected)">
                수정 요청 작성
              </button>
            </div>
            <h3>팀 회의 · 역할별 결과</h3>
            <p>
              아래 내용은 각 역할의 실제 반환 결과입니다. 아직 실행하지 않은
              역할은 미수행으로 표시합니다.
            </p>
            <details
              v-for="role in assignedRoles(selected)"
              :data-report="role.id"
              :key="role.id"
              :open="!mobile && !!reportFor(selected, role.id)"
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
                  }}</small>
                <ReportInsights
                  :key="selected.id + ':' + role.id"
                  :task="selected"
                  :role="role.id"
                />
                <details :open="!hasBriefing(reportFor(selected, role.id))">
                  <summary>{{ role.label }} 보고서 원문</summary>
                  <MarkdownView :text="reportFor(selected, role.id)" />
                </details>
              </template>
              <p v-else>
                등록된 결과가 없습니다.
              </p>
            </details>
          </section>
          <details
            :key="'activity-' + selected.id"
            class="task-activity"
          >
            <summary>업무 활동 이력 <span>{{ activities.length }}건</span></summary>
            <p>최신순 · 한국 시간 기준. 최근 200개 활동과 보관된 수정 회차를 표시합니다.</p>
            <p v-if="!activities.length">
              기록된 활동이 없습니다.
            </p>
            <ol v-else>
              <li
                v-for="(event, index) in activities"
                :key="index"
                class="activity-entry"
              >
                <div>
                  <strong :class="{ error: event.action === 'RUN_FAILED' }">
                    {{ event.role ? roleLabel(event.role) + ' · ' : '' }}{{ eventLabels[event.action] || "업무 변경" }}
                  </strong>
                  <time>{{ fullTime(event.recordedAt) }}</time>
                </div>
                <button
                  v-if="event.revision && selected.history?.some(entry => entry.revision === event.revision)"
                  class="secondary"
                  @click="openRevision(event.revision)"
                >
                  {{ event.revision }}회차 보기
                </button>
              </li>
            </ol>
          </details>
          <details
            v-if="selected.history?.length"
            :key="'history-' + selected.id"
            class="history"
          >
            <summary>이전 수정 회차 · {{ selected.history.length }}개</summary>
            <article
              v-for="(entry, index) in selected.history"
              :data-revision="entry.revision"
              tabindex="-1"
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
          <nav
            v-if="mobileDetail && ['ACTIVE','REVIEW'].includes(selected.status)"
            class="step-bar"
            aria-label="업무 바로가기"
          >
            <button
              v-if="completed(selected) && !autoRunning"
              class="secondary"
              @click="jump('.role-feedback')"
            >
              보고서
            </button>
            <button
              v-if="completed(selected) && !autoRunning"
              class="secondary"
              @click="jump('.role-feedback fieldset')"
            >
              회신 작성
            </button>
            <button @click="jump('.action-panel')">
              {{ autoRunning ? "진행 상황" : selected.status === "REVIEW" ? "승인 검토" : roleLabel(nextRole(selected)) + " 실행 설정" }}
            </button>
          </nav>
        </template>
        <div
          v-else
          class="empty-detail"
        >
          <h2>{{ loading ? "업무 확인 중…" : mobileDetail ? "업무를 찾을 수 없습니다" : "검토할 업무를 선택하세요" }}</h2>
          <p>팀의 진행 상황과 역할별 결과를 이곳에서 확인합니다.</p>
        </div>
      </section>
    </div>
  </main>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter, onBeforeRouteUpdate, onBeforeRouteLeave } from "vue-router";
import { useStore } from "vuex";
import { revenueDraft, takeDraft } from "@/utils/companyDraft";
import { getCompany, createTask, actOnTask } from "@/api/companyApi";
import MarkdownView from "@/components/common/MarkdownView.vue";
import CompanyRoutines from "@/components/company/CompanyRoutines.vue";
import CompanyMaintenance from "@/components/company/CompanyMaintenance.vue";
import CompanyDelivery from "@/components/company/CompanyDelivery.vue";
import CompanyBuild from "@/components/company/CompanyBuild.vue";
import ReviewEntry from "@/components/company/ReviewEntry.vue";
import CodexBridge from "@/components/company/CodexBridge.vue";
import PlanningReply from "@/components/company/PlanningReply.vue";
import ReportInsights from "@/components/company/ReportInsights.vue";
import { hasBriefing, reportSummary } from "@/utils/companyInsights";
import { attentionReason, activityLog } from "@/utils/companyActivity";
import { apiErrorMessage } from "@/utils/apiError";
const roles = [
  { id: "PLANNING", label: "기획부" },
  { id: "DESIGN", label: "디자인부" },
  { id: "DEVELOPMENT", label: "개발부" },
  { id: "VERIFICATION", label: "검증부" },
];
const views = [
  { id: "tasks", label: "업무 현황" },
  { id: "active", label: "진행 중" },
  { id: "approvals", label: "승인함" },
  { id: "done", label: "완료" },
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
  buildDirty = ref(false),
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
const canRun = computed(() => canAct.value && used.value !== null &&
  limit.value !== null && used.value < limit.value);
const progress = ref(null);
const maintenance = ref(null);
const replying = ref(false);
let followUpDraft = null;
function followUp(task) {
  const reports = task.steps
    .filter(step => step.report?.trim())
    .map(step => roleLabel(step.role) + " 보고서 발췌\n" + step.report.slice(0, 1200));
  const draft = {
    title: ("[유지보수] " + task.title).slice(0, 200),
    brief: ["승인 업무 #" + task.id + " · " + task.title,
      "수정 요청 및 확인 기준\n",
      "기존 자료는 참고용입니다. 변경할 부분과 검증 결과를 구분해 보고하세요.",
      ...reports].join("\n\n"),
  };
  if (mobileDetail.value) {
    followUpDraft = draft;
    backToList();
  } else useDraft(draft);
}
let returningToMaintenance = false;
function showMaintenance() {
  if (mobileDetail.value) {
    returningToMaintenance = true;
    backToList();
  } else maintenance.value?.reveal();
}
async function openMaintenanceTask(id) {
  if (!canLeaveDetail()) return;
  await load();
  if (disposed || !canAct.value) return;
  const target = tasks.value.find(t => t.id === id);
  if (!target) {
    actionError.value = "연결된 업무를 찾지 못했습니다. 현황을 새로고침하세요.";
    return;
  }
  changeView("tasks");
  await select(target.id);
  await nextTick();
  if (!mobile.value) detail.value?.scrollIntoView({block: "start"});
}
const route = useRoute();
const router = useRouter();
const mobileQuery = window.matchMedia("(max-width: 800px)");
const mobile = ref(mobileQuery.matches);
const mobileDetail = computed(() => mobile.value && !!route.query.task);
const replyPanel = ref(null);
function showReport(role) {
  if (replyPanel.value) {
    replyPanel.value.selectRole(role);
    jump(".role-feedback");
  } else {
    const panel = detail.value?.querySelector(`[data-report="${role}"]`);
    if (panel) {
      panel.open = true;
      panel.scrollIntoView({ block: "start" });
    }
  }
}
const draftKey = computed(() => {
  const user = store.getters["auth/user"]?.username;
  const task = selected.value;
  return user && task ? `company:reply:v1:${encodeURIComponent(user)}:${task.id}:${task.version}` : "";
});
let listPosition = 0;
let returnButton;
function jump(selector) {
  detail.value?.querySelector(selector)?.scrollIntoView({ block: "start" });
}
function backToList() {
  if (window.history.state?.companyList) router.back();
  else router.replace({ path: route.path, query: { ...route.query, task: undefined } });
}
function canLeaveDetail() {
  if (busy.value || autoRunning.value) return false;
  return !(feedback.value || codeResult.value || buildDirty.value) ||
    window.confirm("입력 중인 작업 지시나 개발 결과를 버릴까요?");
}
onBeforeRouteUpdate((to, from) => to.query.task === from.query.task || canLeaveDetail());
onBeforeRouteLeave(() => {
  if (!store.getters["auth/isAuthenticated"]) return true;
  if (autoRunning.value) autoStop.value = true;
  return !(feedback.value || codeResult.value || buildDirty.value) || window.confirm("입력 중인 작업 지시나 개발 결과를 버릴까요?");
});
function resize() {
  mobile.value = mobileQuery.matches;
}
watch(() => route.query.task, async (id) => {
  if (route.path !== "/company") return;
  resetReview();
  selectedId.value = tasks.value.find(t => String(t.id) === id)?.id ?? null;
  notice.value = "";
  actionError.value = "";
  await nextTick();
  if (id) {
    window.scrollTo(0, 0);
    detail.value?.focus({ preventScroll: true });
  } else {
    if (followUpDraft) {
      const draft = followUpDraft;
      followUpDraft = null;
      await useDraft(draft);
      return;
    }
    if (returningToMaintenance) {
      returningToMaintenance = false;
      maintenance.value?.reveal();
      return;
    }
    returnButton?.focus({ preventScroll: true });
    window.scrollTo(0, listPosition);
  }
});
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
const attention = computed(() => new Map(tasks.value.map(task => [task.id, attentionReason(task)])));
const attentionCount = computed(() => [...attention.value.values()].filter(Boolean).length);
const activities = computed(() => selected.value ? activityLog(selected.value) : []);
const eventLabels = {
  CREATE: "업무 등록", RUN: "AI 보고서 작성", RUN_FAILED: "실행 실패",
  CODEX_RESULT: "개발 결과 등록", REWORK: "재검토 요청", DECIDE: "방향 확정",
  REVISE: "전체 재작업 요청", APPROVE: "업무 승인", CANCEL: "업무 취소",
  SNAPSHOT: "이전 결과 보관",
};
const fullTime = value => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" })
  : "시각 미확인";
function openRevision(number) {
  const history = detail.value?.querySelector(".history");
  if (!history) return;
  history.open = true;
  const entry = history.querySelector(`[data-revision="${number}"]`);
  entry?.focus({ preventScroll: true });
  entry?.scrollIntoView({block:"start"});
}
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
      (view.value !== "attention" || attention.value.get(task.id)) &&
      (view.value !== "active" || task.status === "ACTIVE") &&
      (view.value !== "done" || task.status === "APPROVED") &&
      (department.value === "ALL" || nextRole(task) === department.value) &&
      (!query.value.trim() ||
        [task.title, task.brief, ...(task.steps || []).map((s) => s.report)]
          .join(" ")
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()))
  ).sort((a, b) => Number(b.status === "REVIEW") - Number(a.status === "REVIEW"))
);
function changeView(id) {
  view.value = id;
  department.value = "ALL";
  query.value = "";
}
function searchTasks(event) {
  if (!canLeaveDetail()) {
    event.target.value = query.value;
    return;
  }
  query.value = event.target.value;
}
watch([filtered, mobile], ([rows]) => {
  if (mobile.value || rows.some(t => t.id === selectedId.value)) return;
  resetReview();
  selectedId.value = rows[0]?.id ?? null;
});
function resetReview() {
  buildDirty.value = false;
  replyDirty.value = false;
  externalConfirmed.value = false;
  approvalConfirmed.value = false;
  feedback.value = "";
  codeResult.value = "";
}
async function select(id) {
  if (!canLeaveDetail()) return;
  if (mobile.value) {
    listPosition = window.scrollY;
    returnButton = document.activeElement;
    await router.push({ path: route.path, query: { ...route.query, task: String(id) }, state: {companyList:true} });
    return;
  }
  if (selectedId.value === id) return;
  selectedId.value = id;
  resetReview();
  await nextTick();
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
    if (mobile.value) {
      selectedId.value = tasks.value.find(t => String(t.id) === route.query.task)?.id ?? null;
    } else if (!tasks.value.some((t) => t.id === selectedId.value)) {
      selectedId.value = filtered.value.find(t => String(t.id) === route.query.task)?.id ?? filtered.value[0]?.id ?? null;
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
  if (!canLeaveDetail()) return;
  busy.value = true;
  actionError.value = "";
  notice.value = "";
  let newId;
  try {
    const previousIds = new Set(tasks.value.map((task) => task.id));
    const response = await createTask({
      title: title.value.trim(),
      brief: brief.value.trim(),
    });
    if (disposed) return;
    const created = response?.tasks?.find((task) => !previousIds.has(task.id));
    if (created) {
      newId = created.id;
      tasks.value = response.tasks;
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
  if (!disposed && newId && mobile.value) {
    createForm.value.open = false;
    await select(newId);
  }
}
function confirmDiscard(action) {
  const pending = buildDirty.value || (replyDirty.value && !["REWORK", "DECIDE"].includes(action)) ||
    (feedback.value && action !== "REVISE") ||
    (codeResult.value && action !== "CODEX_RESULT");
  return !pending || window.confirm("저장하지 않은 회신이나 입력 내용을 버리고 진행할까요?");
}
async function reply(action, text, role, runAfter = false) {
  if (!runAfter) return act(action, text, false, role);
  const task = selected.value;
  if (!task || autoRunning.value || busy.value || !canRun.value) return;
  const index = task.steps.findIndex(s => s.role === role && s.report?.trim());
  if (index < 0 || !["REWORK", "DECIDE"].includes(action)) return;
  const target = task.steps[index + (action === "DECIDE" ? 1 : 0)]?.role;
  if (!target || !confirmDiscard(action)) return;
  const label = roleLabel(target);
  const update = (title, message, done = false) => {
    if (disposed || selected.value?.id !== task.id) return;
    progress.value = {
      id: task.id, version: selected.value.version, role: target, title, message, done,
      items: done ? reportSummary(reportFor(selected.value, target)).items : [],
    };
    nextTick(() => jump(".reply-progress"));
  };
  replying.value = true;
  autoRunning.value = true;
  autoStop.value = false;
  try {
    update("회신 전송 중", roleLabel(role) + "에 보낼 내용을 저장하고 있습니다.");
    const saved = await act(action, text, true, role);
    if (!saved || autoStop.value || !canRun.value || nextRole(selected.value) !== target) {
      update("자동 실행 중단", saved
        ? "회신을 저장했습니다. 실행 한도와 현재 단계를 확인하고 직접 실행하세요."
        : "회신 처리 결과를 확인할 수 없어 AI를 호출하지 않았습니다. 최신 업무와 활동 이력을 확인하세요.");
      return;
    }
    update("회신 전달 완료 · " + label + " 작업 중", "결과가 도착하면 여기에 표시합니다. 이 화면에서 기다려 주세요.");
    const finished = await act("RUN", undefined, true);
    if (!finished) {
      update(label + " 결과 확인 필요", "회신은 저장됐습니다. " + (actionError.value || "활동 이력과 최신 보고서를 확인한 후 필요하면 해당 역할만 다시 실행하세요."));
      return;
    }
    const next = nextRole(selected.value);
    update(label + " 작업 완료", next
      ? "회신을 반영한 보고서가 도착했습니다. 다음 차례는 " + roleLabel(next) + "입니다."
      : "최종 보고서가 도착했습니다. 검토 후 승인해 주세요.", true);
  } finally {
    replying.value = false;
    autoRunning.value = false;
    notice.value = "";
  }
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
    submittedKey = draftKey.value,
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
    if (!updated || !Number.isFinite(updated.version) || updated.version <= before) {
      actionError.value = "변경된 업무 버전을 확인하지 못했습니다.";
    } else if (action === "RUN" && !reportFor(updated, expected)?.trim()) {
      actionError.value =
        updated?.feedback ||
        "역할 결과가 생성되지 않았습니다. 현황을 확인한 뒤 다시 시도하세요.";
    } else {
      if (submittedKey) {
        try {
          sessionStorage.removeItem(submittedKey);
        } catch {
          // Storage can be unavailable in private browsing.
        }
      }
      if (!mobile.value && updated && (
        (view.value === "approvals" && updated.status !== "REVIEW") ||
        (view.value === "attention" && !attentionReason(updated)) ||
        (view.value === "active" && updated.status !== "ACTIVE") ||
        (department.value !== "ALL" && nextRole(updated) !== department.value) ||
        query.value.trim()
      )) changeView("tasks");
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
  if (!disposed && success && action === "APPROVE") maintenance.value?.refresh();
  if (!disposed && success && mobileDetail.value && !automatic) {
    await nextTick();
    window.scrollTo(0, 0);
  }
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
  mobileQuery.addEventListener("change", resize);
  load();
  const draft = takeDraft(store.getters["auth/user"]);
  if (draft) {
    useDraft(draft);
    notice.value = "채팅에서 가져온 초안입니다. 등록 전에 내용을 확인하세요. 새로고침하면 사라집니다.";
  }
});
onBeforeUnmount(() => {
  mobileQuery.removeEventListener("change", resize);
  disposed = true;
  autoStop.value = true;
  revision++;
});
</script>
<style scoped>
.company-page {
  max-width: 1680px;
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
  grid-template-columns: clamp(250px, 22vw, 348px) minmax(0, 1fr);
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
  container: report-area / inline-size;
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
.workflow > button {
  padding: 12px 8px;
  min-height: 52px;
  border: 1px solid transparent;
  color: var(--text-primary);
  text-align: left;
  border-radius: 8px;
  background: var(--surface-2);
}
.workflow button:disabled { opacity: 1; }
.meeting details { scroll-margin-top: 142px; }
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
.reply-progress, .maintenance-link {
  border: 1px solid var(--card-border);
  background: var(--surface-2);
  border-radius: var(--radius-control);
  padding: 16px;
  margin: 14px 0;
  line-height: 1.65;
  scroll-margin-top: 142px;
}
.reply-progress strong { color: var(--accent); }
.reply-progress ul { padding-left: 18px; font-size: 14px; }
.reply-progress button, .maintenance-link button { margin-top: 10px; }
.maintenance-link button { margin-right: 8px; }
.auto-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 10px;
}
.auto-actions button {
  flex: 1 1 150px;
}
.brief-info summary {
  padding: 12px 0;
  color: var(--text-secondary);
}
.task-row.pending .badge {
  background: var(--accent);
  color: var(--text-on-accent);
}
.attention-filter {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 12px;
  padding: 10px 12px;
}
.attention-filter strong { color: var(--accent); margin-left: 4px; }
.attention-filter[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-dim); }
.attention-badge {
  display: inline-block;
  border-radius: 6px;
  padding: 4px 8px;
  background: var(--accent);
  color: var(--text-on-accent);
  font-size: 12px;
  font-weight: 700;
}
.task-activity { border-block: 1px solid var(--card-border); }
.task-activity ol { list-style: none; padding: 0; margin: 0; }
.activity-entry {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  border-top: 1px solid var(--card-border);
  padding: 12px 0;
  font-size: 14px;
}
.activity-entry time { display: block; margin-top: 4px; font-size: 12px; color: var(--text-secondary); }
.history article { scroll-margin-top: 140px; }
.history article:focus { outline: 1px solid var(--accent); }
.history article p { white-space: pre-wrap; }
.task-row, .task-detail {
  overflow-wrap: anywhere;
  min-width: 0;
}
.task-detail > header h2 {
  margin: 6px 0 10px;
  line-height: 1.4;
}
.task-detail :deep(.role-feedback), .task-detail :deep(fieldset) {
  scroll-margin-top: 88px;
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
    display: flex;
    flex-direction: column;
    padding: 12px 12px 40px;
  }
  .company-page.detail-mode {
    padding-top: 74px;
    padding-bottom: calc(88px + env(safe-area-inset-bottom));
  }
  .resources {
    order: 1;
    margin-top: 16px;
  }
  .overview {
    grid-template-columns: repeat(3, minmax(0, 1fr)) 1.25fr;
    gap: 0;
    background: var(--surface);
    border-radius: var(--radius-card);
    border: 1px solid var(--card-border);
    margin-bottom: 12px;
  }
  .overview article {
    padding: 10px 0;
    text-align: center;
    border: none;
    background: transparent;
  }
  .overview strong {
    font-size: 19px;
    margin-top: 4px;
  }
  .overview small {
    font-size: 12px;
  }
  .office-header {
    margin-bottom: 10px;
    gap: 6px;
  }
  h1 { font-size: 24px; }
  .office-header p, .create-card summary span,
  .organization > div:first-child, .organization small, .search span {
    display: none;
  }
  .create-card summary {
    color: var(--accent);
    padding: 12px 14px;
  }
  .organization {
    padding: 0;
    border: none;
    background: transparent;
  }
  .view-tabs, .department-list {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 3px;
  }
  .view-tabs { margin: 12px 0 6px; }
  .view-tabs button, .department-list button {
    padding: 6px 0;
    font-size: clamp(12px, 3.3vw, 14px);
    letter-spacing: -.04em;
  }
  .department-list button:not(.selected) { border-color: transparent; }
  .search {
    margin: 8px 0 12px;
    max-width: none;
  }
  .search input, textarea, input:not([type="checkbox"]) {
    font-size: 16px;
  }
  .workspace {
    grid-template-columns: minmax(0, 1fr);
  }
  .task-detail {
    padding: 12px;
  }
  .task-list {
    padding: 0;
    background: transparent;
    border: none;
  }
  .task-list h2 {
    font-size: 15px;
    margin: 4px 2px 10px;
  }
  .task-row { padding: 14px; gap: 8px; }
  .task-row strong { font-size: 16px; }
  .task-row .task-brief {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .detail-nav {
    position: fixed;
    inset-inline: 0;
    top: 68px;
    z-index: 10;
    background: var(--surface);
    padding: 4px 12px;
    border-bottom: 1px solid var(--card-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: var(--text-secondary);
    margin-bottom: 10px;
  }
  .detail-nav button, .step-bar button { padding: 9px; }
  .workflow > button { padding: 10px 2px; text-align: center; }
  .workflow { gap: 4px; }
  .step-bar {
    position: fixed;
    bottom: 0;
    inset-inline: 0;
    z-index: 20;
    display: flex;
    gap: 6px;
    padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
    background: var(--surface);
    border-top: 1px solid var(--card-border);
  }
  .step-bar button { flex: 1; }
  .step-bar button:last-child { flex: 1.5; }
  .task-detail :deep(input), .task-detail :deep(textarea), .task-detail :deep(button) {
    scroll-margin-top: 132px;
    scroll-margin-bottom: 90px;
  }
  .task-detail :deep(.role-feedback), .task-detail :deep(fieldset), .action-panel {
    scroll-margin-top: 134px;
  }
  .action-panel {
    padding: 14px;
  }
  .check {
    min-height: 44px;
    font-size: 14px;
    align-items: center;
  }
  .check input { width: 20px; height: 20px; flex-shrink: 0; margin: 0; }
  .action-panel > button {
    width: 100%;
  }
  summary span {
    display: block;
    margin: 6px 0 0;
  }
}
</style>
