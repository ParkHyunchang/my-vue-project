/** @jest-environment jsdom */
const fs = require('fs');
const path = require('path');
const { parse, compileScript } = require('@vue/compiler-sfc');
const { transformSync } = require('@babel/core');
const { createApp, nextTick, h, reactive } = require('vue');
const http = require('@/axios').default;
jest.mock('@/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('vue-router', () => ({ onBeforeRouteLeave: jest.fn(), onBeforeRouteUpdate: jest.fn() }));
const components = new Map();
function component(name) {
  if (components.has(name)) return components.get(name);
  const filename = path.resolve(__dirname, '../../src/components/stock', name);
  const { descriptor } = parse(fs.readFileSync(filename, 'utf8'), { filename });
  const { code } = transformSync(compileScript(descriptor, { id: name, inlineTemplate: true }).content, {
    configFile: false, babelrc: false, plugins: ['@babel/plugin-transform-modules-commonjs'],
  });
  const result = { exports: {} };
  new Function('require', 'module', 'exports', code)(request => {
    if (request.endsWith('MarkdownView.vue')) return { __esModule: true, default: { props: ['text'], render() { return h('div', this.text); } } };
    return request.endsWith('.vue') ? { __esModule: true, default: component(path.basename(request)) } : require(request);
  }, result, result.exports);
  components.set(name, result.exports.default);
  return result.exports.default;
}
let app, host, props, diagnosis, view, proposals;
const BASE = '/api/investment-plans/KR';
async function flush() { for (let i = 0; i < 20; i++) { await Promise.resolve(); await nextTick(); } }
async function mount() {
  props = reactive({ market: 'KR', ownerKey: 'test-owner' });
  host = document.createElement('div'); document.body.append(host);
  app = createApp({ render: () => h(component('InvestmentPlanPanel.vue'), props) }); app.mount(host); await flush();
}
async function expand() { const el = host.querySelector('.investment-plan'); el.open = true; el.dispatchEvent(new Event('toggle')); await flush(); }
const button = text => [...host.querySelectorAll('button')].find(el => el.textContent.trim() === text);
async function click(text) { const el = button(text); expect(el).toBeDefined(); expect(el.disabled).toBe(false); el.click(); await flush(); }
async function check(selector) { const el = host.querySelector(selector); el.checked = true; el.dispatchEvent(new Event('change')); await flush(); }
async function input(el, value) { el.value = value; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); await flush(); }
function deferred() { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; }
beforeEach(() => {
  jest.useFakeTimers(); jest.setSystemTime(new Date('2026-12-08T03:00:00Z')); jest.clearAllMocks();
  diagnosis = { market: 'KR', currency: 'KRW', status: 'OK', quality: 'ESTIMATED_QUERY_TIME', queriedAt: new Date().toISOString(), dataAsOf: null, observedEquity: 100, cash: 0, orderableCash: null, pendingOrdersStatus: 'UNKNOWN', holdings: [], issues: [] };
  view = { exists: false, plan: null, latest: null, metrics: null, monthly: [], entries: [], readiness: { automationEligible: false, blockers: ['OBSERVATION_ONLY'] } };
  proposals = [];
  http.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/diagnosis') ? diagnosis : url.endsWith('/proposals') ? proposals : view }));
  http.post.mockResolvedValue({ data: {} });
  window.confirm = jest.fn(() => true);
});
afterEach(() => { app?.unmount(); document.body.innerHTML = ''; jest.clearAllTimers(); jest.useRealTimers(); });

test('closed panel makes no request; expanding reads only diagnosis, plan and proposals', async () => {
  await mount(); expect(http.get).not.toHaveBeenCalled(); expect(http.post).not.toHaveBeenCalled();
  await expand(); expect(http.get.mock.calls.map(call => call[0]).sort()).toEqual([BASE, `${BASE}/diagnosis`, `${BASE}/proposals`].sort());
  expect(http.post).not.toHaveBeenCalled();
});

test('unknown monetary values remain distinct from confirmed zero cash', async () => {
  await mount(); await expand();
  const entries = [...host.querySelectorAll('.diagnosis .metrics > div')];
  expect(entries.find(el => el.querySelector('dt').textContent === '현금').querySelector('dd').textContent).toBe('0 KRW');
  expect(entries.find(el => el.querySelector('dt').textContent === '주문 가능 현금').querySelector('dd').textContent).toBe('확인 필요');
  expect(host.textContent).toContain('시각 미확인');
});

