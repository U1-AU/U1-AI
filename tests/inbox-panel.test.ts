import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InboxPanel } from '../src/components/InboxPanel';
import type { Inbox, InboxItem } from '../shared/types';

const at = Date.UTC(2027,0,2,10);
const item = (id:string, kind:InboxItem['kind'],title:string,about:string):InboxItem => ({id,kind,title,about,at,...(kind==='task'?{taskId:id}:{chatId:id})});
const approval = item('approval','approval','Run tests','Review command before execution');
const report = item('report','research','Science report','Saved research summary');
const completed = {...item('task','task','Reminder completed','Local reminder delivered'), failed:false};
const inbox:Inbox = {
  briefing:{id:'briefing:2027-01-02',day:'2027-01-02',at,sections:[{title:'GitHub repositories',body:'GitHub not connected to this briefing.'},{title:'Project: Example',body:'2 saved chats; no code verification implied.'}]},
  needs:[approval],results:[report,completed],running:[{id:'run',title:'Working on test',chatId:'run'}],next:[{id:'next',title:'Next reminder',at:at+3600000}],spending:{month:'2027-01',cost:0,today:0,dailyLimit:0,limit:0}
};
function render(data:Inbox|undefined, fresh:InboxItem[]=[], error=false) {
 const props:ComponentProps<typeof InboxPanel> = {state:{inbox:data,fresh,finish:()=>{},load:async()=>{},error,count:fresh.length+(data?.needs.length??0)},onOpen:()=>{},onOpenChat:()=>{},onTasks:()=>{},onStop:()=>{},onLimits:()=>{}};
 return renderToStaticMarkup(createElement(InboxPanel,props));
}
test('Inbox shows only real status, source, timestamp, summaries and relevant actions',()=>{
 const html=render(inbox,[report]);
 for(const text of ['Review command before execution','Review request','Saved research summary','Open report','Task scheduler','Mark Science report as done','Mark Reminder completed as new','Action required','data-read="done"','data-read="new"','GitHub not connected to this briefing.','No cloud model spending recorded this month','2027-01-02T10:00:00.000Z','Saved projects','Local reminder delivered']) assert.ok(html.includes(text),text);
 assert.match(html,/lucide-github/);
 assert.match(html,/lucide-telescope/);
 assert.doesNotMatch(html,/<img|(?:src|href)="https?:\/\//);
});
test('Inbox distinguishes failed fetch from loading and retains saved results on refresh failure',()=>{
 assert.match(render(undefined),/aria-busy="true"/);
 const failed=render(undefined,[],true);
 assert.match(failed,/Inbox could not load/);
 assert.match(failed,/Retry/);
 assert.doesNotMatch(failed,/caught up/);
 const stale=render(inbox,[report],true);
 assert.match(stale,/Showing previously loaded activity/);
 assert.match(stale,/Science report/);
});
test('Done and new classification uses persistent IDs rather than object identity',()=>{
 const html=render(inbox,[{...report}]);
 const occurrences=html.match(/Saved research summary/g)??[];
 assert.equal(occurrences.length,1);
 assert.match(html,/Done \(1\)/);
});
