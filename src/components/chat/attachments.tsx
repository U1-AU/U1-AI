import { AnimatePresence, motion } from 'framer-motion';
import { FileCode2, X } from 'lucide-react';
import type { AttachmentItem } from '../../../shared/types';
import { formatBytes } from '../../lib/utils';

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Reads up to six files: pictures as data, everything else as text. */
export async function readAttachments(fileList: FileList | File[]): Promise<AttachmentItem[]> {
  const next: AttachmentItem[] = [];
  for (const file of Array.from(fileList).slice(0, 6)) {
    if (file.type.startsWith('image/')) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      next.push({ id: newId(), name: file.name, kind: 'image', mimeType: file.type, size: file.size, data: base64, previewUrl: dataUrl });
    } else {
      const content = await file.text();
      next.push({ id: newId(), name: file.name, kind: 'text', mimeType: file.type || 'text/plain', size: file.size, data: content.slice(0, 120_000) });
    }
  }
  return next;
}

/** The files waiting to go with the next message. */
export function AttachmentTray({ items, onRemove }: { items: AttachmentItem[]; onRemove: (id: string) => void }) {
  return (
    <AnimatePresence initial={false}>
      {items.length > 0 && (
        <motion.div className="chat-tray" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
          <div>
            <AnimatePresence initial={false}>
              {items.map((att) => (
                <motion.div key={att.id} className="chat-tray-item" layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
                  {att.kind === 'image' ? (
                    <img src={att.previewUrl} alt={att.name} />
                  ) : (
                    <span className="chat-tray-icon" aria-hidden="true">
                      <FileCode2 />
                    </span>
                  )}
                  <span className="chat-tray-name">
                    <b>{att.name}</b>
                    <small className="num">{formatBytes(att.size)}</small>
                  </span>
                  <button type="button" aria-label={`Remove ${att.name}`} title="Remove" onClick={() => onRemove(att.id)}>
                    <X />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
