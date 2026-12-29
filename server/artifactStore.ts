import crypto from 'node:crypto';
import { createTwoFilesPatch } from 'diff';

export type VersionedArtifactKind = 'html' | 'svg' | 'markdown' | 'code';

export interface PreviewSafetyViolation {
  code:
    | 'external_script_src'
    | 'javascript_uri'
    | 'inline_event_handler'
    | 'dangerous_embed_tag'
    | 'svg_foreign_object'
    | 'meta_refresh';
  detail: string;
}

export interface PreviewSafetyResult {
  safe: boolean;
  violations: PreviewSafetyViolation[];
}

/**
 * Checks HTML or SVG preview markup for high-risk sandbox escapes or untrusted external execution.
 */
export function checkSafeHtmlPreview(
  content: string,
  kind: VersionedArtifactKind,
  strictNoInlineHandlers = true,
): PreviewSafetyResult {
  const violations: PreviewSafetyViolation[] = [];
  if (kind !== 'html' && kind !== 'svg') {
    return { safe: true, violations };
  }

  if (/<script\b[^>]*\bsrc\s*=\s*['"]?\s*(?:https?:|\/\/)/i.test(content)) {
    violations.push({
      code: 'external_script_src',
      detail: 'External <script src="..."> URLs are blocked in preview sandboxes.',
    });
  }
  if (/\b(?:href|src|xlink:href|action)\s*=\s*['"]?\s*javascript:/i.test(content)) {
    violations.push({
      code: 'javascript_uri',
      detail: 'javascript: URIs are prohibited in previews.',
    });
  }
  if (strictNoInlineHandlers && /\son[a-z]+\s*=/i.test(content)) {
    violations.push({
      code: 'inline_event_handler',
      detail: 'Inline DOM event handlers (e.g. onerror=, onload=) are blocked in strict preview mode.',
    });
  }
  if (/<(?:object|embed|applet|base)\b/i.test(content)) {
    violations.push({
      code: 'dangerous_embed_tag',
      detail: 'Legacy active embed tags (<object>, <embed>, <applet>, <base>) are blocked.',
    });
  }
  if (kind === 'svg' && /<foreignObject\b/i.test(content)) {
    violations.push({
      code: 'svg_foreign_object',
      detail: 'SVG <foreignObject> is blocked to prevent HTML/script injection inside vector assets.',
    });
  }
  if (/<meta\b[^>]*http-equiv\s*=\s*['"]?refresh/i.test(content)) {
    violations.push({
      code: 'meta_refresh',
      detail: '<meta http-equiv="refresh"> redirects are blocked in previews.',
    });
  }

  return { safe: violations.length === 0, violations };
}

export interface ArtifactRevision {
  version: number;
  sha256: string;
  content: string;
  note: string;
  createdAt: string;
  restoredFromVersion?: number;
}

export interface VersionedArtifact {
  id: string;
  title: string;
  kind: VersionedArtifactKind;
  language: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  revisions: ArtifactRevision[];
}

export interface CreateArtifactInput {
  title: string;
  kind: VersionedArtifactKind;
  language?: string;
  content: string;
  note?: string;
  enforceSafePreview?: boolean;
}

export class UnsafeArtifactPreviewError extends Error {
  constructor(public readonly violations: PreviewSafetyViolation[]) {
    super(`Artifact preview rejected: ${violations.map((v) => v.detail).join(' ')}`);
    this.name = 'UnsafeArtifactPreviewError';
  }
}

export class VersionedArtifactStore {
  private readonly artifacts = new Map<string, VersionedArtifact>();

  create(input: CreateArtifactInput): VersionedArtifact {
    const title = input.title.trim();
    if (!title) throw new Error('Artifact title is required.');
    if (input.enforceSafePreview !== false && (input.kind === 'html' || input.kind === 'svg')) {
      const check = checkSafeHtmlPreview(input.content, input.kind);
      if (!check.safe) throw new UnsafeArtifactPreviewError(check.violations);
    }

    const now = new Date().toISOString();
    const sha256 = crypto.createHash('sha256').update(input.content, 'utf8').digest('hex');
    const artifact: VersionedArtifact = {
      id: crypto.randomUUID(),
      title,
      kind: input.kind,
      language: input.language?.trim() || input.kind,
      currentVersion: 1,
      createdAt: now,
      updatedAt: now,
      revisions: [
        {
          version: 1,
          sha256,
          content: input.content,
          note: input.note?.trim() || 'Initial version',
          createdAt: now,
        },
      ],
    };
    this.artifacts.set(artifact.id, artifact);
    return this.clone(artifact);
  }

  revise(
    id: string,
    content: string,
    note = 'Revision',
    enforceSafePreview = true,
  ): VersionedArtifact {
    const artifact = this.artifacts.get(id);
    if (!artifact) throw new Error(`Artifact not found: ${id}`);
    if (enforceSafePreview && (artifact.kind === 'html' || artifact.kind === 'svg')) {
      const check = checkSafeHtmlPreview(content, artifact.kind);
      if (!check.safe) throw new UnsafeArtifactPreviewError(check.violations);
    }
    const now = new Date().toISOString();
    const nextVersion = artifact.revisions.length + 1;
    const sha256 = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
    artifact.revisions.push({
      version: nextVersion,
      sha256,
      content,
      note: note.trim() || `Revision ${nextVersion}`,
      createdAt: now,
    });
    artifact.currentVersion = nextVersion;
    artifact.updatedAt = now;
    return this.clone(artifact);
  }

  restore(id: string, targetVersion: number): VersionedArtifact {
    const artifact = this.artifacts.get(id);
    if (!artifact) throw new Error(`Artifact not found: ${id}`);
    const target = artifact.revisions.find((r) => r.version === targetVersion);
    if (!target) {
      throw new Error(`Version ${targetVersion} not found for artifact ${id}.`);
    }
    const now = new Date().toISOString();
    const nextVersion = artifact.revisions.length + 1;
    artifact.revisions.push({
      version: nextVersion,
      sha256: target.sha256,
      content: target.content,
      note: `Restored from v${targetVersion}`,
      createdAt: now,
      restoredFromVersion: targetVersion,
    });
    artifact.currentVersion = nextVersion;
    artifact.updatedAt = now;
    return this.clone(artifact);
  }

  diff(id: string, fromVersion: number, toVersion: number): string {
    const artifact = this.artifacts.get(id);
    if (!artifact) throw new Error(`Artifact not found: ${id}`);
    const fromRev = artifact.revisions.find((r) => r.version === fromVersion);
    const toRev = artifact.revisions.find((r) => r.version === toVersion);
    if (!fromRev || !toRev) {
      throw new Error(`Invalid revision range v${fromVersion}..v${toVersion} for artifact ${id}.`);
    }
    return createTwoFilesPatch(
      `${artifact.title} (v${fromVersion})`,
      `${artifact.title} (v${toVersion})`,
      fromRev.content,
      toRev.content,
    );
  }

  get(id: string): VersionedArtifact | undefined {
    const artifact = this.artifacts.get(id);
    return artifact ? this.clone(artifact) : undefined;
  }

  list(): Array<Omit<VersionedArtifact, 'revisions'> & { revisionCount: number }> {
    return Array.from(this.artifacts.values()).map((a) => ({
      id: a.id,
      title: a.title,
      kind: a.kind,
      language: a.language,
      currentVersion: a.currentVersion,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      revisionCount: a.revisions.length,
    }));
  }

  private clone(artifact: VersionedArtifact): VersionedArtifact {
    return {
      ...artifact,
      revisions: artifact.revisions.map((r) => ({ ...r })),
    };
  }
}

export const defaultArtifactStore = new VersionedArtifactStore();
