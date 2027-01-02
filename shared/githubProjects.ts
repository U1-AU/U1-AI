export interface GithubProject {
  fullName: string;
  private: boolean;
  defaultBranch: string;
}
export interface GithubProjectsResponse {
  state: 'connected' | 'disconnected' | 'blocked' | 'unavailable';
  repositories: GithubProject[];
  limited?: boolean;
}
/** Only explicit GitHub picker phrases activate lookup; ordinary discussion stays chat. */
export function githubProjectQuery(text: string): string | undefined {
  const match = /^(?:github(?: project)?|work on (?:a |my )?github project)(?:[ :]+([\w./-]{0,120}))?$/i.exec(text.trim());
  return match ? (match[1] ?? '').toLowerCase() : undefined;
}
export function filterGithubProjects(repositories: GithubProject[], query: string): GithubProject[] {
  return repositories.filter(repo => repo.fullName.toLowerCase().includes(query.toLowerCase())).slice(0, 12);
}
export function githubPickerAction(key: string, shift: boolean, count: number): 'next'|'previous'|'select'|'dismiss'|undefined {
  if (key === 'Escape') return 'dismiss';
  if (!count) return;
  if (key === 'ArrowDown') return 'next';
  if (key === 'ArrowUp') return 'previous';
  if (key === 'Enter' && !shift) return 'select';
}
