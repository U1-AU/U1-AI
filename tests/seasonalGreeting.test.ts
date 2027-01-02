import test from 'node:test';
import assert from 'node:assert/strict';
import { homeGreeting, gregorianEaster } from '../src/lib/seasonalGreeting.js';
const day=(year:number,month:number,date:number,hour=12)=>new Date(year,month-1,date,hour);
test('only the four specified international occasions change the greeting',()=>{
 for(const [m,d,occasion] of [[1,1,'new-year'],[3,17,'st-patrick'],[12,25,'christmas']] as const){
  assert.equal(homeGreeting(day(2027,m,d)).occasion,occasion);
  assert.equal(homeGreeting(day(2027,m,d-1)).occasion,undefined);
  assert.equal(homeGreeting(day(2027,m,d+1)).occasion,undefined);
 }
 assert.equal(homeGreeting(day(2027,1,26)).occasion,undefined);
 assert.equal(homeGreeting(day(2027,7,4)).occasion,undefined);
});
test('Gregorian Easter changes with year, including March and April',()=>{
 for(const [year,m,d] of [[2024,3,31],[2025,4,20],[2026,4,5],[2027,3,28],[2038,4,25],[1818,3,22]]){
  assert.deepEqual(gregorianEaster(year),{month:m,day:d});
  assert.equal(homeGreeting(day(year,m,d)).occasion,'easter');
  assert.equal(homeGreeting(day(year,m,d+1)).occasion,undefined);
 }
});
test('normal greeting and opt-out preserve existing behavior',()=>{
 for(const [hour,text] of [[1,'Working late'],[9,'Good morning'],[12,'Good afternoon'],[18,'Good evening']] as const){
  assert.deepEqual(homeGreeting(day(2027,6,3,hour)),{text});
  assert.deepEqual(homeGreeting(day(2027,12,25,hour),false),{text});
 }
});
