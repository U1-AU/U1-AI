import { Router } from 'express';
import type { Inbox, InboxItem, LocalTask } from '../shared/types.js';
import { runningJobs, stopJobs } from './jobs.js';
import { spending } from './limits.js';
import { DATA_DIR, store } from './store.js';
import path from 'node:path';
import { BriefingLedger } from './dailyBriefing.js';
import { githubBriefing, briefingGitHubToken, briefingGitHubStatus, saveBriefingGitHubCredential, disconnectBriefingGitHub } from './briefingGithub.js';
import { defaultBriefingSubscriptions } from '../shared/briefingPreferences.js';
import { emergencyStop } from './trustCenter.js';
import {healthBriefingSummary} from './launchHealth.js';
const briefing = new BriefingLedger(path.join(DATA_DIR,'daily-briefings.json'));
import type { TurnManager } from './turns.js';

const DAYS = 7;

/** The first words of an answer, without the marks that only a page would draw. */
const gist = (text: string) =>
  text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*\s]+|[*_`]{1,3}/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);

/** What finished, what waits for the person and what still runs. Everything is read from saved work, so nothing here can be lost. */
export function readInbox(tasks: LocalTask[], running: string[], now = Date.now(), includeBriefing = true): Inbox {
  const since = now - DAYS * 86_400_000;
  const chats = store.listConversations();
  const results: InboxItem[] = [];
  const taskChats = new Set(tasks.map((task) => task.resultId));
  for (const task of tasks) {
    if (task.running || !task.finishedAt || task.finishedAt < since) continue;
    const chat = chats.find((item) => item.id === task.resultId);
    results.push({
      id: `task:${task.id}:${task.finishedAt}`,
      kind: 'task',
      title: task.name,
      at: task.finishedAt,
      about: task.error ?? (task.raceId ? 'The changes wait in a copy of the project. Look at them before you keep them.' : gist(chat?.messages.at(-1)?.content ?? '')),
      failed: Boolean(task.error),
      taskId: task.id,
    });
  }
  const needs: InboxItem[] = [];
  for (const chat of chats) {
    const last = chat.messages.at(-1);
    if (!last || running.includes(chat.id)) continue;
    const waiting = last.toolCalls?.filter((call) => call.status === 'pending_approval') ?? [];
    if (waiting.length) {
      needs.push({ id: `needs:${last.id}`, kind: 'approval', title: chat.title, at: chat.updatedAt, about: waiting.map((call) => call.summary).join(', ').slice(0, 260), chatId: chat.id });
      continue;
    }
    const long = last.research || (chat.workspacePath && last.toolCalls?.length);
    if (last.role !== 'assistant' || last.streaming || last.interrupted === 'stopped' || !long || chat.updatedAt < since || taskChats.has(chat.id)) continue;
    results.push({
      id: `chat:${last.id}`,
      kind: last.research ? 'research' : 'work',
      title: chat.title,
      at: chat.updatedAt,
      about: last.error ?? (last.interrupted === 'restart' ? 'Work was interrupted. Open the conversation to review any partial result.' : gist(last.content)),
      failed: Boolean(last.error || last.interrupted === 'restart'),
      chatId: chat.id,
    });
  }
  const newest = (a: InboxItem, b: InboxItem) => b.at - a.at;
  return {
    needs: needs.sort(newest),
    results: results.sort(newest).slice(0, 60),
    running: [
      ...running.map((id) => ({ id, title: chats.find((chat) => chat.id === id)?.title ?? 'Work in the background', chatId: chats.some((chat) => chat.id === id) ? id : undefined })),
      ...tasks.filter((task) => task.running).map((task) => ({ id: task.id, title: task.name })),
      ...runningJobs().filter((job) => job.by === 'Agent').map((job) => ({ id: job.id, title: job.command, chatId: job.conversationId })),
    ],
    next: tasks.filter((task) => task.enabled && !task.running && !task.trigger).sort((a, b) => a.nextRun - b.nextRun).slice(0, 3).map((task) => ({ id: task.id, title: task.name, at: task.nextRun })),
    spending: spending(now),
    ...(includeBriefing ? {briefing: latestBriefing()} : {}),
  };
}

function latestBriefing() {
  try { return briefing.latest(); } catch (error) { console.error('Unable to read daily briefing',error); return undefined; }
}
let briefingRunning=false;
async function dailyTick(tasks: LocalTask[], running: string[], now = Date.now()) {
  if(briefingRunning)return;
  briefingRunning=true;
  const settings=store.getSettings();
  try {
    if(!briefing.due(settings.morningSummary,now))return;
    const subscriptions=settings.briefingSubscriptions??defaultBriefingSubscriptions();
    const github=subscriptions.categories.includes('github')?await githubBriefing(!settings.blockOutside&&!emergencyStop.isEngaged(),briefingGitHubToken(),now):undefined;
    const current=store.getSettings();
    // Re-check consent after the network call; changed preferences are applied on the next tick.
    if(!current.morningSummary||JSON.stringify(current.briefingSubscriptions??defaultBriefingSubscriptions())!==JSON.stringify(subscriptions)||current.blockOutside!==settings.blockOutside)return;
    briefing.tick(current.morningSummary,()=>{
      const chats=store.listConversations().filter(c=>!c.archived&&c.projectId);
      const recent=chats.filter(c=>c.updatedAt>=now-86_400_000);
      const inbox=readInbox(tasks,running,now,false);
      const recentResults=inbox.results.filter(r=>r.at>=now-86_400_000);
      const reminders=tasks.filter(t=>t.enabled&&t.kind==='reminder');
      const selected = [];
      for(const id of subscriptions.projectIds){
        const project=current.projects?.find(p=>p.id===id);
        if(!project)continue;
        const matching=chats.filter(c=>c.projectId===id);
        selected.push({title:'Project: '+project.name,body:`${matching.length} saved chats; ${matching.filter(c=>c.updatedAt>=now-86_400_000).length} updated in the last 24 hours. No code verification implied.`});
      }
      const bots=store.getExtras().bots;
      for(const id of subscriptions.botIds){
        const bot=bots.find(b=>b.id===id);
        if(!bot)continue;
        const matching=store.listConversations().filter(c=>c.botId===id&&!c.archived&&c.updatedAt>=now-86_400_000);
        const runs=tasks.filter(t=>t.botId===id&&t.finishedAt&&t.finishedAt>=now-86_400_000);
        selected.push({title:'Bot: '+bot.name,body:`${matching.length} saved chats updated; ${runs.length} scheduled runs with a saved result, ${runs.filter(t=>t.error).length} failed. Open the bot for details and controls.`});
      }
      if(subscriptions.categories.includes('system'))selected.push({title:'Launch diagnostics',body:healthBriefingSummary()});
      return { subscriptions,selected,github,projects:new Set(chats.map(c=>c.projectId)).size,activeProjects:new Set(recent.map(c=>c.projectId)).size,projectChats:recent.length,
        reminders:reminders.length,overdueReminders:reminders.filter(t=>t.nextRun<=now).length,scheduledTasks:tasks.filter(t=>t.enabled&&t.kind!=='reminder').length,
        completed:recentResults.filter(r=>!r.failed).length,failures:recentResults.filter(r=>r.failed).length,approvals:inbox.needs.length,running:inbox.running.length,
        defaultModel:settings.defaultModel,provider:settings.provider,offline:settings.blockOutside,halted:emergencyStop.isEngaged() };
    },now);
  } catch (error) {console.error('Unable to generate daily briefing',error);} finally { briefingRunning=false; }
}

export function inboxRoutes(turns: TurnManager, tasks: { list: () => LocalTask[]; stop: () => boolean }): Router {
  const router = Router();
  const tick = () => void dailyTick(tasks.list(), turns.list().map(turn=>turn.conversationId));
  // Check immediately and on a timer while the local service is active.
  tick();
  setInterval(tick, 30_000).unref();
  router.get('/api/inbox', (_req, res) => {
    tick();
    res.json(readInbox(tasks.list(), turns.list().map((turn) => turn.conversationId)));
  });
  router.get('/api/briefing/github-credential',(_req,res)=>res.json(briefingGitHubStatus()));
  router.put('/api/briefing/github-credential',(req,res)=>{
    try {res.json(saveBriefingGitHubCredential(typeof req.body?.token==='string'?req.body.token.trim():''));}
    catch(error){res.status(400).json({error:error instanceof Error?error.message:'Unable to save GitHub connection.'});}
  });
  router.delete('/api/briefing/github-credential',(_req,res)=>{
    try {res.json(disconnectBriefingGitHub());}
    catch(error){res.status(400).json({error:error instanceof Error?error.message:'Unable to disconnect.'});}
  });
  /** Everything that U1 does by itself. What the person typed in the terminal, and downloads, go on. */
  router.post('/api/stop-everything', (_req, res) => {
    const list = turns.list();
    const stopped = list.length + stopJobs() + Number(tasks.stop());
    for (const turn of list) void turns.stop(turn.conversationId);
    res.json({ stopped });
  });
  return router;
}
