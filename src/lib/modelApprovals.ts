/** Approval rules guard exact model identifiers within a chat or project. No wildcard approval. */
export type ModelApprovalScope = 'once' | 'chat' | 'project' | 'keep';
export interface ModelApprovalContext { chat: string | null; project: string | null }
const key = (scope: string, id: string, model: string) => JSON.stringify([scope, id, model]);
export class ModelApprovals {
  private chat = new Set<string>();
  private project = new Set<string>();
  constructor(private storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
    try {
      const saved: unknown = JSON.parse(storage?.getItem('u1:model-project-approvals') ?? '[]');
      if (Array.isArray(saved)) for (const value of saved.slice(0, 500)) if (typeof value === 'string') this.project.add(value);
    } catch { /* No approval is inferred from unavailable storage. */ }
  }
  allows(context: ModelApprovalContext, model: string): boolean {
    return Boolean((context.chat && this.chat.has(key('chat', context.chat, model))) || (context.project && this.project.has(key('project', context.project, model))));
  }
  grant(scope: ModelApprovalScope, context: ModelApprovalContext, model: string): void {
    if (scope === 'chat' && context.chat) this.chat.add(key('chat', context.chat, model));
    if (scope === 'project' && context.project) {
      this.project.add(key('project', context.project, model));
      try { this.storage?.setItem('u1:model-project-approvals', JSON.stringify([...this.project].slice(-500))); } catch { /* In-memory only. */ }
    }
  }
  clear(): void {
    this.chat.clear(); this.project.clear();
    try { this.storage?.removeItem('u1:model-project-approvals'); } catch { /* In-memory permissions are cleared. */ }
  }
}