test('start requires confirmation and repeated clicks create only one observation plan', async () => {
  await mount(); await expand();
  const start = button('1년 관찰 계획 시작 기록'); expect(start.disabled).toBe(true);
  start.dispatchEvent(new MouseEvent('click')); await flush(); expect(http.post).not.toHaveBeenCalled();
  await check('.diagnosis input[type=checkbox]');
  const pending = deferred(); http.post.mockReturnValueOnce(pending.promise);
  start.click(); start.click(); await flush();
  expect(http.post).toHaveBeenCalledTimes(1);
  expect(http.post).toHaveBeenCalledWith(BASE, { confirmation: 'START_OBSERVATION_PLAN' });
  pending.resolve({ data: {} }); await flush();
  expect(host.textContent).toContain('실제 매매는 변경하지 않았습니다');
});

test('failed refresh retains display but blocks new writes even through dispatched click', async () => {
  await mount(); await expand(); await check('.diagnosis input[type=checkbox]');
  http.get.mockRejectedValue(new Error('offline'));
  await click('계획·계좌 다시 조회');
  expect(host.querySelector('[role=alert]').textContent).toContain('다시 조회하기 전');
  button('1년 관찰 계획 시작 기록').dispatchEvent(new MouseEvent('click')); await flush();
  expect(http.post).not.toHaveBeenCalled();
});

test('late previous market response cannot replace the current market view', async () => {
  const old = deferred(); http.get.mockImplementation(url => url.includes('/KR') ? old.promise : Promise.resolve({ data: url.endsWith('/diagnosis') ? { ...diagnosis, market: 'US', currency: 'USD', cash: 77 } : url.endsWith('/proposals') ? [] : view }));
  await mount(); await expand(); props.market = 'US'; await flush();
  expect(host.querySelector('.diagnosis').textContent).toContain('77 USD');
  old.resolve({ data: diagnosis }); await flush();
  expect(host.querySelector('.diagnosis').textContent).toContain('77 USD');
  expect(host.querySelector('.diagnosis').textContent).not.toContain('0 KRW');
});

test('unconfirmed performance is not rendered as zero return or an automation approval', async () => {
  view = { ...view, exists: true, plan: { market: 'KR', currency: 'KRW', baselineEquity: 100 }, latest: { equity: 150 }, metrics: { netDeposits: 50, returnPercent: null, investmentPnl: null, status: 'UNVERIFIED' } };
  await mount(); await expand(); await click('성과·비교');
  const row = [...host.querySelectorAll('.performance .metrics > div')].find(el => /입금 조정.*수익률/.test(el.querySelector('dt').textContent));
  expect(row.querySelector('dd').textContent).toBe('확인 필요');
  expect(button('실전 자동 전환 불가').disabled).toBe(true);
});

test.each(['2026-12-08T02:59:00Z', null])('expired or missing proposal expiry %p blocks approval', async expiresAt => {
  view = { ...view, exists: true, plan: { market: 'KR', currency: 'KRW', baselineEquity: 100 }, latest: { flowsConfirmed: true } };
  proposals = [{ id: 7, status: 'PROPOSED', expiresAt, items: [] }];
  await mount(); await expand(); await click('AI 제안');
  await check('.proposal-card input');
  button('모의 관찰 승인').dispatchEvent(new MouseEvent('click')); await flush();
  expect(button('모의 관찰 승인').disabled).toBe(true); expect(http.post).not.toHaveBeenCalled();
});

test('explicit proposal approval calls only the paper endpoint once', async () => {
  view = { ...view, exists: true, plan: { market: 'KR', currency: 'KRW', baselineEquity: 100 }, latest: { flowsConfirmed: true } };
  proposals = [{ id: 7, status: 'PROPOSED', expiresAt: '2026-12-08T03:15:00Z', items: [] }];
  await mount(); await expand(); await click('AI 제안');
  expect(button('모의 관찰 승인').disabled).toBe(true);
  await check('.proposal-card input');
  const pending = deferred(); http.post.mockReturnValueOnce(pending.promise);
  button('모의 관찰 승인').click(); button('모의 관찰 승인').click(); await flush();
  expect(http.post.mock.calls).toEqual([[`${BASE}/proposals/7/approve`, { confirmation: 'START_PAPER_OBSERVATION' }]]);
  pending.resolve({ data: {} }); await flush();
});

test.each([
  ['UNAVAILABLE', true], ['ESTIMATED_QUERY_TIME', false],
])('diagnosis %s and flow confirmation %p guard proposal actions', async (quality, flowsConfirmed) => {
  diagnosis.quality = quality;
  view = { ...view, exists: true, plan: { market: 'KR', currency: 'KRW', baselineEquity: 100 }, latest: { flowsConfirmed } };
  proposals = [{ id: 7, status: 'PROPOSED', expiresAt: '2026-12-08T03:15:00Z', items: [] }];
  await mount(); await expand(); await click('AI 제안');
  button('AI 운용안 생성').dispatchEvent(new MouseEvent('click')); await flush();
  expect(button('AI 운용안 생성').disabled).toBe(true);
  expect(button('모의 관찰 승인').disabled).toBe(true);
  expect(http.post).not.toHaveBeenCalled();
});

