import { useState } from 'react';
import { motion } from 'framer-motion';
import { BookmarkPlus, FileText, Pencil } from 'lucide-react';
import { bareModel } from '../../../shared/models';
import type { ChatMessage } from '../../../shared/types';
import { Action, CopyButton } from './Actions';

/** Changes a message where it stands. Enter sends it, and Escape leaves it as it was. */
export function EditMessage({ text, onSend, onCancel }: { text: string; onSend: (text: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(text);
  const ready = draft.trim() && draft.trim() !== text.trim();
  return (
    <motion.form
      className="chat-edit prism-edge"
      data-live="true"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 480, damping: 34 }}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSend(draft.trim());
      }}
    >
      <textarea
        autoFocus
        aria-label="Your message"
        rows={Math.min(12, Math.max(2, draft.split('\n').length))}
        value={draft}
        onFocus={(event) => event.target.setSelectionRange(draft.length, draft.length)}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onCancel();
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (ready) onSend(draft.trim());
          }
        }}
      />
      <footer>
        <small>What came after it is left out. The chat as it was stays as a copy.</small>
        <button type="button" className="btn quiet" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={!ready}>
          Send
        </button>
      </footer>
    </motion.form>
  );
}

/** The files and pictures sent with a message. */
function SentFiles({ attachments }: { attachments: NonNullable<ChatMessage['attachments']> }) {
  return (
    <div className="chat-sent-files">
      {attachments.map((att) =>
        att.kind === 'image' ? (
          <img key={att.id} src={att.previewUrl || `data:${att.mimeType};base64,${att.data}`} alt={att.name} />
        ) : (
          <span key={att.id} className="chat-file-chip">
            <FileText aria-hidden="true" />
            {att.name}
          </span>
        ),
      )}
    </div>
  );
}

/** Your own message: a soft glass bubble on the right, with its actions on hover. */
export function UserMessage({ message, onEdit, onSavePlaybook }: { message: ChatMessage; onEdit?: (message: ChatMessage, text: string) => void; onSavePlaybook?: (title: string, prompt: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing && onEdit) {
    return (
      <EditMessage
        text={message.content}
        onCancel={() => setEditing(false)}
        onSend={(text) => {
          setEditing(false);
          onEdit(message, text);
        }}
      />
    );
  }
  return (
    <motion.div className="chat-user" initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}>
      {message.attachments && message.attachments.length > 0 && <SentFiles attachments={message.attachments} />}
      {(message.content || message.askedModel) && (
        <div className="chat-bubble">
          {message.askedModel && <small className="chat-asked-model">Only this text went to {bareModel(message.askedModel)}</small>}
          {message.content && <p>{message.content}</p>}
        </div>
      )}
      <div className="chat-actions">
        {onEdit && !message.askedModel && <Action icon={Pencil} label="Edit" onClick={() => setEditing(true)} />}
        {message.content && <CopyButton text={message.content} />}
        {onSavePlaybook && message.content && <Action icon={BookmarkPlus} label="Save as a prompt" onClick={() => onSavePlaybook(message.content.trim().split('\n')[0].slice(0, 56), message.content.slice(0, 1200))} />}
      </div>
    </motion.div>
  );
}
