import { useState } from 'react';
import { ShieldCheck, Clock3, ExternalLink, ChartNoAxesCombined } from 'lucide-react';
import { lucidEvaluationProfile, reviewLucidSnapshot, LUCID_FAQ, LUCID_CONDUCT, type LucidPlan, type LucidSize, type LucidSnapshot } from '../../../../shared/lucidEvaluation';
import { Badge } from '../../../ui';

const money=(value:number|null)=>value===null?'Not supplied':new Intl.NumberFormat('en-AU',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value);
const fields=[['equity','Current equity (USD)'],['drawdownFloor','Current platform drawdown floor (USD)'],['remainingDailyLoss','Daily loss room remaining (USD)'],['realizedProfit','Total realized profit (USD)'],['largestWinningDay','Largest winning day (USD)'],['openMiniEquivalent','Current position, mini equivalents'],['proposedMiniEquivalent','Additional position, mini equivalents'],['worstCaseLoss','Worst-case proposed loss, incl. fees/slippage (USD)']] as const;

/** Manual Lucid evaluation research tool. No connection, credentials, data feed or order execution. */
export function LucidEvaluation() {
  const [plan,setPlan]=useState<LucidPlan>('flex');
  const [size,setSize]=useState<LucidSize>(50000);
  const [consistency,setConsistency]=useState<40|50>(40);
  const [daily,setDaily]=useState(true);
  const [confirmed,setConfirmed]=useState(false);
  const [session,setSession]=useState(false);
  const [snapshot,setSnapshot]=useState<number>();
  const [values,setValues]=useState<Record<string,string>>({});
  const [result,setResult]=useState<ReturnType<typeof reviewLucidSnapshot>>();
  const profile=lucidEvaluationProfile(plan,size,consistency);
  const clearReview=()=>{setResult(undefined);setConfirmed(false);setSession(false);setSnapshot(undefined);setValues({});};
  const value=(name:string)=>values[name]?.trim()?Number(values[name]):undefined;
  const check=()=>setResult(reviewLucidSnapshot({plan,accountSize:size,consistency,dailyLimitEnabled:daily,confirmedRules:confirmed,sessionOpen:session,snapshotAt:snapshot,...Object.fromEntries(fields.map(([key])=>[key,value(key)]))} as LucidSnapshot));
  return <details className="lucid-review">
    <summary><span className="lucid-title"><ChartNoAxesCombined size={20}/> Lucid evaluation risk review</span><Badge tone="ember">Manual only</Badge></summary>
    <p>Track an evaluation using actual account readings and the official rules. No market-data connection, live signals or order execution is active here. Confirm your own plan, add-ons and trading agreement.</p>
    <div className="lucid-inputs">
      <label>Evaluation plan<select value={plan} onChange={e=>{const next=e.target.value as LucidPlan;setPlan(next);setDaily(next==='pro'?lucidEvaluationProfile(next,size).dailyLossLimit!==null:true);clearReview();}}><option value="flex">LucidFlex</option><option value="pro">LucidPro</option><option value="daily">LucidDaily</option></select></label>
      <label>Account size<select value={size} onChange={e=>{const next=Number(e.target.value) as LucidSize;setSize(next);if(plan==='pro')setDaily(lucidEvaluationProfile(plan,next).dailyLossLimit!==null);clearReview();}}>{[25000,50000,100000,150000].map(n=><option key={n} value={n}>{money(n)}</option>)}</select></label>
      {plan==='flex'&&<label>Consistency option<select value={consistency} onChange={e=>{setConsistency(Number(e.target.value) as 40|50);clearReview();}}><option value={40}>40% standard</option><option value={50}>50% add-on</option></select></label>}
    </div>
    <div className="lucid-stats"><span><small>Profit target</small><b>{money(profile.profitTarget)}</b></span><span><small>Standard max loss</small><b>{money(profile.maxLoss)}</b></span><span><small>Max mini equivalents</small><b>{profile.maxMiniEquivalent}</b></span></div>
    <p className="lucid-sources"><a href={profile.source} target="_blank" rel="noreferrer">Account rules <ExternalLink size={12}/></a> · <a href={LUCID_FAQ} target="_blank" rel="noreferrer">Trading times <ExternalLink size={12}/></a> · <a href={LUCID_CONDUCT} target="_blank" rel="noreferrer">Permitted activity <ExternalLink size={12}/></a> · Reference checked {profile.checkedOn}.</p>
    <label className="lucid-check"><input type="checkbox" checked={daily} disabled={plan==='pro'} onChange={e=>{setDaily(e.target.checked);setResult(undefined);setConfirmed(false);}}/> Daily loss limit applies to my account</label>
    <div className="lucid-inputs">{fields.filter(([key])=>key!=='remainingDailyLoss'||daily).map(([key,label])=><label key={key}>{label}<input inputMode="decimal" type="number" value={values[key]??''} onChange={e=>{setValues(v=>({...v,[key]:e.target.value}));setResult(undefined);setSnapshot(undefined);}} placeholder="From current platform" /></label>)}</div>
    <label className="lucid-check"><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setResult(undefined);}}/> I checked my current evaluation rules, options and loss limits.</label>
    <label className="lucid-check"><input type="checkbox" checked={session} onChange={e=>{setSession(e.target.checked);setResult(undefined);}}/> I checked the current trading session, holidays and required close-out time.</label>
    <div className="lucid-actions"><button type="button" className="btn" onClick={()=>{setSnapshot(Date.now());setResult(undefined);}}><Clock3 size={15}/> Mark current manual snapshot</button><button type="button" className="btn primary" onClick={check}><ShieldCheck size={16}/> Review risk (no order)</button></div>
    <small>{snapshot?`Manual snapshot: ${new Date(snapshot).toLocaleTimeString()}`:'Enter fresh readings, then record when you observed them.'}</small>
    {result&&<div className="lucid-result" role="status"><Badge tone={result.status==='hold'?'ember':'aqua'}>{result.status==='hold'?'Hold — check account':'Review only — not an order'}</Badge><div className="lucid-stats"><span><small>Drawdown room</small><b>{money(result.drawdownRoom)}</b></span><span><small>Daily loss room</small><b>{money(result.dailyLossRoom)}</b></span><span><small>Profit remaining</small><b>{money(result.profitRemaining)}</b></span></div>{result.consistencyPct!==null&&<p>Largest day: {result.consistencyPct.toFixed(1)}% of total realized profit. {result.profile.consistencyPct!==null&&`Account cap: ${result.profile.consistencyPct}%. Total profit needed for this consistency level: ${money(result.consistencyProfitRequired)}.`}</p>}{result.holds.length>0&&<ul>{result.holds.map(h=><li key={h}>{h}</li>)}</ul>}<p>{result.notice}</p></div>}
  </details>;
}
