import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Scoped Knowledge Graph Store (U1-0258, U1-0267, U1-0268)
//
// Strictly isolated by scope (`global` vs `project:<id>`), requiring provenance
// on every entity and edge, with staleness detection, contradiction detection,
// and bounded BFS neighborhood traversal.
// ---------------------------------------------------------------------------

export type GraphScope = 'global' | `project:${string}`;

const PROJECT_SCOPE_RE = /^project:[a-zA-Z0-9._-]+$/;

export function isValidGraphScope(value: string): value is GraphScope {
  return value === 'global' || PROJECT_SCOPE_RE.test(value);
}

export class KnowledgeGraphError extends Error {
  readonly code: 'INVALID_SCOPE' | 'INVALID_PROVENANCE' | 'CROSS_SCOPE_VIOLATION' | 'NOT_FOUND' | 'VALIDATION_ERROR';

  constructor(
    code: 'INVALID_SCOPE' | 'INVALID_PROVENANCE' | 'CROSS_SCOPE_VIOLATION' | 'NOT_FOUND' | 'VALIDATION_ERROR',
    message: string,
  ) {
    super(message);
    this.name = 'KnowledgeGraphError';
    this.code = code;
  }
}

export interface Provenance {
  sourceUrl?: string;
  docId?: string;
  retrievedAt: number;
  confidence: number;
}

export interface GraphEntity {
  id: string;
  scope: GraphScope;
  type: string;
  label: string;
  properties: Record<string, unknown>;
  provenance: Provenance;
  createdAt: number;
  updatedAt: number;
}

export interface GraphEntityInput {
  id?: string;
  scope: GraphScope;
  type: string;
  label: string;
  properties?: Record<string, unknown>;
  provenance: Provenance;
}

export interface GraphEdge {
  id: string;
  scope: GraphScope;
  subjectId: string;
  predicate: string;
  objectId: string;
  objectValue?: string;
  allowMultiple?: boolean;
  properties: Record<string, unknown>;
  provenance: Provenance;
  createdAt: number;
}

export interface GraphEdgeInput {
  id?: string;
  scope: GraphScope;
  subjectId: string;
  predicate: string;
  objectId: string;
  objectValue?: string;
  allowMultiple?: boolean;
  properties?: Record<string, unknown>;
  provenance: Provenance;
}

export interface StaleNodeReport {
  entity: GraphEntity;
  ageMs: number;
  maxAgeMs: number;
}

export interface GraphContradiction {
  kind: 'edge_object' | 'node_property';
  scope: GraphScope;
  subject: string;
  predicate: string;
  conflictingObjects: Array<{
    value: string;
    recordId: string;
    provenance: Provenance;
  }>;
  summary: string;
}

export interface NeighborhoodResult {
  scope: GraphScope;
  rootId: string;
  found: boolean;
  maxDepth: number;
  nodes: GraphEntity[];
  edges: GraphEdge[];
  depths: Record<string, number>;
}

interface PersistedGraphData {
  entities: GraphEntity[];
  edges: GraphEdge[];
}

function assertValidScope(scope: string): asserts scope is GraphScope {
  if (!isValidGraphScope(scope)) {
    throw new KnowledgeGraphError(
      'INVALID_SCOPE',
      `Invalid graph scope "${scope}". Expected "global" or "project:<id>".`,
    );
  }
}

function validateProvenance(provenance: Provenance): Provenance {
  const sourceUrl = provenance.sourceUrl?.trim();
  const docId = provenance.docId?.trim();
  if (!sourceUrl && !docId) {
    throw new KnowledgeGraphError(
      'INVALID_PROVENANCE',
      'Provenance must include at least one of sourceUrl or docId.',
    );
  }
  if (!Number.isFinite(provenance.retrievedAt)) {
    throw new KnowledgeGraphError('INVALID_PROVENANCE', 'provenance.retrievedAt must be a finite timestamp.');
  }
  if (!Number.isFinite(provenance.confidence) || provenance.confidence < 0 || provenance.confidence > 1) {
    throw new KnowledgeGraphError('INVALID_PROVENANCE', 'provenance.confidence must be between 0 and 1.');
  }
  return {
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(docId ? { docId } : {}),
    retrievedAt: provenance.retrievedAt,
    confidence: provenance.confidence,
  };
}

