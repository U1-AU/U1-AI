import express from 'express';
import { z } from 'zod';
import { CLOUD_IDS } from '../../shared/models.js';
import { connectProvider, disconnectProvider, listProviders, openRouterCatalog } from '../cloud.js';
import { startOpenRouterConnect, openRouterConnectStatus, cancelOpenRouterConnect } from '../openrouterConnect.js';

export const cloudRoutes = express.Router();

const providerId = z.enum(CLOUD_IDS);
const keySchema = z.object({ key: z.string().trim().regex(/^[\w.-]{20,400}$/, 'That does not look like an API key.') });

cloudRoutes.get('/api/providers', (_req, res) => {
  res.json({ providers: listProviders() });
});

cloudRoutes.get('/api/providers/openrouter/catalog', async (_req,res)=>{
  res.json({models:await openRouterCatalog()});
});
cloudRoutes.post('/api/providers/openrouter/catalog', async (_req,res)=>{
  try{res.json({models:await openRouterCatalog(true)});}catch(error){res.status(400).json({error:(error as Error).message});}
});

cloudRoutes.post('/api/providers/openrouter/authorize', async (_req, res) => {
  try { res.json(await startOpenRouterConnect()); }
  catch (error) { res.status(400).json({error:(error as Error).message}); }
});
cloudRoutes.get('/api/providers/openrouter/authorize/:id', (req,res) => {
  res.json({status:openRouterConnectStatus(req.params.id)});
});
cloudRoutes.delete('/api/providers/openrouter/authorize/:id', (req,res) => {
  if (openRouterConnectStatus(req.params.id) !== 'cancelled') cancelOpenRouterConnect();
  res.json({ok:true});
});

cloudRoutes.post('/api/providers/:id/key', async (req, res) => {
  const id = providerId.safeParse(req.params.id);
  const body = keySchema.safeParse(req.body);
  if (!id.success || !body.success) {
    res.status(400).json({ error: body.error?.issues[0]?.message ?? 'Unknown provider' });
    return;
  }
  try {
    if (id.data === 'openrouter') cancelOpenRouterConnect();
    await connectProvider(id.data, body.data.key);
    res.json({ providers: listProviders() });
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

cloudRoutes.delete('/api/providers/:id/key', (req, res) => {
  const id = providerId.safeParse(req.params.id);
  if (!id.success) {
    res.status(400).json({ error: 'Unknown provider' });
    return;
  }
  if (id.data === 'openrouter') cancelOpenRouterConnect();
  disconnectProvider(id.data);
  res.json({ providers: listProviders() });
});
