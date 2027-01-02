import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lucidEvaluationProfile, reviewLucidSnapshot } from '../shared/lucidEvaluation.js';
const now=1_800_000_000_000;
const base={plan:'flex' as const, accountSize:50_000 as const, consistency:40 as const, dailyLimitEnabled:true, snapshotAt:now, confirmedRules:true, sessionOpen:true, equity:51_000, drawdownFloor:49_000, remainingDailyLoss:500, realizedProfit:1_000, largestWinningDay:600, openMiniEquivalent:1, proposedMiniEquivalent:1, worstCaseLoss:100};
test('Lucid presets distinguish evaluation types, options and verified source',()=>{
 const flex=lucidEvaluationProfile('flex',50_000,40); const daily=lucidEvaluationProfile('daily',25_000);const pro=lucidEvaluationProfile('pro',50_000);
 assert.equal(flex.profitTarget,3000);assert.equal(flex.consistencyPct,40);assert.equal(flex.maxMiniEquivalent,4);
 assert.equal(lucidEvaluationProfile('flex',50_000,50).consistencyPct,50);
 assert.equal(daily.consistencyPct,50);assert.equal(pro.dailyLossLimit,1200);
 assert.equal(pro.consistencyPct,null);assert.match(flex.source,/support\.lucidtrading\.com/);
});
test('check fails closed on stale, unconfirmed, missing or unsafe account state',()=>{
 for (const partial of [{snapshotAt:now-600_000},{confirmedRules:false},{sessionOpen:false},{equity:undefined},{drawdownFloor:undefined},{remainingDailyLoss:undefined},{worstCaseLoss:500},{proposedMiniEquivalent:4},{realizedProfit:NaN},{snapshotAt:now+1000}]) {
   assert.equal(reviewLucidSnapshot({...base,...partial},now).status,'hold',JSON.stringify(partial));
 }
});
test('valid manual snapshot returns review only, no live order or guarantee, and consistency progress',()=>{
 const result=reviewLucidSnapshot(base,now);
 assert.equal(result.status,'review');assert.equal(result.drawdownRoom,2000);assert.equal(result.dailyLossRoom,500);assert.equal(result.profitRemaining,2000);assert.equal(result.consistencyPct,60);assert.equal(result.consistencyProfitRequired,1500);
 assert.equal(result.evaluationObjectivesMet,false);assert.equal(result.mode,'manual-simulation');
 assert.match(result.notice,/No order/);
});
