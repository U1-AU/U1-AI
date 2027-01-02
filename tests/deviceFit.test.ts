import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deviceFit, type DeviceFitContext } from '../shared/deviceFit.js';
import type { HardwareProfile, InstalledModel, ModelPerformanceStat } from '../shared/types.js';
import { fitOf } from '../src/components/catalog/discover.js';
const GiB=1024**3;
const hardware={arch:'x64',platform:'linux',cpuCores:4,totalRamBytes:8*GiB,modelStorageFreeBytes:20*GiB,computer:{memoryGb:8,fast:false}} as HardwareProfile;
const context:DeviceFitContext={hardware,settings:{provider:'ollama',ollamaUrl:'http://127.0.0.1:11434',localApiUrl:''},engineOnline:true};
test('fits a small verified weight with transparent factors',()=>{
 const fit=deviceFit(context,{name:'fixture:tiny',sizeBytes:2*GiB});
 assert.equal(fit.score,100);
 assert.deepEqual(fit.factors,{memory:60,storage:25,compute:15});
 assert.match(fit.explanation,/not intelligence, speed/);
});
test('physical RAM and storage shortages cap the estimate',()=>{
 assert.ok(deviceFit(context,{name:'fixture:huge',sizeBytes:20*GiB}).score!<=25);
 assert.ok(deviceFit({...context,hardware:{...hardware,modelStorageFreeBytes:0}},{name:'fixture:tiny',sizeBytes:2*GiB}).score!<=25);
 assert.ok(deviceFit({...context,hardware:{...hardware,modelStorageFreeBytes:5*GiB}},{name:'fixture:tiny',sizeBytes:2*GiB}).score!<=65);
});
test('unknown model/runtime/measurements stay unrated',()=>{
 assert.equal(deviceFit(context,{name:'fixture:unknown'}).score,null);
 assert.equal(deviceFit({...context,hardware:{...hardware,totalRamBytes:0}},{name:'fixture:tiny',sizeBytes:2*GiB}).score,null);
 assert.equal(deviceFit({...context,hardware:{...hardware,modelStorageFreeBytes:undefined}},{name:'fixture:tiny',sizeBytes:2*GiB}).score,null);
 assert.equal(deviceFit({...context,settings:undefined},{name:'fixture:tiny',sizeBytes:2*GiB}).score,null);
 assert.equal(fitOf({pullable:true,source:'ollama',ramGb:0,sizeBytes:0},8*GiB).kind,'unknown');
});
test('remote engines and models cannot be scored using local hardware',()=>{
 assert.equal(deviceFit(context,{name:'fixture:remote',remote:true}).state,'online');
 assert.equal(deviceFit({...context,settings:{...context.settings!,ollamaUrl:'http://192.0.2.1:11434'}},{name:'fixture:tiny',sizeBytes:2*GiB}).score,null);
});
test('installed model uses its measured weight; missing inventory size does not substitute catalog',()=>{
 const fixture={name:'fixture:tiny',sizeBytes:0} as InstalledModel;
 assert.equal(deviceFit({...context,models:[fixture]},{name:fixture.name,sizeBytes:2*GiB}).score,null);
 const installed=deviceFit({...context,hardware:{...hardware,modelStorageFreeBytes:0},models:[{...fixture,sizeBytes:GiB}]},{name:fixture.name});
 assert.equal(installed.score,100);
 assert.match(installed.explanation,/already installed/);
});
test('unsupported CPU is zero; recorded actual performance is distinct from compatibility',()=>{
 assert.equal(deviceFit({...context,hardware:{...hardware,arch:'ia32'}},{name:'fixture:tiny',sizeBytes:GiB}).score,0);
 const observations=[{model:'fixture:tiny',avgTokPerSec:12.5,turns:3} as ModelPerformanceStat];
 const rated=deviceFit({...context,observations,engineOnline:false},{name:'fixture:tiny',sizeBytes:GiB});
 assert.equal(rated.score,100);
 assert.match(rated.explanation,/12.5 tokens\/s across 3 turns \(not part/);
 assert.match(rated.explanation,/offline/);
});

test('omitted Ollama tag matches only :latest installed variant and actual measured size',()=>{
 const inventory={name:'fixture-alias:latest',sizeBytes:20*GiB} as InstalledModel;
 const rated=deviceFit({...context,models:[inventory]},{name:'fixture-alias',sizeBytes:GiB});
 assert.ok(rated.score!<=25);assert.match(rated.explanation,/already installed/);
 const explicit=deviceFit({...context,models:[inventory]},{name:'fixture-alias:other',sizeBytes:GiB});
 assert.equal(explicit.score,100);assert.doesNotMatch(explicit.explanation,/already installed/);
 const reversed=deviceFit({...context,models:[{...inventory,name:'fixture-alias'}]},{name:'fixture-alias:latest',sizeBytes:GiB});
 assert.ok(reversed.score!<=25);
 const otherRuntime=deviceFit({...context,settings:{...context.settings!,provider:'local_api',localApiUrl:'http://127.0.0.1:8080'},models:[inventory]},{name:'fixture-alias',sizeBytes:GiB});
 assert.equal(otherRuntime.score,null);
 const unknown=deviceFit({...context,models:[{...inventory,sizeBytes:0}]},{name:'fixture-alias',sizeBytes:GiB});
 assert.equal(unknown.score,null);
 const remote=deviceFit({...context,models:[{...inventory,remote:true}]},{name:'fixture-alias',sizeBytes:GiB});
 assert.equal(remote.state,'online');
});