function scopedKey(scope: GraphScope, id: string): string {
  return `${scope}::${id}`;
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export class KnowledgeGraphStore {
  private readonly entities = new Map<string, GraphEntity>();
  private readonly edges = new Map<string, GraphEdge>();
  private readonly filePath: string | null;

  constructor(options: { filePath?: string } = {}) {
    this.filePath = options.filePath ?? null;
    if (this.filePath) {
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    const raw = fs.readFileSync(this.filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedGraphData>;
    for (const entity of parsed.entities ?? []) {
      if (isValidGraphScope(entity.scope)) {
        this.entities.set(scopedKey(entity.scope, entity.id), cloneValue(entity));
      }
    }
    for (const edge of parsed.edges ?? []) {
      if (isValidGraphScope(edge.scope)) {
        this.edges.set(scopedKey(edge.scope, edge.id), cloneValue(edge));
      }
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    const payload: PersistedGraphData = {
      entities: [...this.entities.values()],
      edges: [...this.edges.values()],
    };
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  private findScopesContainingEntityId(entityId: string): GraphScope[] {
    const scopes: GraphScope[] = [];
    for (const entity of this.entities.values()) {
      if (entity.id === entityId) {
        scopes.push(entity.scope);
      }
    }
    return scopes;
  }

  /**
   * Adds or updates an entity strictly inside its own scope.
   */
  upsertEntity(input: GraphEntityInput, nowMs = Date.now()): GraphEntity {
    assertValidScope(input.scope);
    const type = input.type.trim();
    const label = input.label.trim();
    if (!type) {
      throw new KnowledgeGraphError('VALIDATION_ERROR', 'Entity type must be non-empty.');
    }
    if (!label) {
      throw new KnowledgeGraphError('VALIDATION_ERROR', 'Entity label must be non-empty.');
    }
    const provenance = validateProvenance(input.provenance);
    const id = input.id?.trim() || `ent_${crypto.randomUUID().slice(0, 12)}`;
    const key = scopedKey(input.scope, id);
    const existing = this.entities.get(key);

    const record: GraphEntity = {
      id,
      scope: input.scope,
      type,
      label,
      properties: cloneValue(input.properties ?? {}),
      provenance,
      createdAt: existing ? existing.createdAt : nowMs,
      updatedAt: nowMs,
    };
    this.entities.set(key, record);
    this.persist();
    return cloneValue(record);
  }

  getEntity(scope: GraphScope, entityId: string): GraphEntity | null {
    assertValidScope(scope);
    const found = this.entities.get(scopedKey(scope, entityId));
    return found ? cloneValue(found) : null;
  }

  listEntities(
    scope: GraphScope,
    filter: { type?: string; q?: string } = {},
  ): GraphEntity[] {
    assertValidScope(scope);
    const typeFilter = filter.type?.trim().toLowerCase();
    const queryFilter = filter.q?.trim().toLowerCase();
    const results: GraphEntity[] = [];

    for (const entity of this.entities.values()) {
      if (entity.scope !== scope) continue;
      if (typeFilter && entity.type.toLowerCase() !== typeFilter) continue;
      if (
        queryFilter &&
        !entity.label.toLowerCase().includes(queryFilter) &&
        !entity.id.toLowerCase().includes(queryFilter) &&
        !entity.type.toLowerCase().includes(queryFilter)
      ) {
        continue;
      }
      results.push(cloneValue(entity));
    }

    return results.sort((a, b) => a.id.localeCompare(b.id));
  }

  deleteEntity(scope: GraphScope, entityId: string): boolean {
    assertValidScope(scope);
    const key = scopedKey(scope, entityId);
    if (!this.entities.delete(key)) return false;

    for (const [edgeKey, edge] of this.edges.entries()) {
      if (edge.scope === scope && (edge.subjectId === entityId || edge.objectId === entityId)) {
        this.edges.delete(edgeKey);
      }
    }
    this.persist();
    return true;
  }

  /**
   * Adds a typed directed edge inside `input.scope`. Enforces strict cross-project
   * isolation: both subjectId and objectId must exist in the exact same scope.
   */
  addEdge(input: GraphEdgeInput, nowMs = Date.now()): GraphEdge {
    assertValidScope(input.scope);
    const subjectId = input.subjectId.trim();
    const predicate = input.predicate.trim();
    const objectId = input.objectId.trim();
    if (!subjectId || !predicate || !objectId) {
      throw new KnowledgeGraphError(
        'VALIDATION_ERROR',
        'Edge subjectId, predicate, and objectId must all be non-empty.',
      );
    }

    const provenance = validateProvenance(input.provenance);
    const subject = this.entities.get(scopedKey(input.scope, subjectId));
    if (!subject) {
      const otherScopes = this.findScopesContainingEntityId(subjectId).filter((s) => s !== input.scope);
      if (otherScopes.length > 0) {
        throw new KnowledgeGraphError(
          'CROSS_SCOPE_VIOLATION',
          `Subject entity "${subjectId}" does not belong to scope "${input.scope}". Cross-scope edges are forbidden.`,
        );
      }
      throw new KnowledgeGraphError(
        'NOT_FOUND',
        `Subject entity "${subjectId}" not found in scope "${input.scope}".`,
      );
    }

    const objectEntity = this.entities.get(scopedKey(input.scope, objectId));
    if (!objectEntity) {
      const otherScopes = this.findScopesContainingEntityId(objectId).filter((s) => s !== input.scope);
      if (otherScopes.length > 0) {
        throw new KnowledgeGraphError(
          'CROSS_SCOPE_VIOLATION',
          `Object entity "${objectId}" does not belong to scope "${input.scope}". Cross-scope edges are forbidden.`,
        );
      }
      throw new KnowledgeGraphError(
        'NOT_FOUND',
        `Object entity "${objectId}" not found in scope "${input.scope}".`,
      );
    }

    const id = input.id?.trim() || `edge_${crypto.randomUUID().slice(0, 12)}`;
    const edge: GraphEdge = {
      id,
      scope: input.scope,
      subjectId,
      predicate,
      objectId,
      ...(input.objectValue !== undefined ? { objectValue: input.objectValue } : {}),
      ...(input.allowMultiple !== undefined ? { allowMultiple: input.allowMultiple } : {}),
      properties: cloneValue(input.properties ?? {}),
      provenance,
      createdAt: nowMs,
    };
    this.edges.set(scopedKey(input.scope, id), edge);
    this.persist();
    return cloneValue(edge);
  }

  listEdges(
    scope: GraphScope,
    filter: { subjectId?: string; predicate?: string; objectId?: string } = {},
  ): GraphEdge[] {
    assertValidScope(scope);
    const results: GraphEdge[] = [];
    const predLower = filter.predicate?.trim().toLowerCase();

    for (const edge of this.edges.values()) {
      if (edge.scope !== scope) continue;
      if (filter.subjectId && edge.subjectId !== filter.subjectId) continue;
      if (filter.objectId && edge.objectId !== filter.objectId) continue;
      if (predLower && edge.predicate.toLowerCase() !== predLower) continue;
      results.push(cloneValue(edge));
    }

    return results.sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Returns entities whose provenance `retrievedAt` is older than `maxAgeMs`
   * relative to `nowMs`. Optionally restricted to a single scope.
   */
  findStaleNodes(maxAgeMs: number, nowMs = Date.now(), scope?: GraphScope): StaleNodeReport[] {
    if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
      throw new KnowledgeGraphError('VALIDATION_ERROR', 'maxAgeMs must be a non-negative finite number.');
    }
    if (!Number.isFinite(nowMs)) {
      throw new KnowledgeGraphError('VALIDATION_ERROR', 'nowMs must be a finite timestamp.');
    }
    if (scope !== undefined) {
      assertValidScope(scope);
    }

    const stale: StaleNodeReport[] = [];
    for (const entity of this.entities.values()) {
      if (scope !== undefined && entity.scope !== scope) continue;
      const ageMs = nowMs - entity.provenance.retrievedAt;
      if (ageMs > maxAgeMs) {
        stale.push({
          entity: cloneValue(entity),
          ageMs,
          maxAgeMs,
        });
      }
    }

    return stale.sort((a, b) => b.ageMs - a.ageMs || a.entity.id.localeCompare(b.entity.id));
  }

  /**
   * Detects contradictions inside a single scope:
   *  - Edges sharing `(subjectId, normalized predicate)` with conflicting objects
   *    (unless every edge in the group explicitly sets `allowMultiple: true`).
   *  - Separate entities sharing `(normalized type, normalized label)` with
   *    conflicting values for the same property key.
   */
  findContradictions(scope: GraphScope): GraphContradiction[] {
    assertValidScope(scope);
    const contradictions: GraphContradiction[] = [];

    // 1. Edge contradictions: same subject + predicate, differing objectId/objectValue
    const edgeGroups = new Map<string, GraphEdge[]>();
    for (const edge of this.edges.values()) {
      if (edge.scope !== scope) continue;
      const groupKey = `${edge.subjectId}\u0000${edge.predicate.toLowerCase()}`;
      const list = edgeGroups.get(groupKey) ?? [];
      list.push(edge);
      edgeGroups.set(groupKey, list);
    }

    for (const group of edgeGroups.values()) {
      if (group.length < 2) continue;
      if (group.every((e) => e.allowMultiple === true)) continue;

      const byObject = new Map<string, GraphEdge>();
      for (const edge of group) {
        const objRep = edge.objectValue !== undefined ? `${edge.objectId}:${edge.objectValue}` : edge.objectId;
        if (!byObject.has(objRep)) {
          byObject.set(objRep, edge);
        }
      }
      if (byObject.size > 1) {
        const first = group[0];
        const conflictingObjects = [...byObject.entries()].map(([value, edge]) => ({
          value,
          recordId: edge.id,
          provenance: cloneValue(edge.provenance),
        }));
        contradictions.push({
          kind: 'edge_object',
          scope,
          subject: first.subjectId,
          predicate: first.predicate,
          conflictingObjects,
          summary: `Subject "${first.subjectId}" has conflicting "${first.predicate}" objects: ${conflictingObjects.map((o) => o.value).join(', ')}.`,
        });
      }
    }

    // 2. Node property contradictions: same (type, label) across distinct nodes with differing property value
    const nodeGroups = new Map<string, GraphEntity[]>();
    for (const entity of this.entities.values()) {
      if (entity.scope !== scope) continue;
      const groupKey = `${entity.type.toLowerCase()}\u0000${entity.label.toLowerCase()}`;
      const list = nodeGroups.get(groupKey) ?? [];
      list.push(entity);
      nodeGroups.set(groupKey, list);
    }

    for (const group of nodeGroups.values()) {
      if (group.length < 2) continue;
      const propKeys = new Set<string>();
      for (const entity of group) {
        for (const k of Object.keys(entity.properties)) {
          propKeys.add(k);
        }
      }
      for (const propKey of [...propKeys].sort()) {
        const byValue = new Map<string, GraphEntity>();
        for (const entity of group) {
          if (!(propKey in entity.properties)) continue;
          const serialized = stableStringify(entity.properties[propKey]);
          if (!byValue.has(serialized)) {
            byValue.set(serialized, entity);
          }
        }
        if (byValue.size > 1) {
          const first = group[0];
          const conflictingObjects = [...byValue.entries()].map(([value, entity]) => ({
            value,
            recordId: entity.id,
            provenance: cloneValue(entity.provenance),
          }));
          contradictions.push({
            kind: 'node_property',
            scope,
            subject: `${first.type}:${first.label}`,
            predicate: propKey,
            conflictingObjects,
            summary: `Entities matching "${first.type}:${first.label}" have conflicting "${propKey}" values.`,
          });
        }
      }
    }

    return contradictions;
  }

  /**
   * Scoped BFS traversal starting at `entityId` up to `maxDepth` hops.
   * Traverses both outgoing and incoming edges strictly within `scope`.
   */
  queryNeighborhood(scope: GraphScope, entityId: string, maxDepth = 2): NeighborhoodResult {
    assertValidScope(scope);
    if (!Number.isInteger(maxDepth) || maxDepth < 0) {
      throw new KnowledgeGraphError('VALIDATION_ERROR', 'maxDepth must be a non-negative integer.');
    }

    const root = this.entities.get(scopedKey(scope, entityId));
    if (!root) {
      return {
        scope,
        rootId: entityId,
        found: false,
        maxDepth,
        nodes: [],
        edges: [],
        depths: {},
      };
    }

    const scopedEdges: GraphEdge[] = [];
    const adjacency = new Map<string, Array<{ neighborId: string; edge: GraphEdge }>>();
    for (const edge of this.edges.values()) {
      if (edge.scope !== scope) continue;
      scopedEdges.push(edge);
      const outList = adjacency.get(edge.subjectId) ?? [];
      outList.push({ neighborId: edge.objectId, edge });
      adjacency.set(edge.subjectId, outList);

      const inList = adjacency.get(edge.objectId) ?? [];
      inList.push({ neighborId: edge.subjectId, edge });
      adjacency.set(edge.objectId, inList);
    }

    const depths: Record<string, number> = { [entityId]: 0 };
    const queue: Array<{ id: string; depth: number }> = [{ id: entityId, depth: 0 }];
    const visitedNodes = new Set<string>([entityId]);
    const collectedEdges = new Map<string, GraphEdge>();

    while (queue.length > 0) {
      const current = queue.shift()!;
      const neighbors = adjacency.get(current.id) ?? [];

      for (const { neighborId, edge } of neighbors) {
        if (current.depth < maxDepth) {
          collectedEdges.set(edge.id, edge);
          if (!visitedNodes.has(neighborId) && this.entities.has(scopedKey(scope, neighborId))) {
            visitedNodes.add(neighborId);
            depths[neighborId] = current.depth + 1;
            queue.push({ id: neighborId, depth: current.depth + 1 });
          }
        } else if (visitedNodes.has(neighborId)) {
          collectedEdges.set(edge.id, edge);
        }
      }
    }

    const nodes = [...visitedNodes]
      .map((id) => this.entities.get(scopedKey(scope, id)))
      .filter((entity): entity is GraphEntity => entity !== undefined)
      .sort((a, b) => depths[a.id] - depths[b.id] || a.id.localeCompare(b.id))
      .map((entity) => cloneValue(entity));

    const edges = [...collectedEdges.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((edge) => cloneValue(edge));

    return {
      scope,
      rootId: entityId,
      found: true,
      maxDepth,
      nodes,
      edges,
      depths,
    };
  }
}

export const knowledgeGraphStore = new KnowledgeGraphStore();
