import { isDeepStrictEqual } from 'node:util';
import type { Conversation, Project } from '../shared/types.js';

/** An old chat with a missing project definition has unknown former privacy, so fail closed. */
export function projectPrivacy(id: string | null | undefined, projects: readonly Project[] = []) {
  if (!id) return { localOnly: false, isolated: false, orphan: false };
  const matching = projects.filter((item) => item.id === id);
  const project = matching.length === 1 ? matching[0] : undefined;
  if (!project) return { localOnly: true, isolated: true, orphan: true };
  return { localOnly: Boolean(project.localOnly), isolated: Boolean(project.isolated || project.localOnly), orphan: false };
}

type Rejection = { status: 400 | 409; error: string };
const conflict = (error: string): Rejection => ({ status: 409, error });
const bad = (error: string): Rejection => ({ status: 400, error });
const sameDefinition = (a?: Project, b?: Project) => isDeepStrictEqual(a && { ...a, localOnly: Boolean(a.localOnly), isolated: Boolean(a.isolated), sources: a.sources ?? [] }, b && { ...b, localOnly: Boolean(b.localOnly), isolated: Boolean(b.isolated), sources: b.sources ?? [] });

export function projectSettingsChangeError(
  previous: readonly Project[], next: readonly Project[], conversations: readonly Pick<Conversation, 'id' | 'projectId'>[], busy: (id: string) => boolean,
): Rejection | undefined {
  if (new Set(next.map((p) => p.id)).size !== next.length) return bad('Project IDs must be unique.');
  const oldById = new Map(previous.map((p) => [p.id, p]));
  const ambiguous = new Set(previous.filter((p, i) => previous.findIndex((other) => other.id === p.id) !== i).map((p) => p.id));
  const newById = new Map(next.map((p) => [p.id, p]));
  for (const chat of conversations) {
    const id = chat.projectId;
    if (!id) continue;
    const old = oldById.get(id);
    const changed = newById.get(id);
    // Duplicate definitions from older builds have no trustworthy prior scope.
    if (ambiguous.has(id)) {
      if (busy(chat.id) || !changed?.localOnly) return conflict('Recover the ambiguous project as local-only after its answers and approvals finish.');
      continue;
    }
    if (sameDefinition(old, changed)) continue;
    if (busy(chat.id)) return conflict('Wait for the project’s active answers and approvals before changing its settings.');
    // Removing a definition would orphan its chats and erase their known policy.
    if (old && !changed) return conflict('Move or delete the project’s chats before removing it. Private chats cannot be moved outside their original project.');
    // Recovering a legacy orphan must not make formerly private content shareable or online.
    if (!old && changed && !changed.localOnly) return conflict('Recover a missing project with local-only privacy before using its saved chats.');
    if (old && changed && privacyRelaxed(old, changed)) return conflict('A project with saved chats cannot have its privacy relaxed. Create a separate project instead.');
  }
  // Instructions and references can themselves be private, even before the first chat.
  for (const old of previous) {
    const changed = newById.get(old.id);
    if (changed && (old.instructions.trim() || old.sources?.length) && privacyRelaxed(old, changed)) {
      return conflict('A project with saved instructions or references cannot have its privacy relaxed. Create a separate project instead.');
    }
  }
  return undefined;
}

function privacyRelaxed(old: Project, next: Project): boolean {
  return Boolean((old.localOnly && !next.localOnly) || ((old.isolated || old.localOnly) && !(next.isolated || next.localOnly)));
}

export function knownProjectError(id: string | null | undefined, projects: readonly Project[]): Rejection | undefined {
  return id && projects.filter((p) => p.id === id).length !== 1 ? bad('This project does not exist or its ID is ambiguous.') : undefined;
}

/** Never silently declassify or combine previously separate histories. Use a new chat in the destination. */
export function projectMoveError(from: string | null | undefined, to: string | null | undefined, projects: readonly Project[], busy: boolean): Rejection | undefined {
  if ((from ?? null) === (to ?? null)) return undefined;
  if (busy) return conflict('Wait for the answer and pending approvals before moving this chat.');
  const invalid = knownProjectError(to, projects);
  if (invalid) return invalid;
  if (projectPrivacy(from, projects).isolated) return conflict('A private chat stays in its original project. Start a new chat in the destination instead.');
  return undefined;
}
