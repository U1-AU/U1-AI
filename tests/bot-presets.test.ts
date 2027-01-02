import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BOT_PRESETS,PRESET_GROUPS,presetBotDraft} from '../shared/botPresets.js';
import {BOT_DOMAINS} from '../shared/botDomains.js';
import {botProfileCategory} from '../shared/botIdentity.js';

test('native specialist catalog covers real tasks with stable identities and distinct workflows',()=>{
  assert.ok(BOT_PRESETS.length>=45);
  assert.equal(new Set(BOT_PRESETS.map(p=>p.id)).size,BOT_PRESETS.length);
  assert.equal(new Set(BOT_PRESETS.map(p=>p.title)).size,BOT_PRESETS.length);
  assert.equal(new Set(BOT_PRESETS.map(p=>p.workflow.join('\n'))).size,BOT_PRESETS.length);
  assert.equal(new Set(BOT_PRESETS.map(p=>p.output)).size,BOT_PRESETS.length);
  for(const group of PRESET_GROUPS)assert.ok(BOT_PRESETS.some(p=>p.group===group),group);
  for(const id of ['scientific-evidence','research-coordinator','software-engineer','system-architect','building-concepts','financial-planner','sports-analyst','sports-fixtures','news-briefing','historian','neuroscience','biostatistics','defensive-security','health-information','legal-research','market-study','bookkeeping'])assert.ok(BOT_PRESETS.some(p=>p.id===id),id);
  for(const p of BOT_PRESETS){
    assert.match(p.id,/^[a-z0-9-]+$/);
    assert.ok(Object.hasOwn(BOT_DOMAINS,p.domain));
    assert.equal(p.workflow.length,3);
    for(const text of [...p.workflow,p.evidence,p.tools,p.checks,p.output,p.boundary])assert.ok(text.length>=20,p.id);
    assert.ok(p.summary.length<=200,p.id);
  }
});

test('choosing a native preset only prepares an editable valid local bot draft with no implicit tools or model',()=>{
  for(const preset of BOT_PRESETS){
    const draft=presetBotDraft(preset);
    assert.deepEqual(draft,presetBotDraft(preset));
    assert.deepEqual(Object.keys(draft).sort(),['artworkSeed','category','description','hue','instructions','jobTitle','name'].sort());
    assert.ok(draft.name.length>0&&draft.name.length<=60,preset.id);
    assert.ok(draft.jobTitle!.length<=80);
    assert.equal(draft.category,preset.domain);
    assert.match(draft.artworkSeed!,/^[a-f0-9]{12}$/);
    assert.ok(draft.hue>=0&&draft.hue<=360);
    assert.ok(draft.instructions.length<=12000);
    assert.match(draft.instructions,/not a credentialed professional/);
    for(const block of ['## Evidence and source verification','## Tool requirements','## Workflow','## Expected output','## Acceptance checks','## Safety boundary'])assert.ok(draft.instructions.includes(block),preset.id);
    assert.match(draft.instructions,/Do not grant yourself access, connect an account, install or execute external code, enable a paid service, or switch models automatically/);
    assert.match(draft.instructions,/does not start any job or change permissions/);
    assert.ok(draft.instructions.includes(preset.workflow[2]));
    assert.ok(draft.instructions.includes(preset.checks));
    const editable={...draft,name:'My own specialist'};
    assert.notEqual(editable.name,preset.title);
    assert.equal(presetBotDraft(preset).name,preset.title);
  }
});

test('high-stakes presets remain educational and trading guardrail marker cannot be hidden',()=>{
  for(const p of BOT_PRESETS.filter(p=>p.domain==='trading')){
    const bot=presetBotDraft(p);
    assert.match(bot.instructions,/## Mandatory Trading & Risk Guardrails/);
    assert.match(bot.instructions,/Never execute a real-money trade/);
    assert.equal(botProfileCategory({...bot,category:'research'}),'trading');
  }
  for(const id of ['health-information','care-questions','public-health'])assert.match(presetBotDraft(BOT_PRESETS.find(p=>p.id===id)!).instructions,/No (individual )?diagnos/i);
  for(const id of ['sports-analyst','sports-fixtures'])assert.match(presetBotDraft(BOT_PRESETS.find(p=>p.id===id)!).instructions,/no (wagering|betting)/i);
  assert.match(presetBotDraft(BOT_PRESETS.find(p=>p.id==='building-concepts')!).instructions,/no structural calculations, certification/);
  assert.match(presetBotDraft(BOT_PRESETS.find(p=>p.id==='legal-research')!).instructions,/Not legal advice/);
});
