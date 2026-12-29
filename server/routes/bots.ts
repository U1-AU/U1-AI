import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { store } from '../store.js';
import { buildCustomBotFromPrompt, discoverAndCreateProjectSkills } from '../botBuilder.js';

export const botsRoutes = express.Router();

const text = { name: z.string().trim().min(1).max(60), description: z.string().trim().max(200).default(''), instructions: z.string().trim().min(1).max(12_000), from: z.object({ link: z.string().max(500).startsWith('https://github.com/'), pack: z.string().max(80).optional() }).optional() };
const schemas = {
  bots: z.object({ ...text, model: z.string().max(240).nullish().transform((model) => model || undefined), hue: z.number().int().min(0).max(360).default(265) }),
  skills: z.object(text),
};
const kindSchema = z.enum(['bots', 'skills']);

const buildBotPromptSchema = z.object({
  prompt: z.string().trim().min(3).max(4000),
  model: z.string().max(240).optional(),
});

const discoverSkillsSchema = z.object({
  workspacePath: z.string().max(500).optional(),
  focus: z.string().max(200).optional(),
});

/** Research the web and dynamically build any custom bot from a plain-English goal. */
botsRoutes.post('/api/bots/build-from-prompt', async (req, res) => {
  const parsed = buildBotPromptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Describe what you want the bot to do.' });
    return;
  }
  const settings = store.getSettings();
  const built = await buildCustomBotFromPrompt({
    prompt: parsed.data.prompt,
    blockOutside: Boolean(settings.blockOutside),
    preferredModel: parsed.data.model,
  });
  const extras = store.saveExtra('bots', built.bot);
  res.status(201).json({
    ...built,
    extras,
  });
});

/** Inspect the active project, search for relevant skills, and create tailored project skills. */
botsRoutes.post('/api/skills/discover-and-create', async (req, res) => {
  const parsed = discoverSkillsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid project skill request.' });
    return;
  }
  const settings = store.getSettings();
  const workspacePath = parsed.data.workspacePath || settings.workspacePath || store.getProjectRoot();
  const result = await discoverAndCreateProjectSkills({
    workspacePath,
    focus: parsed.data.focus,
    blockOutside: Boolean(settings.blockOutside),
  });
  let extras = store.getExtras();
  for (const skill of result.createdSkills) {
    extras = store.saveExtra('skills', skill);
  }
  res.status(201).json({
    ...result,
    extras,
  });
});

/** Bots and skills are saved, changed and deleted in the same way. */
botsRoutes.put('/api/library/:kind{/:id}', (req, res, next) => {
  const kind = kindSchema.safeParse(req.params.kind);
  if (!kind.success) return next();
  const body = schemas[kind.data].safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: `${String(body.error.issues[0].path[0] ?? 'This')}: ${body.error.issues[0].message}` });
    return;
  }
  const id = req.params.id;
  if (id?.startsWith('plugin/')) {
    res.status(409).json({ error: 'This is part of a plugin, so it changes only with that plugin.' });
    return;
  }
  if (id && !store.getExtras()[kind.data].some((item) => item.id === id)) {
    res.status(404).json({ error: 'It no longer exists' });
    return;
  }
  res.json(store.saveExtra(kind.data, { ...body.data, id: id ?? crypto.randomUUID() }));
});

botsRoutes.delete('/api/library/:kind/:id', (req, res, next) => {
  const kind = kindSchema.safeParse(req.params.kind);
  if (!kind.success) return next();
  res.json(store.deleteExtra(kind.data, req.params.id));
});
