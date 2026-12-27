import type { ImportedChat } from '../../shared/types';

/** Reads the chats in an export of ChatGPT or Claude. The file is opened here and goes nowhere. */

const MAX_FILE = 400_000_000;
const NAME = /(^|\/)conversations[\w-]*\.json$/;

/** Unpacks the files that match from a ZIP, without reading the rest. */
export async function unzip(file: Blob, matches: (name: string) => boolean): Promise<string[]> {
  const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const tailAt = Math.max(0, file.size - 66_000);
  const tail = await view(tailAt, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('This ZIP file is damaged.');
  const size = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (start === 0xffffffff || size === 0xffffffff) throw new Error('This ZIP file is too large to open here. Unpack it, then choose conversations.json.');
  const list = await view(start, start + size);
  const texts: string[] = [];
  let total = 0;
  for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === 0x02014b50; ) {
    const [method, packed, full] = [list.getUint16(at + 10, true), list.getUint32(at + 20, true), list.getUint32(at + 24, true)];
    const nameLength = list.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength));
    if (matches(name)) {
      total += full;
      if (total > MAX_FILE) throw new Error('This export is too large to open here.');
      const offset = list.getUint32(at + 42, true);
      const head = await view(offset, offset + 30);
      const from = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const data = file.slice(from, from + packed);
      if (method !== 0 && method !== 8) throw new Error('This ZIP file is packed in a way that U1 cannot open.');
      texts.push(await new Response(method === 8 ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data).text());
    }
    at += 46 + nameLength + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }
  return texts;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** ChatGPT keeps every version of a chat as a tree. This follows the version that was open last. */
function fromChatGpt(chat: any): ImportedChat | undefined {
  const messages: ImportedChat['messages'] = [];
  const seen = new Set<string>();
  for (let id = chat.current_node; id && chat.mapping[id] && !seen.has(id); id = chat.mapping[id].parent) {
    seen.add(id);
    const message = chat.mapping[id].message;
    const role = message?.author?.role;
    if ((role !== 'user' && role !== 'assistant') || message.metadata?.is_visually_hidden_from_conversation) continue;
    if ((message.recipient ?? 'all') !== 'all' || !['text', 'multimodal_text'].includes(message.content?.content_type)) continue;
    const content = (message.content.parts ?? [])
      .map((part: unknown) => (typeof part === 'string' ? part : '[A picture or file that is not in the export]'))
      .join('\n\n')
      // Marks for sources that only work inside ChatGPT
      .replace(/\ue200[^\ue201]*\ue201/g, '');
    messages.unshift({ role, content, createdAt: Math.round((message.create_time ?? chat.create_time ?? 0) * 1000) });
  }
  return { id: chat.conversation_id ?? chat.id, title: chat.title, createdAt: Math.round((chat.create_time ?? 0) * 1000), updatedAt: Math.round((chat.update_time ?? chat.create_time ?? 0) * 1000), messages };
}

function fromClaude(chat: any): ImportedChat {
  const messages = chat.chat_messages.map((message: any) => {
    const text = (message.content ?? []).filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n\n') || message.text || '';
    const files = [...(message.attachments ?? []), ...(message.files ?? [])].map((file: any) => file.file_name).filter(Boolean);
    return {
      role: message.sender === 'human' ? 'user' : 'assistant',
      content: text + (files.length ? `\n\n[Not in the export: ${files.join(', ')}]` : ''),
      createdAt: Date.parse(message.created_at) || 0,
    };
  });
  return { id: chat.uuid, title: chat.name, createdAt: Date.parse(chat.created_at) || 0, updatedAt: Date.parse(chat.updated_at) || 0, messages };
}

/** Finds the chats in the text of `conversations.json`, newest first. */
export function readExport(texts: string[]): { from: 'ChatGPT' | 'Claude'; chats: ImportedChat[] } {
  const all = texts.flatMap((text) => {
    const data = JSON.parse(text) as unknown;
    return Array.isArray(data) ? data : [];
  }) as any[];
  const chats = all.flatMap((chat): ImportedChat[] => {
    const read = chat?.mapping ? fromChatGpt(chat) : Array.isArray(chat?.chat_messages) ? fromClaude(chat) : undefined;
    if (!read?.id) return [];
    const messages = read.messages.filter((message) => message.content.trim()).map((message) => ({ ...message, content: message.content.trim() }));
    return messages.length ? [{ ...read, title: String(read.title || 'Untitled chat').slice(0, 120), messages }] : [];
  });
  if (!chats.length) throw new Error('There are no chats in this file. Choose the ZIP file that ChatGPT or Claude sent you, or its conversations.json.');
  const from = all.some((chat) => chat?.mapping) ? 'ChatGPT' : 'Claude';
  return { from, chats: chats.sort((a, b) => b.updatedAt - a.updatedAt) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function openExport(file: File) {
  if (/\.zip$/i.test(file.name)) {
    const texts = await unzip(file, (name) => NAME.test(name));
    if (!texts.length) throw new Error('There is no conversations.json in this ZIP file.');
    return readExport(texts);
  }
  if (file.size > MAX_FILE) throw new Error('This export is too large to open here.');
  const text = await file.text();
  try {
    return readExport([text]);
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('This file cannot be read. Choose the ZIP file that ChatGPT or Claude sent you.');
    throw error;
  }
}
