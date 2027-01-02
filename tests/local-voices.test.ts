import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { getVoiceStatus, listLocalVoices, parseMacVoices, synthesizeLocalSpeech } from '../server/voice.js';
import { isProfessionalVoice, normalizeVoiceRate, voiceLocaleLabel } from '../shared/voiceOptions.js';

test('local voice metadata uses real installed names and locale, not sample prose, novelty or personal voices',()=>{
 const voices=parseMacVoices([
  'Samantha            en_US    # Hello, synthetic sample.',
  'Karen (Enhanced)    en_AU    # Hello',
  'Thomas              fr_FR    # Bonjour',
  'Tingting            zh_CN    # Synthetic',
  'Eddy (English (UK)) en_GB    # Hello',
  'Bells               en_US    # ding',
  'Grandma (English)   en_US    # Hello',
  'Personal Voice      en_US    # Hello',
  'Samantha            en_US    # Duplicate',
  'Invalid line without locale'
 ].join('\n'));
 assert.equal(voices.length,5);
 assert.equal(voices.find(v=>v.name==='Karen (Enhanced)')?.localeLabel,'English · Australia');
 assert.equal(voices.find(v=>v.name==='Thomas')?.provider,'macos-say');
 assert.ok(voices.every(v=>!v.name.includes('#')&&isProfessionalVoice(v.name)));
 assert.equal(voiceLocaleLabel('en_GB'),'English · United Kingdom');
 assert.equal(normalizeVoiceRate(null),185);
 assert.equal(normalizeVoiceRate('210'),210);
 assert.equal(normalizeVoiceRate(900),260);
 assert.equal(normalizeVoiceRate(-1),120);
 assert.equal(normalizeVoiceRate('pitch'),185);
});

test('native Mac speech uses verified installed voice, configured rate and a real WAV without requiring FFmpeg', {skip:process.platform!=='darwin'||!existsSync('/usr/bin/say')||!existsSync('/usr/bin/afconvert')}, async()=>{
 const status=getVoiceStatus();
 assert.equal(status.ttsAvailable,true);
 assert.equal(status.ttsEncoder,'afconvert');
 const voices=await listLocalVoices(true);
 assert.ok(voices.length>0,'Expected actual installed macOS voices');
 const selected=voices.find(v=>v.name==='Samantha')??voices[0];
 const out=await synthesizeLocalSpeech('U1 local voice preview.',selected.name,185);
 assert.equal(out.voice,selected.name);
 assert.equal(out.audio.toString('ascii',0,4),'RIFF');
 assert.equal(out.audio.toString('ascii',8,12),'WAVE');
 assert.ok(out.audio.length>1000);
 await assert.rejects(synthesizeLocalSpeech('Synthetic only.','not-an-installed-voice',185),/unavailable/);
});
