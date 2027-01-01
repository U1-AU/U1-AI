import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Play } from 'lucide-react';
import type { ArtifactItem, ChatMessage } from '../../../shared/types';
import { detectArtifactKind, deriveArtifactTitle, isPreviewableLanguage } from '../../lib/artifacts';
import { MarkdownImage } from '../MarkdownImage';
import { AnswerTable } from '../AnswerTable';

/** The words a node shows, so a code block can be copied as plain text. */
export function extractRawText(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractRawText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return extractRawText((node as { props?: { children?: ReactNode } }).props?.children);
  }
  return '';
}

/** What a person calls the language of a code block. */
const LANGUAGE_NAMES: Record<string, string> = {
  bash: 'Shell', sh: 'Shell', shell: 'Shell', zsh: 'Shell', console: 'Shell',
  ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX', js: 'JavaScript', javascript: 'JavaScript', jsx: 'JSX',
  py: 'Python', python: 'Python', rb: 'Ruby', ruby: 'Ruby', rs: 'Rust', rust: 'Rust', go: 'Go', java: 'Java',
  kt: 'Kotlin', kotlin: 'Kotlin', swift: 'Swift', c: 'C', cpp: 'C++', cs: 'C#', csharp: 'C#', php: 'PHP',
  html: 'HTML', css: 'CSS', scss: 'SCSS', json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML',
  sql: 'SQL', md: 'Markdown', markdown: 'Markdown', diff: 'Diff', dockerfile: 'Dockerfile', text: 'Text', plaintext: 'Text',
};
export const languageName = (lang: string) => LANGUAGE_NAMES[lang.toLowerCase()] ?? lang;

/** A code block in an answer: a quiet header with its language, Copy, and Open in Canvas for pages. */
export function CodeBlock({ lang, rawCode, previewable, onPreview, children }: { lang: string; rawCode: string; previewable: boolean; onPreview: () => void; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const lines = rawCode.split('\n').length;
  const copy = () => {
    navigator.clipboard.writeText(rawCode).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <figure className="chat-code" data-lang={lang}>
      <figcaption>
        <span className="chat-code-lang">
          <i aria-hidden="true" />
          {languageName(lang)}
        </span>
        {lines > 1 && <small className="num">{lines} lines</small>}
        <span className="chat-code-actions">
          {previewable && (
            <button type="button" onClick={onPreview}>
              <Play aria-hidden="true" />
              Open in Canvas
            </button>
          )}
          <button type="button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy code'} data-done={copied || undefined}>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={copied ? 'done' : 'copy'} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              </motion.span>
            </AnimatePresence>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </span>
      </figcaption>
      <pre className="custom-scroll" tabIndex={0}>
        {children}
      </pre>
    </figure>
  );
}

/** An answer's words as a typeset document: headings, lists, quotes, tables and code. */
export function Prose({ message, onOpenArtifact }: { message: ChatMessage; onOpenArtifact: (artifact: ArtifactItem) => void }) {
  let blockCounter = 0;
  return (
    <div className="chat-prose" data-streaming={message.streaming || undefined}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          img: MarkdownImage,
          table: AnswerTable,
          pre({ children }) {
            const codeEl = Array.isArray(children) ? children[0] : children;
            const className = codeEl && typeof codeEl === 'object' && 'props' in codeEl ? String((codeEl as { props?: { className?: string } }).props?.className || '') : '';
            const lang = className.match(/language-([a-zA-Z0-9_+-]+)/)?.[1] || 'text';
            const rawCode = extractRawText(codeEl).replace(/\n$/, '');
            const idx = blockCounter++;
            return (
              <CodeBlock
                lang={lang}
                rawCode={rawCode}
                previewable={isPreviewableLanguage(lang, rawCode)}
                onPreview={() =>
                  onOpenArtifact({
                    id: `${message.id}-${idx}`,
                    title: deriveArtifactTitle(lang, rawCode, idx),
                    language: lang,
                    kind: detectArtifactKind(lang, rawCode),
                    content: rawCode,
                    messageId: message.id,
                    createdAt: message.createdAt,
                  })
                }
              >
                {children}
              </CodeBlock>
            );
          },
        }}
      >
        {message.content}
      </ReactMarkdown>
      {message.streaming && <span className="chat-caret" aria-hidden="true" />}
    </div>
  );
}
