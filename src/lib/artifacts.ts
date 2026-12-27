import type { ArtifactItem, ChatMessage } from '../../shared/types';

export function detectArtifactKind(lang: string, content: string): ArtifactItem['kind'] {
  const l = lang.toLowerCase();
  if (l === 'html' || l === 'htm' || (/<!doctype html|<html[\s>]/i.test(content) && !l)) {
    return 'html';
  }
  if (l === 'svg' || (/^\s*<svg[\s>]/i.test(content) && content.includes('</svg>'))) {
    return 'svg';
  }
  if (l === 'md' || l === 'markdown') {
    return 'markdown';
  }
  return 'code';
}

export function isPreviewableLanguage(lang: string, content: string): boolean {
  const kind = detectArtifactKind(lang, content);
  return kind === 'html' || kind === 'svg' || kind === 'markdown' || content.trim().split('\n').length >= 10;
}

export function deriveArtifactTitle(lang: string, content: string, index: number): string {
  const titleMatch = content.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (titleMatch?.[1]?.trim()) return titleMatch[1].trim().slice(0, 42);
  const headingMatch = content.match(/^#{1,2}\s+(.+)$/m);
  if (headingMatch?.[1]?.trim()) return headingMatch[1].trim().slice(0, 42);
  const fnMatch = content.match(/(?:function|class|export default function)\s+([A-Za-z0-9_]+)/);
  if (fnMatch?.[1]) return fnMatch[1];
  const label = lang ? lang.toUpperCase() : 'Artifact';
  return `${label} Snippet ${index + 1}`;
}

export function extractArtifactsFromMessages(messages: ChatMessage[]): ArtifactItem[] {
  const out: ArtifactItem[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  for (const msg of messages) {
    if (msg.role !== 'assistant' || !msg.content) continue;
    let match: RegExpExecArray | null;
    let idx = 0;
    while ((match = regex.exec(msg.content)) !== null) {
      const lang = (match[1] || '').trim().toLowerCase();
      const body = match[2].trim();
      if (!body) continue;
      if (isPreviewableLanguage(lang, body)) {
        const kind = detectArtifactKind(lang, body);
        out.push({
          id: `${msg.id}-${idx}`,
          title: deriveArtifactTitle(lang, body, out.length),
          language: lang || (kind === 'html' ? 'html' : 'text'),
          kind,
          content: body,
          messageId: msg.id,
          createdAt: msg.createdAt,
        });
        idx += 1;
      }
    }
  }
  return out;
}
