import { Router } from 'express';
import { z } from 'zod';
import type { TerminalEvent } from '../shared/types.js';
import { clearJobs, findJob, jobsIn, startJob, visible, watchJobs } from './jobs.js';
import { store } from './store.js';
import { validateWorkspaceRoot } from './workspace.js';

/** The commands of a project: those that the person types and those that the assistant runs. They belong to the server, so a reload does not end them. */
export function terminalRoutes(): Router {
  const router = Router();
  router.get('/events', (req, res) => {
    const root = String(req.query.root ?? '');
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' });
    const send = (event: TerminalEvent) => {
      if (event.type === 'run' && event.run.root !== root) return;
      if (event.type === 'output' && findJob(event.id)?.root !== root) return;
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    send({ type: 'snapshot', runs: jobsIn(root) });
    res.on('close', watchJobs(send));
  });
  router.post('/', (req, res) => {
    const parsed = z.object({ root: z.string().min(1), command: z.string().trim().min(1).max(8000) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Type a command first.' });
      return;
    }
    try {
      const { root, command } = parsed.data;
      // The person's own commands run as they would in Terminal, unless everything outside is blocked.
      const settings = { ...store.getSettings(), commandSandbox: false };
      res.status(201).json(visible(startJob(settings, { root: validateWorkspaceRoot(root), command, network: true, by: 'Terminal' })));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
  router.post('/:id/stop', (req, res) => {
    findJob(req.params.id)?.controller.abort();
    res.json({ ok: true });
  });
  router.delete('/', (req, res) => {
    clearJobs(String(req.query.root ?? ''));
    res.json({ ok: true });
  });
  return router;
}
