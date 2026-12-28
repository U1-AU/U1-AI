import { ArrowUpRight, Github, Gitlab, Globe } from 'lucide-react';
import type { WebSource } from '../../shared/types';

function sourceAddress(value: string) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return;
    return { href: url.href, host: url.hostname.replace(/^www\./, '') };
  } catch {
    return;
  }
}

export function SourceLinks({ sources, numbered = false }: {
  sources: Pick<WebSource, 'url' | 'title'>[];
  numbered?: boolean;
}) {
  const links = sources.flatMap((source, index) => {
    const address = sourceAddress(source.url);
    return address ? [{ ...address, title: source.title, index }] : [];
  });
  if (!links.length) return null;
  return (
    <div className="sources-row" role="group" aria-label={numbered ? 'Sources' : 'Pages used in this action'}>
      {links.map(({ href, host, title, index }) => {
        const Icon = host === 'github.com' ? Github : host === 'gitlab.com' ? Gitlab : Globe;
        return (
          <a key={index} href={href} target="_blank" rel="noopener noreferrer"
            aria-label={`${numbered ? `Source ${index + 1}: ` : ''}${host} — ${title || 'Open page'}`}
            title={title || host}>
            <Icon size={14} aria-hidden />
            {numbered && <b>{index + 1}</b>}
            <span>{host}</span>
            <ArrowUpRight size={12} aria-hidden />
          </a>
        );
      })}
    </div>
  );
}
