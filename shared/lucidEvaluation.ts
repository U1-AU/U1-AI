/** Lucid evaluation reference data, checked against official help articles on 2027-01-02.
 * This is a manual research/risk check, not an execution adapter or live account verification.
 * The trader's actual agreement, add-ons, dashboard risk floor and trading session take precedence. */
export type LucidPlan = 'pro' | 'flex' | 'daily';
export type LucidSize = 25000 | 50000 | 100000 | 150000;
const SIZES = {
  25000: {profitTarget:1250, maxLoss:1000, maxMiniEquivalent:2, proDailyLoss:null},
  50000: {profitTarget:3000, maxLoss:2000, maxMiniEquivalent:4, proDailyLoss:1200},
  100000: {profitTarget:6000, maxLoss:3000, maxMiniEquivalent:6, proDailyLoss:1800},
  150000: {profitTarget:9000, maxLoss:4500, maxMiniEquivalent:10, proDailyLoss:2700},
} as const;
const SOURCES = {
  pro: 'https://support.lucidtrading.com/en/articles/12890029-lucidpro-evaluation-account',
  flex: 'https://support.lucidtrading.com/en/articles/12945790-lucidflex-evaluation-account',
  daily: 'https://support.lucidtrading.com/en/articles/15996664-luciddaily-evaluation',
} as const;
export const LUCID_FAQ='https://lucidtrading.com/general-faq/';
export const LUCID_CONDUCT='https://support.lucidtrading.com/en/articles/11404728-other-trading-activities';
export function lucidEvaluationProfile(plan: LucidPlan, size: LucidSize, flexConsistency:40|50=40) {
  const data=SIZES[size];
  if (!data || !Object.hasOwn(SOURCES,plan) || ![40,50].includes(flexConsistency)) throw new Error('Choose a supported Lucid evaluation plan and size.');
  return {...data, plan, size, consistencyPct: plan==='daily'?50:plan==='flex'?flexConsistency:null, dailyLossLimit:plan==='pro'?data.proDailyLoss:null, source:SOURCES[plan], checkedOn:'2027-01-02'};
}
export interface LucidSnapshot {
  plan:LucidPlan; accountSize:LucidSize; consistency?:40|50;
  dailyLimitEnabled:boolean; snapshotAt?:number; confirmedRules:boolean; sessionOpen:boolean;
  equity?:number; drawdownFloor?:number; remainingDailyLoss?:number; realizedProfit?:number;
  largestWinningDay?:number; openMiniEquivalent?:number; proposedMiniEquivalent?:number; worstCaseLoss?:number;
}
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const NOTICE='No order is submitted. Manual account inputs only; this is an informational simulation, not a prediction, a compliance certification, or a guarantee of passing. Verify current account terms and independently submit any order through your trading platform.';
export function reviewLucidSnapshot(input:LucidSnapshot, now=Date.now()) {
  const profile=lucidEvaluationProfile(input.plan,input.accountSize,input.consistency);
  const holds:string[]=[];
  if (!input.confirmedRules) holds.push('Confirm the current rules and any account add-ons.');
  if (!input.sessionOpen) holds.push('Trading session, market holiday and close-out window not confirmed.');
  if (!finite(input.snapshotAt)||!finite(now)||now-input.snapshotAt<0||now-input.snapshotAt>120_000) holds.push('Refresh the platform snapshot; a manual snapshot is stale after two minutes.');
  const room=finite(input.equity)&&finite(input.drawdownFloor)?input.equity-input.drawdownFloor:null;
  const limitRequired=profile.plan==='pro'?profile.dailyLossLimit!==null:input.dailyLimitEnabled;
  if (profile.plan==='pro'&&input.dailyLimitEnabled!==limitRequired) holds.push('Daily-loss selection disagrees with the standard Pro evaluation; verify your account terms.');
  const dailyRoom=limitRequired&&finite(input.remainingDailyLoss)?input.remainingDailyLoss:null;
  if (room===null||room<=0) holds.push('Current drawdown floor and positive remaining room required.');
  if (limitRequired&&(dailyRoom===null||dailyRoom<=0)) holds.push('Current remaining daily-loss room required.');
  if (!finite(input.worstCaseLoss)||input.worstCaseLoss<=0) holds.push('Enter the worst-case loss including fees and slippage.');
  else if ((room!==null&&input.worstCaseLoss>=room)||(dailyRoom!==null&&input.worstCaseLoss>=dailyRoom)) holds.push('Proposed worst-case loss reaches or exceeds an account limit.');
  if (!finite(input.openMiniEquivalent)||input.openMiniEquivalent<0||!finite(input.proposedMiniEquivalent)||input.proposedMiniEquivalent<=0) holds.push('Enter current exposure and proposed additional exposure in mini-equivalent contracts.');
  else if (input.openMiniEquivalent+input.proposedMiniEquivalent>profile.maxMiniEquivalent) holds.push('Proposed combined position exceeds standard evaluation size.');
  const profit=finite(input.realizedProfit)?input.realizedProfit:null;
  const largest=finite(input.largestWinningDay)&&input.largestWinningDay>=0?input.largestWinningDay:null;
  if (profit===null||largest===null) holds.push('Enter verified total realized profit and largest winning day.');
  const ratio=profit!==null&&profit>0&&largest!==null?largest/profit*100:null;
  const required=profile.consistencyPct!==null&&largest!==null?largest/(profile.consistencyPct/100):null;
  const objectivesMet=holds.length===0&&profit!==null&&profit>=profile.profitTarget&&(profile.consistencyPct===null||(ratio!==null&&ratio<=profile.consistencyPct));
  return {mode:'manual-simulation' as const,status:holds.length?'hold' as const:'review' as const,holds,profile,drawdownRoom:room,dailyLossRoom:dailyRoom,profitRemaining:profit===null?null:Math.max(0,profile.profitTarget-profit),consistencyPct:ratio,consistencyProfitRequired:required,evaluationObjectivesMet:objectivesMet,notice:NOTICE};
}
