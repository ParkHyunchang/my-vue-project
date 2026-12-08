<template>
  <section class="plan-proposals">
    <h3>AI 제안 · 모의 비교</h3>
    <p>제안을 생성하면 기존 연결 AI 제공자에게 보유 종목과 비중을 전달합니다. 계좌번호와 절대 금액은 전송하지 않습니다.</p>
    <p>승인은 독립된 모의 관찰 시작입니다. 실제 주문을 전송하거나 기존 자동매매를 시작·중지하지 않습니다.</p>
    <button
      type="button"
      :disabled="busy || blocked"
      @click="$emit('generate')"
    >
      {{ busy ? '처리 중…' : 'AI 운용안 생성' }}
    </button>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p v-if="!proposals.length && !error">
      아직 조회된 제안이 없습니다. 제안을 생성한 뒤 근거와 비용을 검토하세요.
    </p>
    <article
      v-for="proposal in proposals"
      :key="proposal.id"
      class="proposal-card"
    >
      <header><h4>{{ statusName(proposal.status) }}</h4><span>{{ proposal.provider || '제공자 미확인' }}</span></header>
      <p>생성 {{ time(proposal.createdAt) }} · 유효 기한 {{ time(proposal.expiresAt) }}</p>
      <p>데이터 조회 {{ time(proposal.sourceQueriedAt) }} · 예상 비용 {{ money(proposal.estimatedCost) }} · 모의 잔여 현금 {{ money(proposal.cashAfter) }}</p>
      <p v-if="proposal.reason">
        {{ proposal.reason }}
      </p>
      <p
        v-for="(limitation, index) in proposal.limitations || []"
        :key="index"
        class="limitations"
      >
        검토 한계: {{ limitation }}
      </p>
      <div
        v-for="item in proposal.items || []"
        :key="item.symbol"
        class="proposal-item"
      >
        <strong>{{ item.name || item.symbol }} <small>{{ item.symbol }}</small> · {{ actionName(item.action) }}</strong>
        <p>{{ item.quantity ?? '미확인' }}주 · 기준가 {{ money(item.price) }} · 예상 비용 {{ money(item.estimatedCost) }}</p>
        <p>비중 {{ percent(item.currentWeightPercent) }} → 제안 {{ percent(item.targetWeightPercent) }}</p>
        <p>{{ item.reason || '제안 근거를 확인해 주세요.' }}</p>
      </div>
      <details v-if="proposal.report">
        <summary>AI 분석 근거 전체 보기</summary><MarkdownView :text="proposal.report" />
      </details>
      <section
        v-if="proposal.simulation"
        class="simulation"
      >
        <h5>모의 관찰 결과</h5>
        <p>상태 {{ simulationStatus(proposal.simulation.status) }} · 평가 {{ money(proposal.simulation.equity) }} · 모의 수익률 {{ percent(proposal.simulation.returnPercent) }}</p>
        <p>시작 보유 유지 비교 {{ money(proposal.simulation.benchmarkEquity) }} · 차이 {{ money(proposal.simulation.excessPnl) }}</p>
        <p
          v-for="(issue, index) in proposal.simulation.issues || []"
          :key="index"
        >
          {{ issue }}
        </p>
      </section>
      <template v-if="proposal.status === 'PROPOSED'">
        <p v-if="expired(proposal)">
          유효 기한이 지났거나 확인되지 않습니다. 새 제안을 생성해 주세요.
        </p>
        <label class="confirmation"><input
          v-model="confirmed[proposal.id]"
          type="checkbox"
          :disabled="busy || blocked || expired(proposal)"
        ><span>근거와 비용을 검토했으며, 실주문이 아닌 모의 관찰을 시작합니다.</span></label>
        <div class="actions">
          <button
            type="button"
            :disabled="busy || blocked || expired(proposal) || !confirmed[proposal.id]"
            @click="approve(proposal)"
          >
            모의 관찰 승인
          </button>
          <button
            type="button"
            class="secondary"
            :disabled="busy || blocked"
            @click="$emit('reject', proposal.id)"
          >
            제안 거절
          </button>
        </div>
      </template>
      <button
        type="button"
        disabled
      >
        실전 자동 전환 불가
      </button>
      <p>{{ (proposal.automationReasons || []).join(' · ') || '별도 검증 결과와 운영 범위 승인이 필요합니다.' }}</p>
    </article>
  </section>
</template>
<script setup>
/* global defineProps, defineEmits */
import { ref } from 'vue';
import MarkdownView from '@/components/common/MarkdownView.vue';
import { tradingTimestamp } from '@/utils/tradingTime';
const props = defineProps({ proposals: { type: Array, default: () => [] }, market: { type: String, required: true }, busy: Boolean, blocked: Boolean, error: { type: String, default: '' }, now: { type: Number, required: true } });
const emit = defineEmits(['generate', 'approve', 'reject']);
const confirmed = ref({});
const known = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const money = value => known(value) ? `${Number(value).toLocaleString('ko-KR', { maximumFractionDigits: props.market === 'US' ? 2 : 0 })} ${props.market === 'US' ? 'USD' : 'KRW'}` : '확인 필요';
const percent = value => known(value) ? `${Number(value).toFixed(2)}%` : '확인 필요';
const time = value => Number.isFinite(tradingTimestamp(value)) ? new Date(tradingTimestamp(value)).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false }) + ' KST' : '시각 미확인';
const expired = proposal => !Number.isFinite(tradingTimestamp(proposal.expiresAt)) || tradingTimestamp(proposal.expiresAt) <= props.now;
const statusName = status => ({ PROPOSED: '검토 대기', OBSERVING: '모의 관찰 중', REJECTED: '거절한 제안' }[status] || '상태 확인 필요');
const simulationStatus = status => ({ ESTIMATED_PAPER: '비용 포함 모의 추정', UNAVAILABLE: '확인 불가' }[status] || '확인 필요');
const actionName = action => ({ BUY: '매수 검토', SELL: '축소 검토', HOLD: '유지 검토' }[action] || '검토 필요');
function approve(proposal) { if (!props.busy && !props.blocked && !expired(proposal) && confirmed.value[proposal.id]) emit('approve', proposal.id); }
</script>
<style scoped>
p { color: var(--text-secondary); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
h3, h4, h5 { color: var(--text-primary); } h4, h5 { margin: 0; }
.proposal-card { margin-top: 18px; padding: 18px; border: 1px solid var(--card-border); border-radius: var(--radius-card); background: var(--card-bg); }
header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; } header span, small { color: var(--text-muted); font-size: 12px; }
.proposal-item { border-top: 1px solid var(--card-border); padding: 14px 0; } .proposal-item p { margin: 6px 0; }
.simulation, .limitations { padding: 12px; background: var(--surface-2); border-radius: var(--radius-control); }
button { min-height: 44px; padding: 10px 16px; border: 1px solid var(--card-border); border-radius: var(--radius-control); background: var(--accent); color: var(--text-on-accent); cursor: pointer; }
button.secondary, button:disabled { background: var(--surface-2); color: var(--text-secondary); } button:disabled { opacity: .6; cursor: not-allowed; }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; } summary { min-height: 44px; padding: 12px 0; cursor: pointer; }
.confirmation { display: flex; gap: 10px; align-items: flex-start; padding: 16px 0; font-size: 13px; line-height: 1.7; } input { margin-top: 5px; } [role=alert] { color: var(--danger-color); }
@media(max-width: 600px) { .actions { flex-direction: column; } button { width: 100%; } .proposal-card { padding: 14px; } }
</style>
