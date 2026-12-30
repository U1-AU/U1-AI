import type { DatabaseSync } from 'node:sqlite';
import type { TaskRunReceipt } from '../shared/types.js';

const columns = 'id, task_id AS taskId, model, trigger, status, started_at AS startedAt, finished_at AS finishedAt, result_id AS resultId, race_id AS raceId';
const KEEP = 40;

/** Persist scheduler state and the associated receipt in a single SQLite transaction. */
export function taskReceipts(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_runs (
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL, model TEXT NOT NULL, trigger TEXT NOT NULL,
      status TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER,
      result_id TEXT, race_id TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS task_runs_by_task ON task_runs(task_id, started_at DESC);
  `);
  const transaction = (change: () => void) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      change();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  const unfinished = db.prepare(`SELECT ${columns} FROM task_runs WHERE status = 'running'`);
  return {
    claim(run: TaskRunReceipt, saveTask: () => void) {
      transaction(() => {
        saveTask();
        db.prepare('INSERT INTO task_runs VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL)')
          .run(run.id, run.taskId, run.model, run.trigger, 'running', run.startedAt, run.resultId ?? null);
      });
    },
    linkRace(id: string, raceId: string, saveTask: () => void) {
      transaction(() => {
        db.prepare("UPDATE task_runs SET race_id = ? WHERE id = ? AND status = 'running'").run(raceId, id);
        saveTask();
      });
    },
    finish(id: string, status: Exclude<TaskRunReceipt['status'], 'running'>, at: number, saveTask: () => void) {
      transaction(() => {
        const result = db.prepare("UPDATE task_runs SET status = ?, finished_at = ? WHERE id = ? AND status = 'running'").run(status, at, id);
        if (!result.changes) return;
        saveTask();
        db.prepare(`
          DELETE FROM task_runs WHERE id IN (
            SELECT old.id FROM task_runs AS old
            WHERE old.task_id = (SELECT task_id FROM task_runs WHERE id = ?) AND old.status <> 'running'
            ORDER BY old.started_at DESC, old.rowid DESC LIMIT -1 OFFSET ?
          )
        `).run(id, KEEP);
      });
    },
    unfinished: () => unfinished.all() as unknown as TaskRunReceipt[],
    history: (taskId: string) => db.prepare(`SELECT ${columns} FROM task_runs WHERE task_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?`)
      .all(taskId, KEEP) as unknown as TaskRunReceipt[],
    remove(taskId: string, removeTask: () => void) {
      transaction(() => {
        db.prepare('DELETE FROM task_runs WHERE task_id = ?').run(taskId);
        removeTask();
      });
    },
  };
}
