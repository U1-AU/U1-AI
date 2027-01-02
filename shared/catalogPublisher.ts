/** Publisher marks refer to the actual source repository, never a brand mentioned in a title. */
const OWNER_MARKS: Record<string, string> = {
  anthropics:'anthropic', openai:'openai', github:'github', supabase:'supabase', huggingface:'huggingface',
  microsoft:'microsoft', google:'google', vercel:'vercel', cloudflare:'cloudflare',
  modelcontextprotocol:'mcp', stripe:'stripe', firebase:'firebase', netlify:'netlify', figma:'figma',
  docker:'docker', 'n8n-io':'n8n', 'langchain-ai':'langchain', ollama:'ollama',
};
/** Returns the local source mark or generic GitHub mark. No external avatar fetch. */
export function catalogPublisher(source?: string): {mark:string; label:string}|undefined {
  if (!source) return undefined;
  let owner: string|undefined;
  if (/^[\w.-]+\/[\w.-]+$/.test(source) && source.split('/').every(part=>part!=='.'&&part!=='..')) owner = source.split('/')[0];
  else {
    try {
      const url = new URL(source);
      if (url.protocol !== 'https:' || !['github.com','raw.githubusercontent.com'].includes(url.hostname) || url.username || url.password || url.port) return undefined;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length < 2 || !parts.slice(0,2).every(part => /^[\w.-]+$/.test(part) && part!=='.' && part!=='..')) return undefined;
      owner=parts[0];
    } catch {return undefined;}
  }
  if (!owner || owner === '.' || owner === '..') return undefined;
  const mark=Object.hasOwn(OWNER_MARKS,owner.toLowerCase())?OWNER_MARKS[owner.toLowerCase()]:'github';
  return {mark,label:mark==='github'?'GitHub source · '+owner:'Source publisher · '+owner};
}
