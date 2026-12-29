import { runsOnline } from './models.js';
import type { AppSettings, Conversation } from './types.js';

export type SuggestionIdentity = { conversationId: string; messageId: string; updatedAt: number };
export function suggestionIdentity(conversation: Conversation | undefined): SuggestionIdentity | undefined {
  const last = conversation?.messages.at(-1);
  if (!conversation || last?.role !== 'assistant' || !last.content.trim() || last.streaming || last.error || last.interrupted || last.image
    || last.toolCalls?.some(call => call.status === 'pending_approval' || call.status === 'running')) return undefined;
  return {conversationId:conversation.id, messageId:last.id, updatedAt:conversation.updatedAt};
}
export const suggestionKey = (identity: SuggestionIdentity) => JSON.stringify([identity.conversationId,identity.messageId,identity.updatedAt]);
export function sameSuggestion(identity: SuggestionIdentity, current: Conversation | undefined): boolean {
  const live = suggestionIdentity(current);
  return Boolean(live && suggestionKey(live) === suggestionKey(identity));
}
/** Bound one attempted request per answer revision, including dismissed or aborted attempts. */
export class SuggestionAttempts {
  private seen = new Set<string>();
  reserve(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > 200) this.seen.delete(this.seen.values().next().value!);
    return true;
  }
}
/** Only empty, enabled, normal composers may offer or accept a suggestion. */
export function canOfferSuggestion(state: {text:string; suggestion?:string; streaming:boolean; disabled?:boolean; imageMode?:boolean; attachments:number}): boolean {
  return Boolean(state.suggestion && !state.text && !state.streaming && !state.disabled && !state.imageMode && state.attachments === 0);
}

/** Background suggestions never choose a named cloud model or a remote engine endpoint.
 * A local engine may still be separately configured as a proxy, outside U1's control. */
export function canRequestLocalSuggestion(settings: Pick<AppSettings,'provider'|'ollamaUrl'|'localApiUrl'>, model:string): boolean {
  if (runsOnline(model)) return false;
  try {
    const url = new URL(settings.provider === 'local_api' ? settings.localApiUrl : settings.ollamaUrl);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
    return (url.protocol === 'http:' || url.protocol === 'https:') && (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host));
  } catch { return false; }
}

export function suggestionKeyAction(offer: boolean, event: {key:string;shiftKey?:boolean;altKey?:boolean;ctrlKey?:boolean;metaKey?:boolean}): 'accept'|'dismiss'|undefined {
  if (!offer) return undefined;
  if (event.key === 'Escape') return 'dismiss';
  if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) return 'accept';
  return undefined;
}
export const mayPublishSuggestion = (requestKey: string, currentKey: string | undefined, aborted: boolean): boolean =>
  !aborted && requestKey === currentKey;