test('a stale diagnosis cannot write even before the next UI clock tick', async () => {
  await mount(); await expand(); await check('.diagnosis input[type=checkbox]');
  jest.setSystemTime(new Date('2026-12-08T03:01:31Z'));
  button('1년 관찰 계획 시작 기록').dispatchEvent(new MouseEvent('click')); await flush();
  expect(http.post).not.toHaveBeenCalled();
});

test('a plan returned for a different currency is rejected rather than relabelled', async () => {
  view = { ...view, exists: true, plan: { market: 'US', currency: 'USD', baselineEquity: 9876 } };
  await mount(); await expand();
  expect(host.querySelector('[role=alert]').textContent).toContain('운용 계획');
  expect(host.textContent).not.toContain('9,876 KRW');
  expect(http.post).not.toHaveBeenCalled();
});

test('ledger preserves exact decimal input and draft after failure', async () => {
  view = { ...view, exists: true, plan: { market: 'KR', currency: 'KRW', baselineEquity: 100 } };
  await mount(); await expand(); await click('입금·비용');
  const inputs = host.querySelectorAll('.ledger .form-grid input');
  const values = ['9007199254740993.00000001', '2026-12-08T11:00', 'ref-proof', '100', '9007199254741093.00000001'];
  for (let i = 0; i < inputs.length; i++) await input(inputs[i], values[i]);
  await input(host.querySelector('.ledger textarea'), 'synthetic evidence only');
  http.post.mockRejectedValueOnce(new Error('save unavailable'));
  host.querySelector('.ledger form').dispatchEvent(new Event('submit', { cancelable: true })); await flush();
  expect(http.post).toHaveBeenCalledWith(`${BASE}/entries`, expect.objectContaining({ amount: values[0], beforeEquity: '100', afterEquity: values[4], occurredAt: '2026-12-08T02:00:00.000Z' }));
  expect(host.querySelector('.ledger .form-grid input').value).toBe(values[0]);
  expect(host.querySelector('.ledger textarea').value).toBe('synthetic evidence only');
});

test('ledger accepts seconds in the native datetime field and preserves them in the request', async () => {
  view = { ...view, exists: true, plan: { market: 'KR', currency: 'KRW', baselineEquity: 100 } };
  await mount(); await expand(); await click('입금·비용');
  const inputs = host.querySelectorAll('.ledger .form-grid input');
  const values = ['50', '2026-12-08T11:00:37', 'seconds-proof', '100', '150'];
  for (let i = 0; i < inputs.length; i++) await input(inputs[i], values[i]);
  await input(host.querySelector('.ledger textarea'), 'synthetic timestamp evidence');
  const date = host.querySelector('input[type=datetime-local]');
  expect(date.step).toBe('1'); expect(date.validity.stepMismatch).toBe(false);
  expect(host.querySelector('.ledger form').checkValidity()).toBe(true);
  await click('원장 기록 저장');
  expect(http.post).toHaveBeenCalledWith(`${BASE}/entries`, expect.objectContaining({ occurredAt: '2026-12-08T02:00:37.000Z' }));
});

test('readiness and monthly status display Korean guidance instead of internal codes', async () => {
  const blockers = ['EXISTING_ENGINE_AND_PENDING_ORDER_CONFLICT_REQUIRES_REVIEW', 'NEW_LEDGER_DOES_NOT_UPDATE_EXISTING_10_PERCENT_RISK_LEDGER', 'CASH_IS_DEPOSIT_NOT_ORDERABLE_CASH', 'FUTURE_UNKNOWN_BLOCKER'];
  view = { ...view, exists: true, plan: { market: 'KR', currency: 'KRW', baselineEquity: 100 }, readiness: { automationEligible: false, blockers }, monthly: [{ month: '2026-12', status: 'OBSERVED_INTERVAL_NOT_FULL_CALENDAR_MONTH' }] };
  await mount(); await expand(); await click('성과·비교');
  const text = host.querySelector('.performance').textContent;
  expect(text).toContain('기존 자동매매와 미체결 주문을 함께 검토');
  expect(text).toContain('기존 미국 자동매매의 10% 손실 관리 기준에 반영되지 않습니다');
  expect(text).toContain('실제 주문 가능 금액으로 확인된 값이 아닙니다');
  expect(text).toContain('추가 확인이 필요한 항목');
  expect(text).toContain('월 전체 성과 아님');
  for (const code of [...blockers, 'OBSERVED_INTERVAL_NOT_FULL_CALENDAR_MONTH']) expect(text).not.toContain(code);
});
