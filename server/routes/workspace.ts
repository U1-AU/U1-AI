import express from 'express';
import { z } from 'zod';
import type {
    Conversation,
    WorkspaceNode
} from '../../shared/types.js';
import { assertMayUseFolder } from '../limits.js';
import { store } from '../store.js';
import {
    streamProviderChat
} from '../providers.js';
import { listCheckpoints, restoreCheckpoint } from '../checkpoints.js';
import { getGitDiff, getGitStatus } from '../git.js';
import {
    browseDirectories,
    listWorkspaceTree,
    applyFileWrite,
    readWorkspaceFile,
    searchWorkspaceFiles, validateWorkspaceRoot
} from '../workspace.js';
import { commitFiles, getProjectChanges, revertFile } from '../changes.js';
import { readGuides } from '../guides.js';
import { publish, publishable } from '../publish.js';
import { turns } from '../answers.js';
import { attachedPaletteRoot, scanPaletteFileNames, readPaletteFile } from '../paletteFiles.js';

export const workspaceRoutes = express.Router();
const router = workspaceRoutes;


// 1-click Agent Undo Checkpoints
router.get('/api/checkpoints', (_req, res) => {
  res.json({ checkpoints: listCheckpoints(25) });
});

router.post('/api/checkpoints/:id/restore', (req, res) => {
  try {
    const out = restoreCheckpoint(req.params.id);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Workspace routes
router.get('/api/workspace/browse', (req, res) => {
  const dir = typeof req.query.path === 'string' ? req.query.path : undefined;
  res.json(browseDirectories(dir));
});

router.post('/api/workspace/attach', (req, res) => {
  const schema = z.object({
    path: z.string().min(1),
    conversationId: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Workspace path is required' });
    return;
  }
  try {
    if (parsed.data.conversationId && turns.has(parsed.data.conversationId)) {
      res.status(409).json({ error: 'Wait for this answer to finish before changing its folder.' });
      return;
    }
    const valid = validateWorkspaceRoot(parsed.data.path);
    const settings = store.updateSettings({ workspacePath: valid });
    let conv: Conversation | undefined;
    if (parsed.data.conversationId) {
      conv = store.getConversation(parsed.data.conversationId);
      if (conv) {
        if (conv.workspacePath !== valid) conv.autoEdits = conv.autoRun = false;
        conv.workspacePath = valid;
        conv.updatedAt = Date.now();
        store.saveConversation(conv);
      }
    }
    res.json({ workspacePath: valid, settings, conversation: conv });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/workspace/detach', (req, res) => {
  const convId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : undefined;
  if (convId && turns.has(convId)) {
    res.status(409).json({ error: 'Wait for this answer to finish before changing its folder.' });
    return;
  }
  const settings = store.updateSettings({ workspacePath: null });
  let conv: Conversation | undefined;
  if (convId) {
    conv = store.getConversation(convId);
    if (conv) {
      conv.workspacePath = null;
      conv.autoEdits = conv.autoRun = false;
      conv.updatedAt = Date.now();
      store.saveConversation(conv);
    }
  }
  res.json({ settings, conversation: conv });
});

router.get('/api/workspace/tree', (req, res) => {
  const wsPath =
    (typeof req.query.root === 'string' && req.query.root) || store.getSettings().workspacePath;
  if (!wsPath) {
    res.json({ root: null, nodes: [] });
    return;
  }
  try {
    const valid = validateWorkspaceRoot(wsPath);
    const nodes = listWorkspaceTree(valid);
    res.json({ root: valid, nodes });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Every file that a message can point at with @. */
router.get('/api/workspace/files', (req, res) => {
  try {
    const root = validateWorkspaceRoot(String(req.query.root ?? ''));
    const flatten = (nodes: WorkspaceNode[]): string[] => nodes.flatMap((node) => (node.type === 'file' ? node.path : flatten(node.children ?? [])));
    res.json({ files: flatten(listWorkspaceTree(root, '', 12, 6000)) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/workspace/edit', (req,res)=>{
  const input=z.object({
    root:z.string().min(1),path:z.string().min(1),
    original:z.string().max(180000),content:z.string().max(180000),approved:z.literal(true),
  }).safeParse(req.body);
  if(!input.success){
    res.status(400).json({error:'Review the changes and approve a file under 180 KB.'});
    return;
  }
  const {root,path:relative,original,content}=input.data;
  try{
    // Tasks can use different folders at once, so accept any folder that is attached to one.
    const attached=root===store.getSettings().workspacePath || store.listConversations().some(c=>c.workspacePath===root);
    if(!attached || validateWorkspaceRoot(root)!==root){
      res.status(409).json({error:'Reattach this project before saving.'});
      return;
    }
    const current=readWorkspaceFile(root,relative);
    if(current.truncated || current.path!==relative || current.content!==original || /[\0\uFFFD]/.test(original)){
      res.status(409).json({error:'File changed or cannot be edited. Copy your edits and reopen the file.'});
      return;
    }
    if(Buffer.byteLength(content)>180000 || content.includes('\0')){
      res.status(400).json({error:'Only text files up to 180 KB can be saved.'});
      return;
    }
    applyFileWrite(root,relative,content);
    res.json(readWorkspaceFile(root,relative));
  }catch(err){res.status(400).json({error:err instanceof Error?err.message:String(err)})}
});

router.get('/api/workspace/file', (req, res) => {
  const wsPath =
    (typeof req.query.root === 'string' && req.query.root) || store.getSettings().workspacePath;
  const rel = typeof req.query.path === 'string' ? req.query.path : '';
  if (!wsPath || !rel) {
    res.status(400).json({ error: 'Workspace and file path required' });
    return;
  }
  try {
    const valid = validateWorkspaceRoot(wsPath);
    res.json(readWorkspaceFile(valid, rel));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Universal-search discovery reads names from the currently attached folder only.
const paletteRoot = (req: express.Request) => {
  const root = typeof req.query.root === 'string' ? req.query.root : '';
  const conversationId = typeof req.query.conversationId === 'string' ? req.query.conversationId : undefined;
  if (req.query.conversationId !== undefined && !conversationId) throw new Error('Conversation is unavailable.');
  const attached = attachedPaletteRoot(root, store.getSettings().workspacePath, conversationId, conversationId ? store.getConversation(conversationId) : undefined);
  if (validateWorkspaceRoot(attached) !== attached) throw new Error('The attached folder changed. Reattach it before searching.');
  return attached;
};

router.get('/api/workspace/palette-files', (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    res.json(scanPaletteFileNames(paletteRoot(req), q));
  } catch { res.status(400).json({ error: 'The attached folder is unavailable. Reattach it before searching.' }); }
});

router.get('/api/workspace/palette-preview', (req, res) => {
  try {
    const relative = typeof req.query.path === 'string' ? req.query.path : '';
    res.json(readPaletteFile(paletteRoot(req), relative));
  } catch { res.status(400).json({ error: 'This file cannot be previewed safely. It may have changed or contain binary data.' }); }
});

router.get('/api/workspace/search', (req, res) => {
  const wsPath =
    (typeof req.query.root === 'string' && req.query.root) || store.getSettings().workspacePath;
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  if (!wsPath || !q.trim()) {
    res.json({ matches: [] });
    return;
  }
  try {
    const valid = validateWorkspaceRoot(wsPath);
    res.json(searchWorkspaceFiles(valid, q));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/workspace/audit/clear', (_req, res) => {
  store.clearAuditLog();
  res.json({ ok: true });
});

const changesAndGuides = (root: string) => ({
  ...getProjectChanges(root),
  guides: readGuides(root).map((guide) => ({ path: guide.path })),
  publish: publishable(root),
});

router.get('/api/workspace/changes', (req, res) => {
  try {
    res.json(changesAndGuides(validateWorkspaceRoot(String(req.query.root ?? ''))));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/workspace/revert', (req, res) => {
  const input = z.object({ root: z.string().min(1), path: z.string().min(1) }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: 'Choose a file to revert.' });
    return;
  }
  try {
    const root = validateWorkspaceRoot(input.data.root);
    revertFile(root, input.data.path);
    res.json(changesAndGuides(root));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/workspace/commit', async (req, res) => {
  const input = z
    .object({
      root: z.string().min(1),
      message: z.string().trim().min(1).max(8000),
      paths: z.array(z.string().min(1)).min(1).max(2000),
    })
    .safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: 'Write a commit message and choose at least one file.' });
    return;
  }
  try {
    const root = validateWorkspaceRoot(input.data.root);
    const hash = await commitFiles(root, input.data.message, input.data.paths);
    res.json({ hash, changes: changesAndGuides(root) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Sends the commits to a branch on GitHub. The person makes the pull request there. */
router.post('/api/workspace/publish', async (req, res) => {
  const input = z
    .object({
      root: z.string().min(1),
      branch: z.string().trim().min(1).max(200),
      title: z.string().trim().min(1).max(250),
      text: z.string().max(4000).default(''),
    })
    .safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: 'Give the branch a name and the pull request a title.' });
    return;
  }
  try {
    const root = validateWorkspaceRoot(input.data.root);
    const { url } = await publish(root, input.data);
    res.json({ url, changes: changesAndGuides(root) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/api/workspace/git/status', (req, res) => {
  const wsPath =
    (typeof req.query.root === 'string' && req.query.root) || store.getSettings().workspacePath;
  if (!wsPath) {
    res.json({ isRepo: false, branch: '', dirtyCount: 0, files: [], commits: [] });
    return;
  }
  try {
    const valid = validateWorkspaceRoot(wsPath);
    res.json(getGitStatus(valid));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/api/workspace/git/diff', (req, res) => {
  const wsPath =
    (typeof req.query.root === 'string' && req.query.root) || store.getSettings().workspacePath;
  const rel = typeof req.query.path === 'string' ? req.query.path : undefined;
  if (!wsPath) {
    res.status(400).json({ error: 'Workspace folder required' });
    return;
  }
  try {
    const valid = validateWorkspaceRoot(wsPath);
    res.json({ diff: getGitDiff(valid, rel) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/workspace/git/commit-message', async (req, res) => {
  const wsPath =
    (typeof req.body?.root === 'string' && req.body.root) || store.getSettings().workspacePath;
  if (!wsPath) {
    res.status(400).json({ error: 'Workspace folder required' });
    return;
  }
  try {
    const valid = validateWorkspaceRoot(wsPath);
    const status = getGitStatus(valid);
    if (!status.isRepo || status.dirtyCount === 0) {
      res.json({ message: 'chore: clean working tree' });
      return;
    }
    const diff = getGitDiff(valid).slice(0, 6000);
    const settings = store.getSettings();
    assertMayUseFolder(valid, settings.defaultModel);
    let msg = '';
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 35_000);
    try {
      await streamProviderChat({
        settings,
        model: settings.defaultModel,
        enableThinking: false,
        signal: ac.signal,
        messages: [
          {
            role: 'system',
            content:
              'Write ONE concise conventional commit message (max 72 chars on line 1, optional short bullet body) describing the git diff below. Output ONLY the commit message.',
          },
          { role: 'user', content: `Files:\n${status.files.map((f) => `${f.code} ${f.path}`).join('\n')}\n\nDiff:\n${diff}` },
        ],
        onToken: (d) => { msg += d; },
        onThinking: () => {},
        onThinkingDone: () => {},
      });
    } finally {
      clearTimeout(timer);
    }
    res.json({ message: msg.trim() || `chore: update ${status.dirtyCount} file(s)` });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
