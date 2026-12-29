/** A review must refer to the exact version seen when editing began, not refreshed workspace content. */
export interface FileEditSession {
  readonly original: string;
  content: string;
}

export const startFileEdit = (original: string): FileEditSession => ({ original, content: original });

export function changeFileEdit(session: FileEditSession, content: string): FileEditSession {
  return {
    ...session,
    content: session.original.includes('\r\n') ? content.replace(/\r?\n/g, '\r\n') : content,
  };
}

export const approvedFileEdit = (root: string, path: string, session: FileEditSession) => ({
  root,
  path,
  original: session.original,
  content: session.content,
  approved: true as const,
});
