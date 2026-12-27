import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChatMessage, Conversation, ModelTrial } from '../shared/types.js';
import { runAssistantTurn } from './agent.js';
import { plainFailure } from './providers.js';
import { store } from './store.js';

const LIMIT_MS = 10 * 60 * 1000;
const FILES: Record<string, string> = {
  'menu.json': '{\n  "coffee": 4.5,\n  "tea": 3,\n  "cake": 6\n}\n',
  'orders.txt': 'coffee\ntea\ntea\ncake\n',
  'README.md': '# Cafe\n\nPrices are in menu.json. Each line in orders.txt is one sale.\n',
};
const TASK =
  'In menu.json, change the price of tea to 4 and leave everything else as it is. Then add up what all the orders in orders.txt cost with the new prices, and write only that number to a new file named total.txt.';

/** Checks the files themselves. Nothing that the model wrote is run. */
export function checkTrial(read: (name: string) => string | undefined): ModelTrial['parts'] {
  let menu: Record<string, unknown> = {};
  try {
    menu = JSON.parse(read('menu.json') ?? '') as Record<string, unknown>;
  } catch {
    // The file is no longer valid, so the first part was not done.
  }
  const total = read('total.txt')?.trim().replace(/^\$/, '');
  return [
    { name: 'Changed the right line', done: menu.tea === 4 && menu.coffee === 4.5 && menu.cake === 6 && Object.keys(menu).length === 3 },
    // 4.5 + 4 + 4 + 6
    { name: 'Made a file with the right answer', done: Boolean(total) && Number(total) === 18.5 },
    { name: 'Left the other files alone', done: ['orders.txt', 'README.md'].every((name) => read(name) === FILES[name]) },
  ];
}

/** Gives a model a small job with real files, so that you know if it can work as an agent. */
export async function runTrial(model: string, signal: AbortSignal): Promise<ModelTrial> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-trial-')));
  const started = Date.now();
  const message: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', content: '', createdAt: started, streaming: true };
  let error: string | undefined;
  try {
    for (const [name, text] of Object.entries(FILES)) fs.writeFileSync(path.join(root, name), text);
    const conversation: Conversation = {
      id: `trial:${crypto.randomUUID()}`,
      title: 'Test job',
      pinned: false,
      model,
      mode: 'agent',
      workspacePath: root,
      messages: [{ id: crypto.randomUUID(), role: 'user', content: TASK, createdAt: started }, message],
      createdAt: started,
      updatedAt: started,
    };
    try {
      await runAssistantTurn({
        conversation,
        assistantMessage: message,
        settings: { ...store.getSettings(), autoLearnMemory: false },
        signal: AbortSignal.any([signal, AbortSignal.timeout(LIMIT_MS)]),
        emit: () => {},
        unattended: true,
      });
    } catch (failure) {
      if (signal.aborted) throw failure;
      error = Date.now() - started >= LIMIT_MS ? 'It took longer than ten minutes.' : plainFailure(failure, model);
    }
    const parts = checkTrial((name) => {
      try {
        return fs.readFileSync(path.join(root, name), 'utf8');
      } catch {
        return undefined;
      }
    });
    const trial: ModelTrial = { at: started, durationMs: Date.now() - started, steps: message.toolCalls?.length ?? 0, parts, error };
    store.saveTrial(model, trial);
    return trial;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
