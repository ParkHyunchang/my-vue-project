<template>
  <details
    class="investment-plan"
    @toggle="onToggle"
  >
    <summary>1년 운용 계획 <span>{{ market === 'KR' ? '국내 · KRW' : '미국 · USD' }} · 진단·기록·모의 관찰</span></summary>
    <div class="plan-body">
      <p>현재 보유에서 시작하는 12개월 평가 계획입니다. 이 영역의 기록·승인으로 기존 자동매매나 위험 정책을 변경하지 않습니다.</p>
      <div class="plan-toolbar">
        <button
          type="button"
          :disabled="loading || busy"
          @click="load"
        >
          {{ loading ? '조회 중…' : '계획·계좌 다시 조회' }}
        </button><span>금액 단위 {{ currency }} · 국내·미국 합산 없음</span>
      </div>
      <p
        v-if="loading"
        role="status"
      >
        계좌와 운용 기록을 확인하고 있습니다.
      </p>
      <p
        v-if="readError"
        role="alert"
      >
        {{ readError }} 이전 표시값은 참고용이며, 다시 조회하기 전에는 새 기록·승인을 진행할 수 없습니다.
      </p>
      <p
        v-if="actionError"
        role="alert"
      >
        {{ actionError }}
      </p>
      <p
        v-if="notice"
        role="status"
      >
        {{ notice }}
      </p>
      <nav
        class="plan-tabs"
        aria-label="1년 운용 계획 화면"
      >
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          :aria-pressed="active === tab.id"
          @click="active = tab.id"
        >
          {{ tab.label }}
        </button>
      </nav>

      <section
        v-show="active === 'diagnosis'"
        class="diagnosis"
      >
        <h3>계좌 진단 · 시작 기준</h3>
        <template v-if="diagnosis">
          <p>조회 {{ time(diagnosis.queriedAt) }} · 실제 데이터 기준 {{ time(diagnosis.dataAsOf) }}</p>
          <p class="quality">
            {{ qualityLabel(diagnosis.quality) }} · {{ qualityLabel(diagnosis.status) }}
          </p>
          <dl class="metrics">
            <div><dt>조회 평가자산</dt><dd>{{ money(diagnosis.observedEquity) }}</dd></div>
            <div><dt>현금</dt><dd>{{ money(diagnosis.cash) }}</dd></div>
            <div><dt>주문 가능 현금</dt><dd>{{ money(diagnosis.orderableCash) }}</dd></div>
            <div><dt>미체결 조회 상태</dt><dd>{{ diagnosis.pendingOrdersStatus === 'VERIFIED' ? '조회 확인' : '확인 필요' }}</dd></div>
          </dl>
          <p>현재 자동주문 설정: {{ qualityLabel(diagnosis.engineState) }} · 중지 표시는 보유 청산·동기화 중단이나 미체결 없음의 확인이 아닙니다.</p>
          <p
            v-for="(issue, index) in diagnosis.issues || []"
            :key="index"
            class="quality"
          >
            {{ issueLabel(issue) }}
          </p>
          <details class="holdings">
            <summary>조회된 보유 {{ diagnosis.status === 'OK' && diagnosis.quality !== 'UNAVAILABLE' && Array.isArray(diagnosis.holdings) ? diagnosis.holdings.length + '종목' : '미확인' }}</summary>
            <article
              v-for="holding in diagnosis.holdings || []"
              :key="holding.symbol"
            >
              <strong>{{ holding.name || holding.symbol }}</strong><span>{{ holding.quantity ?? '미확인' }}주 · 현재가 {{ amountIn(holding.currentPrice, holding.currency || currency) }}</span><small>{{ holding.symbol }} · 기존 취득 평균 {{ amountIn(holding.averagePrice, holding.currency || currency) }}</small>
            </article>
          </details>
        </template>
        <p v-else>
          계좌 진단을 조회하면 현재 보유와 시작 기준을 확인할 수 있습니다.
        </p>
        <template v-if="view?.exists && view.plan">
          <h4>기록된 시작 원장</h4><p>{{ time(view.plan.startDate) }} → {{ time(view.plan.endDate) }}</p>
          <p>시작 평가자산 {{ money(view.plan.baselineEquity) }} · 만기 자동 매도나 자동 기동 예약이 아닙니다.</p>
          <label class="confirmation"><input
            v-model="flowsConfirmed"
            type="checkbox"
            :disabled="busy || loading"
          ><span>시작 이후 외부입금·비용 기록을 대조했습니다. 배당과 내부 환전·이체를 외부입금으로 중복 등록하지 않았습니다.</span></label>
          <button
            type="button"
            :disabled="!canWrite || !flowsConfirmed"
            @click="observe"
          >
            현재 평가 기록 남기기
          </button>
        </template>
        <template v-else-if="view && !view.exists">
          <label class="confirmation"><input
            v-model="startConfirmed"
            type="checkbox"
            :disabled="busy || loading"
          ><span>조회된 자산을 시작 기준으로 기록합니다. 실제 매매 시작·기존 보유 매도·위험 한도 변경은 하지 않습니다.</span></label>
          <button
            type="button"
            :disabled="!canWrite || !startConfirmed || !known(diagnosis?.observedEquity) || Number(diagnosis.observedEquity) <= 0"
            @click="start"
          >
            1년 관찰 계획 시작 기록
          </button>
        </template>
      </section>

      <section
        v-show="active === 'ledger'"
        class="ledger"
      >
        <h3>추가 입금 · 비용 원장</h3>
        <p>증권사 거래 내역과 대조한 금액·시각·전후 평가 증거를 기록하세요. 기록만으로 입금·주문·과거 손실 차단 해제가 발생하지 않습니다.</p>
        <p>배당, 국내·미국 내부 이동과 환전은 외부입금으로 등록하지 마세요. 비용은 계좌에서 차감된 비용과 계좌 밖에서 지출한 AI 운영비를 구분해 기록하세요. 이미 평가에 반영된 비용을 손익에서 다시 차감하지 않습니다.</p>
        <p v-if="!view?.exists">
          시작 기준을 기록한 뒤 원장을 추가할 수 있습니다.
        </p>
        <form @submit.prevent="saveEntry">
          <fieldset :disabled="!canWrite || !view?.exists">
            <p>{{ draft.type === 'DEPOSIT' ? '입금 직전 평가 + 입금액 = 직후 평가를 확인하세요.' : draft.type === 'COST' ? '계좌 직전 평가 − 차감 비용 = 직후 평가를 확인하세요.' : '외부 운영비는 계좌 평가를 바꾸지 않으므로 직전·직후 평가가 같아야 합니다. 해당 시장 통화로 확인된 비용만 기록하세요.' }}</p>
            <div class="form-grid">
              <label>종류<select v-model="draft.type"><option value="DEPOSIT">외부 추가 입금</option><option value="COST">계좌에서 차감된 비용</option><option value="EXTERNAL_COST">계좌 외부 운영비 (AI 등)</option></select></label>
              <label>금액 ({{ currency }})<input
                v-model="draft.amount"
                type="text"
                inputmode="decimal"
                min="0.00000001"
                step="any"
                required
              ></label>
              <label>발생 시각 (KST)<input
                v-model="draft.occurredAt"
                type="datetime-local"
                step="1"
                required
              ></label>
              <label>거래 참조번호<input
                v-model="draft.reference"
                maxlength="100"
                required
                placeholder="증빙의 고유 참조번호"
              ></label>
              <label>발생 직전 평가자산 ({{ currency }})<input
                v-model="draft.beforeEquity"
                type="text"
                inputmode="decimal"
                min="0"
                step="any"
                required
              ></label>
              <label>발생 직후 평가자산 ({{ currency }})<input
                v-model="draft.afterEquity"
                type="text"
                inputmode="decimal"
                min="0"
                step="any"
                required
              ></label>
            </div>
            <label>평가·거래 증빙 설명<textarea
              v-model="draft.evidenceNote"
              maxlength="1000"
              rows="3"
              required
              placeholder="실제 거래 시각 및 전후 평가를 확인한 근거"
            /></label>
            <button
              type="submit"
              :disabled="!entryValid"
            >
              {{ busy ? '저장 중…' : '원장 기록 저장' }}
            </button>
          </fieldset>
        </form>
        <h4>등록된 원장</h4>
        <p v-if="view && !view.entries?.length">
          등록된 입금·비용 기록이 없습니다.
        </p>
        <article
          v-for="entry in view?.entries || []"
          :key="entry.id"
          class="record"
        >
          <strong>{{ entry.type === 'DEPOSIT' ? '외부입금' : entry.type === 'EXTERNAL_COST' ? '외부 운영비' : '계좌 차감 비용' }} {{ money(entry.amount) }}</strong><span>{{ time(entry.occurredAt) }} · {{ entry.reference }}</span><small>{{ entry.evidenceNote }}</small>
        </article>
      </section>

      <section
        v-show="active === 'performance'"
        class="performance"
      >
        <h3>성과 · 보유 유지 비교</h3>
        <p v-if="!view?.exists">
          시작 기준과 관측 기록을 쌓으면 성과를 비교할 수 있습니다.
        </p>
        <template v-else>
          <p class="quality">
            {{ qualityLabel(view.metrics?.status) }} · 마지막 관측 {{ time(view.latest?.capturedAt) }}
          </p>
          <dl class="metrics">
            <div
              v-for="metric in metricRows"
              :key="metric.label"
            >
              <dt>{{ metric.label }}</dt><dd>{{ metric.value }}</dd>
            </div>
          </dl>
          <p>성과는 해당 통화 기준입니다. 기존 취득 원가 손익과 시작 평가자산 이후 성과는 다릅니다. 수익률·낙폭은 계좌 가치 기준으로 외부 운영비를 제외하며, 손익 금액에만 외부 운영비를 추가 반영합니다. 조회 시각으로 계산한 추정치는 확정 성과가 아닙니다.</p>
          <p
            v-for="(issue, index) in view.metrics?.issues || []"
            :key="index"
            class="quality"
          >
            {{ issueLabel(issue) }}
          </p>
          <h4>월간 성적표</h4><p v-if="!view.monthly?.length">
            월간 비교에 필요한 관측 기록이 없습니다.
          </p>
          <article
            v-for="month in view.monthly || []"
            :key="month.month"
            class="record"
          >
            <strong>{{ month.month }} · {{ qualityLabel(month.status) }}</strong><span>손익 {{ money(month.investmentPnl) }} · 수익률 {{ percent(month.returnPercent) }}</span><span>입금 {{ money(month.deposits) }} · 비용 {{ money(month.costs) }}</span><small>{{ time(month.firstObservedAt) }} ~ {{ time(month.lastObservedAt) }}</small>
          </article>
        </template>
        <button
          type="button"
          disabled
        >
          실전 자동 전환 불가
        </button><p
          v-for="(blocker, index) in view?.readiness?.blockers || []"
          :key="index"
        >
          {{ issueLabel(blocker) }}
        </p><p>관찰 기간 경과나 사용자 승인만으로 기존 검증 기준을 통과하지 않습니다.</p>
      </section>
      <p v-if="active === 'proposals' && (!view?.exists || !view?.latest?.flowsConfirmed)">
        시작 기준과 입금·비용 대조를 포함한 현재 평가 기록을 먼저 저장하세요.
      </p>
      <InvestmentPlanProposals
        v-show="active === 'proposals'"
        :proposals="proposals"
        :market="market"
        :busy="busy || loading"
        :blocked="!canWrite || !!proposalError || !view?.exists || !view?.latest?.flowsConfirmed"
        :error="proposalError"
        :now="now"
        @generate="generate"
        @approve="approve"
        @reject="reject"
      />
    </div>
  </details>
