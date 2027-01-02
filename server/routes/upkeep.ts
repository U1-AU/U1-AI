import express from 'express';
import { z } from 'zod';
import * as upkeep from '../upkeep.js';
import { MaintenanceCleaner } from '../maintenanceCleaner.js';
import { isValidBenchmarkBytes } from '../firstBenchmark.js';
import { DATA_DIR } from '../store.js';
import { ownerReleaseStatus, saveOwnerReleaseToken, disconnectOwnerReleaseToken } from '../ownerReleaseAuth.js';
import { releaseDownloadRoutes } from './releaseDownload.js';

export const upkeepRoutes = express.Router();
upkeepRoutes.use(releaseDownloadRoutes);
upkeepRoutes.get('/api/upkeep/owner-release-access',(_req,res)=>res.setHeader('Cache-Control','no-store').json(ownerReleaseStatus()));
upkeepRoutes.put('/api/upkeep/owner-release-access',(req,res)=>{
 const parsed=z.object({token:z.string().min(20).max(512)}).strict().safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:'A dedicated fine-grained owner token is required.'});return;}
 try{res.setHeader('Cache-Control','no-store').json(saveOwnerReleaseToken(parsed.data.token.trim()));}
 catch(error){res.status(409).json({error:error instanceof Error?error.message:'Could not save owner access.'});}
});
upkeepRoutes.delete('/api/upkeep/owner-release-access',(req,res)=>{
 const confirmed=z.object({confirmed:z.literal(true)}).strict().safeParse(req.body);
 if(!confirmed.success){res.status(400).json({error:'Confirm removal of the saved owner token.'});return;}
 try{res.setHeader('Cache-Control','no-store').json(disconnectOwnerReleaseToken());}
 catch(error){res.status(409).json({error:error instanceof Error?error.message:'Could not remove owner access.'});}
});

const Request = z.discriminatedUnion('action', [
  z.object({ action: z.literal('look') }),
  z.object({ action: z.literal('prepare'), kind: z.enum(['update', 'patch', 'check']) }),
  z.object({ action: z.literal('improve'), goal: z.string().trim().min(4).max(4000) }),
  z.object({ action: z.enum(['test', 'stop', 'install', 'discard']), id: z.string().uuid() }),
]);

const cleaner = new MaintenanceCleaner(DATA_DIR, isValidBenchmarkBytes);
upkeepRoutes.get('/api/upkeep/cleanup/preview', (_req, res) => {
  try { res.setHeader('Cache-Control', 'no-store').json(cleaner.preview()); }
  catch (error) { res.status(409).json({ error: (error as Error).message }); }
});
upkeepRoutes.post('/api/upkeep/cleanup/apply', (req, res) => {
  const parsed = z.object({ id: z.string().uuid(), confirmed: z.literal(true) }).strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Explicit cleanup confirmation is required.' }); return; }
  try { res.json(cleaner.apply(parsed.data.id, parsed.data.confirmed)); }
  catch (error) { res.status(409).json({ error: (error as Error).message }); }
});

const Id = z.object({ id: z.string().uuid() });

upkeepRoutes.get('/api/upkeep', (_req, res) => {
  res.json(upkeep.report());
});

upkeepRoutes.get('/api/upkeep/:id/patch', (req, res) => {
  try {
    res.json({ patch: upkeep.patchOf(Id.parse(req.params).id) });
  } catch {
    res.status(404).json({ error: 'That change is not there any more.' });
  }
});

upkeepRoutes.post('/api/upkeep', async (req, res) => {
  const parsed = Request.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'U1 did not understand that request.' });
    return;
  }
  const request = parsed.data;
  try {
    if (request.action === 'look') await upkeep.check();
    else if (request.action === 'prepare') upkeep.prepare(request.kind);
    else if (request.action === 'improve') upkeep.prepare('improve', request.goal);
    // The tests take minutes. The page asks again to see how they are going.
    else if (request.action === 'test') void upkeep.test(request.id).catch(() => {});
    else upkeep[request.action](request.id);
    res.json(upkeep.report());
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : String(error) });
  }
});
