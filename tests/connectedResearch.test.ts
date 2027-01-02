import test from 'node:test';
import assert from 'node:assert/strict';
import { publicResearchQuery } from '../server/connectedResearch.js';
test('current and explicit public research questions get a bounded query',()=>{
 assert.equal(publicResearchQuery('What is the latest version of Python?'),'latest version of Python');
 assert.equal(publicResearchQuery('Search the web for current Australian weather'),'current Australian weather');
 assert.equal(publicResearchQuery('What is the capital of France?'),undefined);
 assert.equal(publicResearchQuery('Thanks!'),undefined);
});
test('private, attached, code, and ambiguous questions do not auto-transmit',()=>{
 for(const prompt of ['What is the latest status of my private repo?', 'Search the web for user@example.com','Latest API key sk-123abc','What is the latest at /Users/Andrew/project?', 'Latest news about our client','Search the web for this attached file','Latest status https://example.com/private?q=secret','Search online for the following:\nsecret'])assert.equal(publicResearchQuery(prompt),undefined,prompt);
});
import { researchQueryForTurn } from '../server/connectedResearch.js';
test('automatic research respects all local and explicit consent boundaries',()=>{
 const allowed={content:'What is the latest version of Python?',enabled:true,globalEnabled:true,blocked:false,localOnly:false,askBeforeRead:false,planning:false,unattended:false,workspace:false,attached:false};
 assert.equal(researchQueryForTurn(allowed),'latest version of Python');
 for(const overrides of [{enabled:false},{globalEnabled:false},{blocked:true},{localOnly:true},{askBeforeRead:true},{planning:true},{unattended:true},{workspace:true},{attached:true}])assert.equal(researchQueryForTurn({...allowed,...overrides}),undefined);
});
