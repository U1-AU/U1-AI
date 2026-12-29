import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ChatMessage, Conversation} from '../shared/types';
import { canRequestLocalSuggestion, canOfferSuggestion, suggestionKeyAction, mayPublishSuggestion, suggestionIdentity, suggestionKey, sameSuggestion, SuggestionAttempts } from '../shared/suggestionPolicy';
const msg:ChatMessage = {id:'m', role:'assistant',content:'finished',createdAt:1};
const conv = {id:'a',updatedAt:2,messages:[msg]} as Conversation;
test('suggestion bound to exact chat, message and content revision', () => {
  const identity = suggestionIdentity(conv)!;
  assert.equal(sameSuggestion(identity,conv), true);
  assert.equal(sameSuggestion(identity,{...conv,id:'b'}), false);
  assert.equal(sameSuggestion(identity,{...conv,updatedAt:3}), false);
  assert.equal(sameSuggestion(identity,{...conv,messages:[{...msg,id:'next'}]}), false);
});
test('unfinished, failed, stopped and pending approval answers do not trigger suggestions', () => {
  for(const patch of [{streaming:true},{error:'bad'},{interrupted:'stopped' as const},{content:''},{toolCalls:[{status:'pending_approval'}] as ChatMessage['toolCalls']}]) {
    assert.equal(suggestionIdentity({...conv,messages:[{...msg,...patch}]}),undefined);
  }
});
test('deduplicate attempts even if a request was cancelled; later revisions can request a suggestion', () => {
  const attempts = new SuggestionAttempts();
  const key = suggestionKey(suggestionIdentity(conv)!);
  assert.equal(attempts.reserve(key), true);assert.equal(attempts.reserve(key), false);
  assert.equal(attempts.reserve(suggestionKey(suggestionIdentity({...conv,updatedAt:3})!)),true);
});
test('only enabled empty normal composer can offer or accept a suggestion', () => {
  const state = {text:'',suggestion:'Add tests',streaming:false,attachments:0};
  assert.equal(canOfferSuggestion(state), true);
  for(const patch of [{streaming:true},{disabled:true},{imageMode:true},{attachments:1},{text:'typing'}]) assert.equal(canOfferSuggestion({...state,...patch}),false);
});

test('background suggestions are local-engine only even for a model called local', () => {
  const settings = {provider:'ollama' as const,ollamaUrl:'http://127.0.0.1:11434',localApiUrl:'https://remote.example/api'};
  assert.equal(canRequestLocalSuggestion(settings,'qwen:4b'),true);
  assert.equal(canRequestLocalSuggestion(settings,'openai:gpt-6'),false);
  assert.equal(canRequestLocalSuggestion(settings,'qwen:cloud'),false);
  assert.equal(canRequestLocalSuggestion({...settings,provider:'local_api'},'local'),false);
  assert.equal(canRequestLocalSuggestion({...settings,ollamaUrl:'invalid'},'local'),false);
  assert.equal(canRequestLocalSuggestion({...settings,ollamaUrl:'http://[::1]:11434'},'local'),true);
});

test('Escape dismisses and Tab accepts without stealing Shift-Tab or modified navigation', () => {
  assert.equal(suggestionKeyAction(true,{key:'Tab'}),'accept');
  assert.equal(suggestionKeyAction(true,{key:'Escape'}),'dismiss');
  assert.equal(suggestionKeyAction(true,{key:'Tab',shiftKey:true}),undefined);
  assert.equal(suggestionKeyAction(true,{key:'Tab',ctrlKey:true}),undefined);
  assert.equal(suggestionKeyAction(false,{key:'Tab'}),undefined);
});
test('late resolution after cancellation or chat switch cannot publish', () => {
  assert.equal(mayPublishSuggestion('a','a',false),true);
  assert.equal(mayPublishSuggestion('a','a',true),false);
  assert.equal(mayPublishSuggestion('a','b',false),false);
  assert.equal(mayPublishSuggestion('a',undefined,false),false);
});
