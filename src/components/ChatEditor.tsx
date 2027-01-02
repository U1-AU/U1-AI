import { useState } from 'react';
import { Archive, ArchiveRestore, Check, Pin, Trash2, X } from 'lucide-react';
import type { Conversation, Project } from '../../shared/types';
import { ProjectSources } from './ProjectSources';
import { sure } from './Sure';

export interface ChatEdits {
  onRename: (id: string, title: string) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onDelete: (id: string) => void;
  onArchive: (id: string, archived: boolean) => void;
  onProjects: (projects: Project[]) => Promise<void>;
  onMove: (id: string, projectId: string | null) => Promise<void>;
}

/** Changes the name, place and other details of one chat or one project. */
export function ChatEditor(p: ChatEdits & { projects: Project[]; chat?: Conversation; project?: Project; onClose: () => void }) {
  const [reading, setReading] = useState(false);
  const [editing, edit] = useState(p.chat);
  const [project, configure] = useState(p.project);
  const [error, fail] = useState('');
  const close = p.onClose;
  return (
        <dialog
          className="editor"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => (reading ? e.preventDefault() : close())}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (reading) return;
              try {
                if (project) {
                  await p.onProjects([
                    ...p.projects.filter((i) => i.id !== project.id),
                    { ...project, name: project.name.trim() },
                  ]);
                } else if (editing) {
                  await p.onRename(editing.id, editing.title.trim());
                  await p.onMove(editing.id, editing.projectId ?? null);
                }
                close();
              } catch (error) {
                fail(error instanceof Error ? error.message : 'Could not save changes. Check the local server.');
              }
            }}
          >
            <h2>
              {project
                ? p.projects.some((i) => i.id === project.id)
                  ? 'Edit project'
                  : 'New project'
                : 'Chat options'}
              <button disabled={reading} type="button" onClick={close} title="Close">
                <X />
              </button>
            </h2>
            {project ? (
              <>
                <label>
                  Name
                  <input
                    maxLength={80}
                    required
                    value={project.name}
                    onChange={(e) => configure({ ...project, name: e.target.value })}
                    autoFocus
                  />
                </label>
                <label>
                  Project instructions
                  <textarea
                    rows={5}
                    maxLength={4000}
                    value={project.instructions}
                    onChange={(e) => configure({ ...project, instructions: e.target.value })}
                    placeholder="What should U1 know for every chat in this project?"
                  />
                </label>
                <ProjectSources project={project} update={configure} busy={reading} setBusy={setReading} />
              </>
            ) : (
              editing && (
                <>
                  <label>
                    Title
                    <input
                      maxLength={120}
                      required
                      value={editing.title}
                      onChange={(e) => edit({ ...editing, title: e.target.value })}
                    />
                  </label>
                  <label>
                    Project
                    <select
                      value={editing.projectId ?? ''}
                      onChange={(e) => edit({ ...editing, projectId: e.target.value || null })}
                    >
                      <option value="">None</option>
                      {p.projects.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      p.onTogglePin(editing.id, !editing.pinned);
                      close();
                    }}
                  >
                    <Pin />
                    {editing.pinned ? 'Unpin' : 'Pin'} chat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      p.onArchive(editing.id, !editing.archived);
                      close();
                    }}
                  >
                    {editing.archived ? <ArchiveRestore /> : <Archive />}
                    {editing.archived ? 'Take out of the archive' : 'Archive chat'}
                  </button>
                </>
              )
            )}
            {error && <p role="alert">{error}</p>}
            <footer>
              {editing && (
                <button
                  type="button"
                  onClick={async () => {
                    if (await sure('Delete this chat?', 'Delete')) {
                      p.onDelete(editing.id);
                      close();
                    }
                  }}
                >
                  <Trash2 />
                  Delete
                </button>
              )}
              {project && p.projects.some((i) => i.id === project.id) && (
                <button
                  type="button"
                  onClick={async () => {
                    if (await sure('Remove this project and its instructions?', 'Remove', 'Move or remove its chats first. Private chats stay in their original project.')) {
                      try {await p.onProjects(p.projects.filter((i) => i.id !== project.id)); close();}
                      catch (error) {fail(error instanceof Error ? error.message : 'Could not remove project.');}
                    }
                  }}
                >
                  <Trash2 />
                  Remove
                </button>
              )}
              <button className="save" disabled={reading || !(project?.name ?? editing?.title)?.trim()}>
                <Check />
                Save
              </button>
            </footer>
          </form>
        </dialog>
  );
}
