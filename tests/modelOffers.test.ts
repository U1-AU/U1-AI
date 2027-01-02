import assert from 'node:assert/strict';
import {test} from 'node:test';
import {modelOffer,matchesOfferFilter,type OfferSettings} from '../shared/modelOffers.js';
import {readBasics} from '../src/components/catalog/discover.js';
import {readCompared} from '../src/components/catalog/compare/normalize.js';
const settings:OfferSettings={provider:'ollama',ollamaUrl:'http://127.0.0.1:11434',localApiUrl:''};
const labels=(model:ReturnType<typeof modelOffer>)=>model.labels.map(t=>t.label);
test('local Ollama and known downloads are free local, independently from model license',()=>{
 const m=modelOffer({name:'legacy-local:1b'},settings);
 assert.equal(m.kind,'free-local');assert.ok(labels(m).includes('LICENSE UNKNOWN'));
 const download=modelOffer({name:'qwen3.5:4b',downloadable:true});
 assert.equal(download.kind,'free-local');assert.ok(download.openWeights);
 assert.match(download.labels.at(-1)!.detail,/published base.*https:\/\/huggingface.co\/Qwen\/Qwen3.5-4B/);
});
test('known free cloud variants are not local, and free alone does not establish openness',()=>{
 const m=modelOffer({name:'openrouter:vendor/closed:free',usageCost:'free',cloud:'openrouter'});
 assert.equal(m.kind,'free-cloud');assert.equal(m.openWeights,false);assert.ok(labels(m).includes('CLOUD'));
 assert.ok(labels(m).includes('FREE'));assert.ok(labels(m).includes('LICENSE UNKNOWN'));
 const unverified=modelOffer({name:'openrouter:vendor/closed:free',usageCost:'unknown',cloud:'openrouter'});
 assert.equal(unverified.kind,'unknown');
 assert.equal(modelOffer({name:'openrouter:vendor/closed',usageCost:'free'}).kind,'unknown');
});
test('paid and unverified zero-priced offers remain browseable but never declared free',()=>{
 const paid=modelOffer({name:'openrouter:openai/gpt-oss-20b',usageCost:'paid',cloud:'openrouter',licence:'Apache-2.0'});
 assert.ok(labels(paid).includes('PAID'));assert.equal(paid.openWeights,true);
 assert.ok(matchesOfferFilter(paid,'all'));assert.ok(matchesOfferFilter(paid,'paid'));assert.ok(matchesOfferFilter(paid,'open-weights'));assert.equal(matchesOfferFilter(paid,'free-local'),false);
 assert.equal(modelOffer({name:'openrouter:vendor/model',usageCost:'zero-listed'}).kind,'unknown');
 assert.equal(modelOffer({name:'openrouter:vendor/unknown-weights',licence:'MIT',usageCost:'free'}).openWeights,false);
 const unknownCatalog=modelOffer({name:'unrunnable:1b',catalogEntry:true,licence:'MIT'},settings);
 assert.equal(unknownCatalog.kind,'unknown');assert.equal(unknownCatalog.openWeights,false);
});
test('remote Ollama, named cloud aliases and local-compatible gateways cannot be labeled locally free',()=>{
 assert.equal(modelOffer({name:'model:cloud'},settings).kind,'unknown');
 assert.equal(modelOffer({name:'model:1b',remote:true},settings).remote,true);
 assert.equal(modelOffer({name:'model:1b'},{...settings,ollamaUrl:'http://192.0.2.1:11434'}).remote,true);
 const gateway=modelOffer({name:'model:1b'},{...settings,provider:'local_api',localApiUrl:'http://127.0.0.1:20128/v1'});
 assert.equal(gateway.kind,'unknown');assert.ok(labels(gateway).includes('LOCAL ENDPOINT'));
});
test('restrictive or conflicting licenses are not silently treated as open weights',()=>{
 assert.equal(modelOffer({name:'qwen3.5:4b',licence:'Llama Community',licenceOrigin:'engine'},settings).openWeights,false);
 assert.equal(modelOffer({name:'custom',licence:'Modified-MIT'},settings).openWeights,false);
 assert.equal(modelOffer({name:'custom',licence:'Open'},settings).openWeights,false);
 assert.equal(modelOffer({name:'copy-qwen3.5:4b'},settings).openWeights,false);
});
test('catalog API references are not presented as local downloads; missing license stays blank for comparison',()=>{
 const cloud=readBasics({id:'gpt',source:'open',pullRef:'openai/gpt-4.1',license:'Proprietary'});
 assert.equal(cloud.onlineListing,true);assert.equal(cloud.pullable,false);
 const qwen=readBasics({id:'qwen',source:'ollama',pullRef:'qwen3.5:4b'});
 assert.equal(qwen.onlineListing,false);assert.equal(qwen.pullable,true);
 const weights=readBasics({id:'xai/grok-1',source:'x',pullRef:'hf.co/xai-org/grok-1',license:'Apache-2.0'});
 assert.equal(weights.pullable,true);assert.equal(weights.onlineListing,false);
 assert.equal(readCompared({id:'unknown'},8).license,'');
});
