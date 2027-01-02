import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CompanionPanel } from '../src/components/CompanionPanel.tsx';

test('Companion renders saved reminder counts and real controls without fake inbox figures', () => {
 const props={settings:{autoLearnMemory:false,morningSummary:false},library:{memories:[]},inbox:{inbox:undefined,count:0},tasks:[],onRefreshTasks:async()=>{},onOpenTask:()=>{},onOpenInbox:()=>{},onManageTasks:()=>{},onSettings:async()=>{},onToast:()=>{}} as unknown as ComponentProps<typeof CompanionPanel>;
 const html=renderToStaticMarkup(createElement(CompanionPanel,props));
 for(const label of ['Personal activity','Needs approval','Working now','Reminders','Open actions','Set reminder','Desktop notifications','No reminders scheduled','Manage scheduled work']) assert.ok(html.includes(label),label);
 assert.doesNotMatch(html,/Ask U1 Companion|companion-avatar/);
 assert.match(html,/—/);
 assert.match(html,/Off or unavailable/);
});
