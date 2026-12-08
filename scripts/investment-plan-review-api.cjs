/* eslint-disable no-console */
// Disposable in-memory UI fixture. No upstream, broker orders, AI calls or durable writes.
const http = require('node:http');
const { fixture } = require('./menus-review.cjs');
const state = {};
const empty = () => ({ exists: false, plan: null, latest: null, metrics: null, monthly: [], entries: [], readiness: { automationEligible: false, engineState: 'STOPPED', blockers: ['OBSERVATION_ONLY_NO_EXECUTION_APPROVAL', 'NEW_LEDGER_DOES_NOT_UPDATE_EXISTING_10_PERCENT_RISK_LEDGER'] } });
function session(market) {
  return state[market] ||= { view: empty(), proposals: [], deposits: 0, costs: 0 };
}
function diagnosis(market) {
  const currency = market === 'KR' ? 'KRW' : 'USD', unit = market === 'KR' ? 1000 : 1;
  return { market, currency, status: 'OK', queriedAt: new Date().toISOString(), dataAsOf: null, observedEquity: 2000 * unit + session(market).deposits, cash: 1000 * unit + session(market).deposits, orderableCash: null, pendingOrdersStatus: 'UNKNOWN', holdings: [{ symbol: 'MOCK', name: '합성 검증 종목', quantity: 10, currentPrice: 100 * unit, averagePrice: 90 * unit, currency }], quality: 'ESTIMATED_QUERY_TIME', issues: ['BROKER_TIME_UNKNOWN_QUERY_TIME_ESTIMATE'], engineState: 'STOPPED', automationEligible: false };
}
function observe(market) {
  const s = session(market), d = diagnosis(market);
  s.view.latest = { id: 1, queriedAt: d.queriedAt, capturedAt: d.queriedAt, dataAsOf: null, equity: d.observedEquity, cash: d.cash, holdings: d.holdings, flowsConfirmed: true, quality: d.quality };
  s.view.metrics = { netDeposits: s.deposits, recordedCosts: s.costs, investmentPnl: -s.costs, returnPercent: 0, drawdownPercent: 0, benchmarkEquity: d.observedEquity, benchmarkReturnPercent: s.deposits ? null : 0, status: d.quality, issues: ['USER_CONFIRMED_FLOW_EVIDENCE_NOT_BROKER_VERIFIED', 'BENCHMARK_PRICE_ONLY_EXCLUDES_DIVIDENDS_TAX_AND_FEES'] };
  s.view.monthly = [{ month: d.queriedAt.slice(0,7), firstObservedAt: d.queriedAt, lastObservedAt: d.queriedAt, deposits: s.deposits, costs: s.costs, investmentPnl: null, returnPercent: null, status: 'INSUFFICIENT_OBSERVATIONS' }];
}
http.createServer(async (req,res) => {
  const url = new URL(req.url, 'http://127.0.0.1:13200');
  const send = (status,data) => { res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); };
  let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 100000) return send(413,{}); }
  let input; try { input = raw ? JSON.parse(raw) : {}; } catch { return send(400,{}); }
  const match = url.pathname.match(/^\/api\/investment-plans\/(KR|US)(.*)$/);
  if (match) {
    const [,market,path] = match, s = session(market), d = diagnosis(market);
    if (req.method === 'GET' && path === '/diagnosis') return send(200,d);
    if (req.method === 'GET' && path === '') return send(200,s.view);
    if (req.method === 'POST' && path === '' && input.confirmation === 'START_OBSERVATION_PLAN') {
      if (s.view.exists) return send(409,{message:'시작 기준이 이미 있습니다.'});
      s.view.exists = true; s.view.plan = { id:1, market, currency:d.currency, startDate:d.queriedAt, endDate:new Date(Date.now()+365*86400000).toISOString(), baselineEquity:d.observedEquity, baselineHoldings:d.holdings, mode:'OBSERVATION' }; observe(market); return send(200,s.view);
    }
    if (path === '/observations' && req.method === 'POST') { observe(market); return send(200,s.view); }
    if (path === '/entries' && req.method === 'POST') {
      if (s.view.entries.some(e=>e.reference===input.reference)) return send(409,{message:'합성 중복 원장'});
      s.view.entries.push({...input,id:s.view.entries.length+1,recordedAt:new Date().toISOString()});
      if (input.type === 'DEPOSIT') s.deposits += Number(input.amount); else s.costs += Number(input.amount);
      s.view.metrics.status='UNVERIFIED'; s.view.metrics.investmentPnl=null; s.view.metrics.returnPercent=null; return send(200,s.view);
    }
    if (path === '/proposals' && req.method === 'GET') return send(200,s.proposals);
    if (path === '/proposals' && req.method === 'POST') {
      const p={id:s.proposals.length+1,createdAt:d.queriedAt,expiresAt:new Date(Date.now()+900000).toISOString(),status:'PROPOSED',provider:'SYNTHETIC_NO_AI_CALL',report:'합성 데이터로 보유 유지안을 표시합니다.',reason:'실제 시장 근거가 없는 검증 자료입니다.',limitations:['실제 주문·AI 호출이 없는 UI 검증용입니다.'],items:[{symbol:'MOCK',name:'합성 검증 종목',action:'HOLD',quantity:0,price:d.holdings[0].currentPrice,targetWeightPercent:50,currentWeightPercent:50,estimatedCost:0,reason:'가상 보유 비중 유지'}],cashAfter:d.cash,estimatedCost:0,sourceQueriedAt:d.queriedAt,simulation:{status:'UNAVAILABLE',equity:null,returnPercent:null,benchmarkEquity:null,excessPnl:null,issues:['승인 후 새 관측이 필요합니다.']},automationEligible:false,automationReasons:['실전 검증 미완료 · 모의 승인만 가능']}; s.proposals.unshift(p); return send(200,p);
    }
    const action=path.match(/^\/proposals\/(\d+)\/(approve|reject)$/);
    if (action && req.method === 'POST') { const p=s.proposals.find(p=>p.id===Number(action[1])); if(!p)return send(404,{}); p.status=action[2]==='approve'?'OBSERVING':'REJECTED'; return send(200,p); }
    return send(405,{message:'Fixture route unsupported'});
  }
  if(req.method!=='GET') return send(405,{message:'No trading writes supported'});
  const out=await fixture(url,{method:()=>req.method},{role:'admin'}); return send(out?.status||501,out?.data||{});
}).listen(13200,'127.0.0.1',()=>console.log('Investment plan synthetic fixture on 13200; no upstream'));
