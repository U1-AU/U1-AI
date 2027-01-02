import type { McpServerConfig } from '../../../shared/types';
import { Card, Note } from './kit';

export const PUBLIC_BRAIN_SOURCES = [
  { title: 'Software & security', links: [
    { name: 'MDN', url: 'https://developer.mozilla.org/en-US/docs/MDN', description: 'Web platform documentation' },
    { name: 'Python', url: 'https://docs.python.org/3/', description: 'Official language documentation' },
    { name: 'OWASP', url: 'https://owasp.org/projects/top-ten/', description: 'Web application security risks' },
  ] },
  { title: 'Science & research', links: [
    { name: 'Crossref', url: 'https://search.crossref.org/', description: 'Scholarly metadata and identifiers' },
    { name: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/', description: 'Biomedical literature references' },
  ] },
  { title: 'Australia & business', links: [
    { name: 'ABS', url: 'https://www.abs.gov.au/statistics', description: 'Australian official statistics' },
    { name: 'RBA', url: 'https://www.rba.gov.au/statistics/', description: 'Economic and financial statistics' },
    { name: 'ATO', url: 'https://www.ato.gov.au/', description: 'Official Australian tax information' },
  ] },
  { title: 'Health & environment', links: [
    { name: 'healthdirect', url: 'https://www.healthdirect.gov.au/', description: 'Australian public health information' },
    { name: 'Bureau of Meteorology', url: 'https://www.bom.gov.au/weather-and-climate', description: 'Australian weather and climate information' },
  ] },
] as const;

export function BrainSources({ blocked, connections, onOpenConnections }: { blocked: boolean; connections: McpServerConfig[]; onOpenConnections?: () => void }) {
  return (
    <Card title="Optional knowledge sources">
      <Note>Free source directory — links only, not downloaded, indexed or connected to your brain. U1 does not fetch these pages automatically. Some external content or services may charge separately.</Note>
      {blocked && <Note>Outside connections are blocked. Source links are unavailable until you enable outside access.</Note>}
      {PUBLIC_BRAIN_SOURCES.map((group) => (
        <details key={group.title}>
          <summary>{group.title}</summary>
          <ul>{group.links.map((source) => (
            <li key={source.url}>{blocked ? <b>{source.name}</b> : <a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a>} — {source.description}</li>
          ))}</ul>
        </details>
      ))}
      <Note>Connect a database or knowledge service through Connections, where supported. Each connection requires its own setup and permissions. A brain does not authorize any tool or change those permissions.</Note>
      {connections.length > 0 ? <ul>{connections.map((connection) => (
        <li key={connection.id}>{connection.name} — {connection.enabled ? connection.status === 'online' ? 'Last checked online' : connection.status === 'error' ? 'Last check failed' : 'Enabled, not verified' : 'Disabled'}</li>
      ))}</ul> : <Note>No connectors configured.</Note>}
      <button type="button" className="btn" disabled={!onOpenConnections} onClick={onOpenConnections}>Manage authorized connections</button>
    </Card>
  );
}
