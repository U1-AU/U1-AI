import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMAIN_SKILLS,selectDomainSkills} from '../shared/domainSkills.js';
test('U1 first-party specialist disciplines select bounded relevant instructions without account or tool permissions',()=>{
 assert.equal(DOMAIN_SKILLS.length,12);
 assert.equal(new Set(DOMAIN_SKILLS.map(s=>s.id)).size,DOMAIN_SKILLS.length);
 for(const [prompt,id] of [['neuroscience brain research','u1-neuroscience'],['forensic evidence','u1-forensics'],['legal research in Victoria','u1-law'],['history of Melbourne','u1-history'],['data science regression','u1-data-science']])assert.ok(selectDomainSkills(prompt).some(s=>s.id===id),prompt);
 assert.equal(selectDomainSkills('Hello, how are you?').length,0);
 assert.equal(selectDomainSkills('research paper neuroscience data science law history',2).length,2);
 assert.ok(DOMAIN_SKILLS.every(s=>s.instruction.length<1000));
});
