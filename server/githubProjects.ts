import type { GithubProject, GithubProjectsResponse } from '../shared/githubProjects.js';
import { projectPrivacy } from './projectPrivacy.js';
import { store } from './store.js';
import { emergencyStop } from './trustCenter.js';
import { briefingGitHubToken } from './briefingGithub.js';

/** Only local metadata; never include chat content, a query, or credentials in the returned payload. */
export function githubProjectAccess(conversationId?: string): boolean {
  if (store.getSettings().blockOutside || emergencyStop.isEngaged()) return false;
  if (!conversationId) return true;
  const conversation = store.getConversation(conversationId);
  return Boolean(conversation && !projectPrivacy(conversation.projectId, store.getSettings().projects).isolated);
}
export async function listGithubProjects(allowed: boolean, token: string | undefined, fetcher: typeof fetch = fetch): Promise<GithubProjectsResponse> {
  if (!allowed) return {state:'blocked', repositories:[]};
  if (!token) return {state:'disconnected', repositories:[]};
  const repositories = new Map<string, GithubProject>();
  try {
    for (let page = 1; page <= 5; page++) {
      const url = new URL('https://api.github.com/user/repos');
      url.search = new URLSearchParams({per_page:'100', page:String(page), affiliation:'owner,collaborator,organization_member', sort:'updated'}).toString();
      const response = await fetcher(url, {headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'error',signal:AbortSignal.timeout(5000)});
      if (!response.ok) return {state:'unavailable', repositories:[]};
      const body: unknown = await response.json();
      if (!Array.isArray(body)) return {state:'unavailable', repositories:[]};
      for (const row of body) {
        if (typeof row?.full_name !== 'string' || !/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(row.full_name) || row.full_name.includes('..') || typeof row.private !== 'boolean') continue;
        repositories.set(row.full_name.toLowerCase(), {fullName:row.full_name, private:row.private, defaultBranch:typeof row.default_branch === 'string' ? row.default_branch.slice(0,120) : ''});
      }
      if (body.length < 100 || page===5) return {state:'connected', repositories:[...repositories.values()], limited:page===5 && body.length>=100};
    }
  } catch { /* avoid leaking token or upstream response */ }
  return {state:'unavailable', repositories:[]};
}
export async function authorizedGithubProjects(conversationId?: string): Promise<GithubProjectsResponse> {
  const token = briefingGitHubToken();
  const result = await listGithubProjects(githubProjectAccess(conversationId), token);
  // Connection revocation or a privacy change while the request was in flight must hide results.
  if (!githubProjectAccess(conversationId)) return {state:'blocked',repositories:[]};
  if (token !== briefingGitHubToken()) return {state:'disconnected',repositories:[]};
  return result;
}
