import { useState } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';
import type { Project, ProjectSource } from '../../shared/types';
import { studio } from '../lib/studio';

function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Unable to read ' + file.name));
    reader.readAsDataURL(file);
  });
}

export function ProjectSources({
  project,
  update,
  busy,
  setBusy,
}: {
  project: Project;
  update: (project: Project) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [error, fail] = useState('');
  const [preview, show] = useState<ProjectSource>();
  const sources = project.sources ?? [];
  async function add(files: File[]) {
    setBusy(true);
    fail('');
    try {
      const next = [...sources];
      if (files.length + next.length > 10) throw new Error('Use up to ten files per project.');
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) throw new Error('Choose files up to 10 MB.');
        if (next.some((item) => item.name === file.name))
          throw new Error('Remove the existing ' + file.name + ' before replacing it.');
        next.push(
          await studio<ProjectSource>('extract', { filename: file.name, base64: await encode(file) }),
        );
      }
      update({ ...project, sources: next });
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="sources">
      <label>
        <input
          type="checkbox"
          checked={project.isolated ?? false}
          onChange={(e) => update({ ...project, isolated: e.target.checked })}
        />
        Project-only context
      </label>
      <p>
        {project.isolated
          ? 'Skip shared memory, automatic learning and global knowledge for new turns. Existing chat history stays visible.'
          : 'Chats can also use shared memory and knowledge.'}
      </p>
      <label>
        <input type="checkbox" checked={project.localOnly ?? false} onChange={(e) => update({ ...project, localOnly: e.target.checked })} />
        Never leaves this Mac
      </label>
      <p>
        {project.localOnly
          ? 'Chats here can only use models on this computer. Web search and connectors that go online are off, and commands run without internet.'
          : 'Chats can use cloud models and the web when you choose them.'}
      </p>
      <label className="upload">
        <Paperclip size={15} />
        {busy ? 'Reading…' : 'Add project files'}
        <input
          type="file"
          disabled={busy}
          multiple
          accept=".txt,.md,.pdf,.docx,.doc,.rtf,.odt,.json,.csv,.ts,.js,.py,.html,.css"
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </label>
      <p>
        Up to ten files. U1 saves the first 75,000 extracted characters per file and selects excerpts for each
        question.
      </p>
      {sources.map((item) => (
        <div key={item.name}>
          <button type="button" onClick={() => show(preview === item ? undefined : item)}>
            <FileText />
            <span className="truncate">{item.name}</span>
          </button>
          <button
            type="button"
            title={'Remove ' + item.name}
            onClick={() => {
              show(undefined);
              update({ ...project, sources: sources.filter((s) => s !== item) });
            }}
          >
            <X />
          </button>
        </div>
      ))}
      {preview && <pre tabIndex={0}>{preview.text}</pre>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
