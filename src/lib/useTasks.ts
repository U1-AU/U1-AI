import { every } from './every';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocalTask } from '../../shared/types';
import { studio } from './studio';

/** Follows the scheduled tasks, and says when one has finished. */
export function useTasks(onFinished: (task: LocalTask) => void) {
  const [tasks, setTasks] = useState<LocalTask[]>([]);
  const known = useRef<Map<string, number>>(undefined);
  const finished = useRef(onFinished);
  finished.current = onFinished;
  const load = useCallback(async () => {
    const list = await studio<LocalTask[]>('tasks').catch(() => undefined);
    if (!list) return;
    setTasks(list);
    for (const task of list) {
      // The first look only learns what finished before U1 was opened.
      if (known.current && task.finishedAt && !task.running && known.current.get(task.id) !== task.finishedAt) finished.current(task);
    }
    known.current = new Map(list.map((task) => [task.id, task.finishedAt ?? 0]));
  }, []);
  const running = tasks.some((task) => task.running);
  useEffect(() => {
    void load();
    return every(load, running ? 3000 : 15_000);
  }, [load, running]);
  return { tasks, load };
}
