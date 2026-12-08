import http from '@/axios';

const BASE = '/api/investment-plans';
const planPath = market => {
  if (!['KR', 'US'].includes(market)) throw new Error('Unsupported investment market');
  return `${BASE}/${market}`;
};

// Plan storage and observation only. These endpoints do not enable live orders.
export const fetchInvestmentDiagnosis = market => http.get(`${planPath(market)}/diagnosis`);
export const fetchInvestmentPlan = market => http.get(planPath(market));
export const startInvestmentPlan = market => http.post(planPath(market), { confirmation: 'START_OBSERVATION_PLAN' });
export const recordInvestmentObservation = (market, flowsConfirmed) => http.post(`${planPath(market)}/observations`, { flowsConfirmed });
export const addInvestmentEntry = (market, entry) => http.post(`${planPath(market)}/entries`, entry);
export const fetchInvestmentProposals = market => http.get(`${planPath(market)}/proposals`);
export const generateInvestmentProposal = market => http.post(`${planPath(market)}/proposals`, { confirmation: 'GENERATE_AI_OBSERVATION' });
export const approveInvestmentProposal = (market, id) => http.post(`${planPath(market)}/proposals/${encodeURIComponent(id)}/approve`, { confirmation: 'START_PAPER_OBSERVATION' });
export const rejectInvestmentProposal = (market, id) => http.post(`${planPath(market)}/proposals/${encodeURIComponent(id)}/reject`, {});