</template>
<script setup>
/* global defineProps */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import InvestmentPlanProposals from '@/components/stock/InvestmentPlanProposals.vue';
import { fetchInvestmentDiagnosis, fetchInvestmentPlan, startInvestmentPlan, recordInvestmentObservation, addInvestmentEntry, fetchInvestmentProposals, generateInvestmentProposal, approveInvestmentProposal, rejectInvestmentProposal } from '@/api/investmentPlanApi';
import { apiErrorMessage } from '@/utils/apiError';
import { tradingTimestamp } from '@/utils/tradingTime';
const props = defineProps({ market: { type: String, required: true }, ownerKey: { type: String, default: '' } });
const tabs = [{ id: 'diagnosis', label: '진단·시작 기준' }, { id: 'ledger', label: '입금·비용' }, { id: 'performance', label: '성과·비교' }, { id: 'proposals', label: 'AI 제안' }];
const active = ref('diagnosis'), opened = ref(false), loaded = ref(false), loading = ref(false), busy = ref(false);
const diagnosis = ref(null), view = ref(null), proposals = ref([]), readError = ref(''), proposalError = ref(''), actionError = ref(''), notice = ref('');
const startConfirmed = ref(false), flowsConfirmed = ref(false), now = ref(Date.now());
const blank = () => ({ type: 'DEPOSIT', amount: '', occurredAt: '', reference: '', beforeEquity: '', afterEquity: '', evidenceNote: '' });
const draft = ref(blank());
let revision = 0, disposed = false, clock;
const currency = computed(() => props.market === 'US' ? 'USD' : 'KRW');
const known = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const amountIn = (value, unit) => known(value) ? `${Number(value).toLocaleString('ko-KR', { maximumFractionDigits: unit === 'USD' ? 2 : 0 })} ${unit}` : '확인 필요';
const money = value => amountIn(value, currency.value);
const percent = value => known(value) ? `${Number(value).toFixed(2)}%` : '확인 필요';
const time = value => Number.isFinite(tradingTimestamp(value)) ? new Date(tradingTimestamp(value)).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false }) + ' KST' : '시각 미확인';
const qualityLabel = value => ({ ESTIMATED_QUERY_TIME: '조회 시점 기준 추정 · 실제 평가 기준 시각 미확인', VERIFIED: '검증된 기록 기준', COMPLETE: '관측 기록 확인', INCOMPLETE: '기록 불완전', STALE: '오래된 데이터', RUNNING: '실행 중', STOPPED: '중지', OK: '조회 성공', OBSERVED_BROKER_TIME: '증권사 기준 시각 확인', UNVERIFIED: '미검증 · 확인 필요', OBSERVED_INTERVAL_NOT_FULL_CALENDAR_MONTH: '이달의 관측 기간 기준 · 월 전체 성과 아님', INSUFFICIENT_OBSERVATIONS: '관측 기록 부족', UNAVAILABLE: '확인 불가', MISSING: '기록 미확인' }[value] || value || '확인 필요');
const issueLabels = { HISTORICAL_OBSERVATION_NOT_CURRENT_VALUE: '이 값은 마지막 관측 당시 성과이며 현재 계좌 평가가 아닙니다.', ACCOUNT_NAV_RETURN_AND_DRAWDOWN_EXCLUDE_EXTERNAL_COSTS_PNL_INCLUDES_THEM: '계좌 수익률·낙폭은 외부 운영비 제외, 손익 금액은 외부 운영비 포함입니다.', RETURN_EVIDENCE_DOES_NOT_AUTHORIZE_AUTOMATION: '성과 기록은 실전 자동화 승인이 아닙니다.',
  BROKER_QUERY_UNAVAILABLE: '증권사 조회를 확인하지 못했습니다.', QUERY_STALE_OR_UNKNOWN: '조회 시각이 오래되었거나 확인되지 않습니다.', BROKER_TIME_UNKNOWN_QUERY_TIME_ESTIMATE: '증권사 평가 기준 시각이 없어 조회 시각으로 추정합니다.', BROKER_DATA_STALE: '증권사 데이터가 오래되었습니다.', VALUATION_INCOMPLETE: '평가에 필요한 보유·가격·현금 정보가 불완전합니다.', CURRENCY_MISMATCH: '통화가 일치하지 않아 평가할 수 없습니다.', LATEST_OBSERVATION_STALE: '최근 평가 기록이 오래되었습니다. 현재 평가를 다시 기록해 주세요.', CAPITAL_FLOW_COMPLETENESS_UNCONFIRMED: '입금·비용 원장 대조가 확인되지 않았습니다.', OBSERVATION_REQUIRED_AFTER_LEDGER_ENTRY: '원장 등록 이후 현재 평가를 새로 기록해 주세요.', USER_CONFIRMED_FLOW_EVIDENCE_NOT_BROKER_VERIFIED: '입금·비용은 사용자 확인 증빙이며 증권사 자동 검증 내역이 아닙니다.', OBSERVED_DRAWDOWN_ONLY_INTRADAY_AND_GAP_LOSSES_MAY_BE_MISSED: '낙폭은 관측 시점 기준이며 장중 변동과 관측 사이 손실은 빠질 수 있습니다.', BENCHMARK_PRICE_ONLY_EXCLUDES_DIVIDENDS_TAX_AND_FEES: '보유 유지 비교는 가격 기준이며 배당·세금·수수료가 포함되지 않습니다.', BASELINE_HOLDING_QUOTES_MISSING: '시작 보유 종목의 현재 가격이 없어 비교 성과를 확인할 수 없습니다.', NONPOSITIVE_PRE_FLOW_NAV: '자금 이동 전 기준 가치가 양수가 아니어서 수익률을 확인할 수 없습니다.', OBSERVATION_ONLY_NO_EXECUTION_APPROVAL: '이 계획은 관찰용이며 실전 실행 승인이 아닙니다.', EXISTING_ENGINE_STATE_AND_ORDER_CONFLICT_UNVERIFIED: '기존 엔진 상태와 중복 주문 충돌 여부가 검증되지 않았습니다.',
};
Object.assign(issueLabels, {
  EXISTING_ENGINE_AND_PENDING_ORDER_CONFLICT_REQUIRES_REVIEW: '기존 자동매매와 미체결 주문을 함께 검토해야 합니다.',
  NEW_LEDGER_DOES_NOT_UPDATE_EXISTING_10_PERCENT_RISK_LEDGER: '여기에 기록한 입금·비용은 기존 미국 자동매매의 10% 손실 관리 기준에 반영되지 않습니다. 기존 위험 관리 기록도 별도로 확인하세요.',
  CASH_IS_DEPOSIT_NOT_ORDERABLE_CASH: '표시된 현금은 예수금이며, 실제 주문 가능 금액으로 확인된 값이 아닙니다.',
});
const issueLabel = code => issueLabels[code] || (/^[A-Z][A-Z_]+$/.test(code || '') ? '추가 확인이 필요한 항목입니다. 최신 진단과 관측 내역을 확인하세요.' : code);
const freshAt = value => { const stamp = tradingTimestamp(diagnosis.value?.queriedAt); return Number.isFinite(stamp) && stamp <= value && value - stamp <= 90000; };
const diagnosisFresh = computed(() => freshAt(now.value));
const canWrite = computed(() => loaded.value && !loading.value && !busy.value && !readError.value && diagnosisFresh.value && diagnosis.value?.status === 'OK' && ['ESTIMATED_QUERY_TIME', 'OBSERVED_BROKER_TIME'].includes(diagnosis.value?.quality) && !!view.value);
const metricRows = computed(() => [{ label: '시작 평가자산', value: money(view.value?.plan?.baselineEquity) }, { label: '마지막 관측 평가자산', value: money(view.value?.latest?.equity) }, { label: '순외부입금', value: money(view.value?.metrics?.netDeposits) }, { label: '총 비용 기록', value: money(view.value?.metrics?.recordedCosts) }, { label: '외부 운영비 반영 손익', value: money(view.value?.metrics?.investmentPnl) }, { label: '입금 조정 계좌 수익률', value: percent(view.value?.metrics?.returnPercent) }, { label: '입금 조정 고점 대비 낙폭', value: percent(view.value?.metrics?.drawdownPercent) }, { label: '시작 보유 유지 비교 평가', value: money(view.value?.metrics?.benchmarkEquity) }, { label: '시작 보유 유지 비교 수익률', value: percent(view.value?.metrics?.benchmarkReturnPercent) }]);
const decimal = value => /^\d{1,16}(?:\.\d{1,8})?$/.test(String(value).trim());
const entryValid = computed(() => decimal(draft.value.amount) && Number(draft.value.amount) > 0 && decimal(draft.value.beforeEquity) && Number(draft.value.beforeEquity) >= 0 && decimal(draft.value.afterEquity) && Number(draft.value.afterEquity) >= 0 && draft.value.reference.trim() && draft.value.evidenceNote.trim() && Number.isFinite(tradingTimestamp(draft.value.occurredAt)) && tradingTimestamp(draft.value.occurredAt) <= Date.now());
const dirty = computed(() => Object.entries(draft.value).some(([key, value]) => key !== 'type' && value !== ''));
function allowLeave() { return !busy.value && (!dirty.value || window.confirm('저장하지 않은 원장 입력을 버리고 이동할까요?')); }
onBeforeRouteLeave(allowLeave);
onBeforeRouteUpdate((to, from) => (to.query.market === from.query.market) || allowLeave());
function beforeUnload(event) { if (busy.value || dirty.value) { event.preventDefault(); event.returnValue = ''; } }
window.addEventListener('beforeunload', beforeUnload);
async function load() {
  if (loading.value || busy.value) return;
  const token = ++revision, market = props.market;
  loading.value = true; readError.value = ''; proposalError.value = ''; startConfirmed.value = false; flowsConfirmed.value = false;
  const results = await Promise.allSettled([fetchInvestmentDiagnosis(market), fetchInvestmentPlan(market), fetchInvestmentProposals(market)]);
  if (disposed || token !== revision) return;
  now.value = Date.now();
  const errors = [];
  if (results[0].status === 'fulfilled' && results[0].value.data?.market === market && results[0].value.data?.currency === currency.value) diagnosis.value = results[0].value.data;
  else errors.push('현재 계좌 진단을 확인하지 못했습니다.');
  if (results[1].status === 'fulfilled' && typeof results[1].value.data?.exists === 'boolean' && (!results[1].value.data.exists || (results[1].value.data.plan?.market === market && results[1].value.data.plan?.currency === currency.value))) view.value = results[1].value.data;
  else errors.push('운용 계획을 확인하지 못했습니다.');
  if (results[2].status === 'fulfilled' && Array.isArray(results[2].value.data)) proposals.value = results[2].value.data;
  else proposalError.value = results[2].status === 'rejected' ? apiErrorMessage(results[2].reason, 'AI 제안을 조회하지 못했습니다.') : 'AI 제안 응답을 확인하지 못했습니다.';
  readError.value = errors.join(' '); loaded.value = true; loading.value = false;
}
function onToggle(event) { opened.value = event.target.open; if (opened.value && !loaded.value && !loading.value) load(); if (opened.value && !clock) clock = setInterval(() => { now.value = Date.now(); }, 30000); }
async function perform(request, message, onSuccess) {
  if (!canWrite.value || !freshAt(Date.now())) return;
  const token = revision;
  busy.value = true; actionError.value = ''; notice.value = '';
  try { await request(); if (disposed || token !== revision) return; onSuccess?.(); notice.value = message; }
  catch (failure) { if (!disposed && token === revision) actionError.value = apiErrorMessage(failure, '처리를 완료하지 못했습니다. 조회 결과와 입력을 확인해 주세요.'); }
  finally { if (!disposed && token === revision) busy.value = false; }
  if (!disposed && token === revision) await load();
}
function start() { if (!startConfirmed.value || !known(diagnosis.value?.observedEquity) || Number(diagnosis.value.observedEquity) <= 0) return; return perform(() => startInvestmentPlan(props.market), '1년 관찰 시작 기준을 기록했습니다. 실제 매매는 변경하지 않았습니다.'); }
function observe() { if (!flowsConfirmed.value || !view.value?.exists) return; return perform(() => recordInvestmentObservation(props.market, true), '현재 평가 관측을 기록했습니다.', () => { flowsConfirmed.value = false; }); }
function saveEntry() { if (!entryValid.value || !view.value?.exists) return; const payload = { ...draft.value, reference: draft.value.reference.trim(), evidenceNote: draft.value.evidenceNote.trim(), amount: String(draft.value.amount).trim(), beforeEquity: String(draft.value.beforeEquity).trim(), afterEquity: String(draft.value.afterEquity).trim(), occurredAt: new Date(tradingTimestamp(draft.value.occurredAt)).toISOString() }; return perform(() => addInvestmentEntry(props.market, payload), '입금·비용 원장을 기록했습니다.', () => { draft.value = blank(); }); }
function generate() { if (proposalError.value || !view.value?.exists || !view.value?.latest?.flowsConfirmed) return; return perform(() => generateInvestmentProposal(props.market), 'AI 제안을 생성했습니다. 근거를 검토한 뒤 모의 관찰 여부를 선택하세요.'); }
function approve(id) { if (proposalError.value || !view.value?.exists || !view.value?.latest?.flowsConfirmed) return; const proposal = proposals.value.find(item => item.id === id); if (!proposal || proposal.status !== 'PROPOSED' || !Number.isFinite(tradingTimestamp(proposal.expiresAt)) || tradingTimestamp(proposal.expiresAt) <= Date.now()) return; return perform(() => approveInvestmentProposal(props.market, id), '모의 관찰을 시작했습니다. 실제 주문은 전송하지 않았습니다.'); }
function reject(id) { if (proposalError.value) return; return perform(() => rejectInvestmentProposal(props.market, id), '제안을 거절했습니다.'); }
watch(() => [props.market, props.ownerKey], () => { revision++; loading.value = false; busy.value = false; loaded.value = false; diagnosis.value = null; view.value = null; proposals.value = []; draft.value = blank(); readError.value = ''; proposalError.value = ''; actionError.value = ''; notice.value = ''; startConfirmed.value = false; flowsConfirmed.value = false; if (opened.value) load(); });
onBeforeUnmount(() => { disposed = true; revision++; clearInterval(clock); window.removeEventListener('beforeunload', beforeUnload); });
</script>
<style scoped>
.investment-plan { margin: 0 0 24px; border: 1px solid var(--card-border); border-radius: var(--radius-card); background: var(--surface); color: var(--text-primary); }
summary { min-height: 44px; padding: 16px 18px; cursor: pointer; font-weight: 700; } summary span { display: inline-block; margin-left: 12px; color: var(--text-muted); font-size: 12px; font-weight: 400; }
.plan-body { padding: 0 18px 20px; } p { font-size: 13px; line-height: 1.7; color: var(--text-secondary); overflow-wrap: anywhere; } h3 { font-size: 17px; margin: 20px 0 12px; } h4 { font-size: 15px; }
.plan-toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; } .plan-toolbar span { font-size: 12px; color: var(--text-muted); }
button { min-height: 44px; border: 1px solid var(--card-border); border-radius: var(--radius-control); padding: 10px 16px; background: var(--accent); color: var(--text-on-accent); cursor: pointer; }
button:disabled { opacity: .55; cursor: not-allowed; background: var(--surface-2); color: var(--text-secondary); }
.plan-tabs { display: flex; gap: 8px; overflow-x: auto; padding: 12px 0; margin: 12px 0; } .plan-tabs button { flex-shrink: 0; background: var(--surface-2); color: var(--text-secondary); white-space: nowrap; } .plan-tabs button[aria-pressed=true] { background: var(--accent); color: var(--text-on-accent); }
.metrics { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 10px; } .metrics > div { padding: 14px; background: var(--surface-2); border-radius: var(--radius-control); } dt { font-size: 12px; color: var(--text-muted); } dd { margin: 8px 0 0; font-size: 16px; font-weight: 700; overflow-wrap: anywhere; }
.quality { padding: 10px 12px; border-left: 3px solid var(--accent); background: var(--surface-2); }
.confirmation { display: flex; gap: 10px; align-items: flex-start; padding: 16px 0; font-size: 13px; line-height: 1.7; } .confirmation input { margin-top: 5px; }
fieldset { border: 0; padding: 0; min-width: 0; } .form-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 14px; } label:not(.confirmation) { display: grid; gap: 7px; font-size: 13px; margin-bottom: 14px; }
input:not([type=checkbox]), select, textarea { min-width: 0; width: 100%; min-height: 44px; padding: 10px; background: var(--input-bg); color: var(--input-text); border: 1px solid var(--input-border); border-radius: var(--radius-control); } textarea { resize: vertical; }
.record, .holdings article { display: grid; gap: 7px; padding: 14px 0; border-bottom: 1px solid var(--card-border); font-size: 13px; overflow-wrap: anywhere; } small { color: var(--text-muted); } [role=alert] { color: var(--danger-color); }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
@media(max-width:640px) { .metrics { grid-template-columns: repeat(2,minmax(0,1fr)); } .form-grid { grid-template-columns: 1fr; } .plan-body { padding: 0 12px 16px; } summary { padding: 14px 12px; } summary span { display: block; margin: 6px 0 0; } .plan-toolbar button { width: 100%; } }
</style>
