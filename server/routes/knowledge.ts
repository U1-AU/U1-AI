import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import type {
    ChatMessage,
    Conversation
} from '../../shared/types.js';
import { sharedChats } from '../limits.js';
import { store } from '../store.js';
import {
    streamProviderChat
} from '../providers.js';
import { checkModelUpdates } from '../updates.js';
import {
    deleteKnowledgeDocVectors,
    getVectorIndexStats,
    indexKnowledgeDocVectors,
} from '../embeddings.js';
import { extractDocumentText } from '../docs.js';
import { runDiscoveryScan } from '../evolution.js';
import { detectMemoryConflicts, exportCortexBundle } from '../cortex.js';
import { mayLearn } from '../memory.js';
import { runsOnline } from '../../shared/models.js';

export const knowledgeRoutes = express.Router();
const router = knowledgeRoutes;


router.get('/api/evolution/discoveries', (_req, res) => {
  res.json(store.getDiscoveries());
});

router.post('/api/evolution/discover', async (_req, res) => {
  try {
    const result = await runDiscoveryScan(store.getSettings());
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/api/playbooks', (_req, res) => {
  res.json({ playbooks: store.getPlaybooks() });
});

router.post('/api/playbooks', (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(100),
    prompt: z.string().min(4).max(3000),
    tags: z.array(z.string().max(30)).max(6).optional().default([]),
    source: z.enum(['manual', 'upvoted']).optional().default('manual'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Title and prompt are required' });
    return;
  }
  const item = store.addPlaybook({
    id: crypto.randomUUID(),
    title: parsed.data.title.trim(),
    prompt: parsed.data.prompt.trim(),
    tags: parsed.data.tags,
    uses: 0,
    source: parsed.data.source,
    createdAt: Date.now(),
  });
  res.status(201).json(item);
});

router.delete('/api/playbooks/:id', (req, res) => {
  store.deletePlaybook(req.params.id);
  res.json({ ok: true });
});

router.post('/api/playbooks/:id/use', (req, res) => {
  const updated = store.incrementPlaybookUse(req.params.id);
  if (!updated) {
    res.status(404).json({ error: 'Playbook not found' });
    return;
  }
  res.json(updated);
});

router.get('/api/knowledge', (_req, res) => {
  res.json({ docs: store.getKnowledgeDocs() });
});

router.post('/api/knowledge', (req, res) => {
  const schema = z.object({
    title: z.string().min(1).max(120),
    content: z.string().min(10).max(80_000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Document title and content (10+ chars) are required' });
    return;
  }
  const content = parsed.data.content.trim();
  const doc = store.addKnowledgeDoc({
    id: crypto.randomUUID(),
    title: parsed.data.title.trim(),
    content,
    sizeChars: content.length,
    createdAt: Date.now(),
  });
  void indexKnowledgeDocVectors(store.getSettings().ollamaUrl, doc).catch(() => {});
  res.status(201).json({ doc, docs: store.getKnowledgeDocs() });
});

router.delete('/api/knowledge/:id', (req, res) => {
  store.deleteKnowledgeDoc(req.params.id);
  deleteKnowledgeDocVectors(req.params.id);
  res.json({ ok: true, docs: store.getKnowledgeDocs() });
});

router.get('/api/rag/stats', (_req, res) => {
  res.json(getVectorIndexStats());
});

router.post('/api/rag/reindex', async (_req, res) => {
  const url = store.getSettings().ollamaUrl;
  const docs = store.getKnowledgeDocs();
  let chunks = 0;
  for (const d of docs) {
    chunks += await indexKnowledgeDocVectors(url, d);
  }
  res.json({ ok: true, indexedChunks: chunks, ...getVectorIndexStats() });
});

router.post('/api/knowledge/upload-file', (req, res) => {
  const schema = z.object({
    filename: z.string().min(1).max(200),
    base64: z.string().min(1).max(15_000_000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid filename and file contents required' });
    return;
  }
  try {
    const content = extractDocumentText(parsed.data.filename, parsed.data.base64);
    const doc = store.addKnowledgeDoc({
      id: crypto.randomUUID(),
      title: parsed.data.filename.trim().slice(0, 120),
      content,
      sizeChars: content.length,
      createdAt: Date.now(),
    });
    void indexKnowledgeDocVectors(store.getSettings().ollamaUrl, doc).catch(() => {});
    res.status(201).json({ doc, docs: store.getKnowledgeDocs() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/api/memories', (_req, res) => {
  res.json({ memories: store.getMemories() });
});

router.get('/api/memories/conflicts', (_req, res) => {
  const memories = store.getMemories();
  res.json({ conflicts: detectMemoryConflicts(memories), count: memories.length });
});

router.get('/api/memories/export', (_req, res) => {
  const bundle = exportCortexBundle(store.getMemories(), store.getSettings());
  res.setHeader('Cache-Control', 'no-store');
  res.attachment('u1-cortex-memories.json').json(bundle);
});

router.delete('/api/memories', (req, res) => {
  if (req.body?.confirm !== true) {
    res.status(400).json({ error: 'Confirmation is required to clear all memories.' });
    return;
  }
  store.clearMemories();
  res.json({ ok: true, memories: [] });
});

router.post('/api/memories', (req, res) => {
  const schema = z.object({
    text: z.string().min(2).max(400),
    category: z.enum(['preference', 'hardware', 'project', 'style']).optional().default('preference'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Memory text is required' });
    return;
  }
  const item = store.addMemory({
    id: crypto.randomUUID(),
    text: parsed.data.text.trim(),
    category: parsed.data.category,
    source: 'manual',
    createdAt: Date.now(),
  });
  res.status(201).json(item);
});

router.patch('/api/memories/:id', (req, res) => {
  const parsed = z.object({ text: z.string().trim().min(2).max(400) }).safeParse(req.body);
  const item = parsed.success && store.changeMemory(req.params.id, parsed.data.text);
  if (!item) {
    res.status(parsed.success ? 404 : 400).json({ error: parsed.success ? 'That memory is gone.' : 'Write 2 to 400 characters.' });
    return;
  }
  res.json(item);
});

router.post('/api/memories/:id/undo', (req, res) => {
  store.undoMemory(req.params.id);
  res.json({ memories: store.getMemories() });
});

router.delete('/api/memories/:id', (req, res) => {
  store.deleteMemory(req.params.id);
  res.json({ ok: true });
});

router.post('/api/memories/distill', async (_req, res) => {
  const settings = store.getSettings();
  if (!mayLearn(settings, null)) {
    res.status(403).json({
      error: 'Automatic memory learning is off, or the active model engine is not on this computer.',
    });
    return;
  }
  if (runsOnline(settings.defaultModel)) {
    res.status(403).json({ error: 'Memory distillation stays local and refuses cloud models.' });
    return;
  }
  const convs = sharedChats().slice(0, 6);
  const snippets: string[] = [];
  for (const c of convs) {
    for (const m of c.messages.slice(-6)) {
      if (m.role === 'user' && m.content.trim()) {
        snippets.push(m.content.trim().slice(0, 260));
      }
    }
  }
  if (snippets.length === 0) {
    res.json({ added: [], memories: store.getMemories() });
    return;
  }
  try {
    let raw = '';
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 35_000);
    await streamProviderChat({
      settings,
      model: settings.defaultModel,
      enableThinking: false,
      signal: ac.signal,
      messages: [
        {
          role: 'system',
          content:
            'Extract at most 4 short, durable user preferences, skills, goals, or project facts from these user prompts. Return ONLY a JSON array of objects like [{"category":"preference","text":"..."}]. No markdown fences or extra text. Skip one-off trivia.',
        },
        {
          role: 'user',
          content: snippets.join('\n---\n'),
        },
      ],
      onToken: (d) => { raw += d; },
      onThinking: () => {},
      onThinkingDone: () => {},
    });
    clearTimeout(timer);
    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    const added = [];
    if (jsonMatch) {
      const arr = JSON.parse(jsonMatch[0]) as Array<{ category?: string; text?: string }>;
      for (const entry of arr.slice(0, 4)) {
        if (!entry?.text || entry.text.trim().length < 5) continue;
        const cat =
          entry.category === 'hardware' || entry.category === 'project' || entry.category === 'style'
            ? entry.category
            : 'preference';
        added.push(
          store.addMemory({
            id: crypto.randomUUID(),
            text: entry.text.trim().slice(0, 220),
            category: cat,
            source: 'auto',
            createdAt: Date.now(),
          }),
        );
      }
    }
    res.json({ added, memories: store.getMemories() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
