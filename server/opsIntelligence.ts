import crypto from 'node:crypto';
import { redactSensitiveText } from './trustCenter.js';
import type { WorkflowDefinition } from './workflowEngine.js';

// ---------------------------------------------------------------------------
// 1. Smart Clipboard with DLP Secret Redaction & TTL (U1-0260)
// ---------------------------------------------------------------------------

export interface ClipboardItem {
  id: string;
  content: string;
  contentType: 'text' | 'code' | 'url' | 'json';
  redactedSecretsCount: number;
  pinned: boolean;
  createdAt: number;
  expiresAt: number | null;
}

export class SmartClipboardStore {
  private readonly items: ClipboardItem[] = [];

  constructor(private readonly maxItems = 100, private readonly defaultTtlMs = 24 * 60 * 60 * 1000) {}

  add(
    rawContent: string,
    options: { contentType?: ClipboardItem['contentType']; pinned?: boolean; ttlMs?: number; nowMs?: number } = {},
  ): ClipboardItem {
    const now = options.nowMs ?? Date.now();
    this.prune(now);
    const { redactedPreview, findings } = redactSensitiveText(rawContent);
    const pinned = Boolean(options.pinned);
    const ttl = options.ttlMs ?? this.defaultTtlMs;
    const item: ClipboardItem = {
      id: crypto.randomUUID(),
      content: redactedPreview,
      contentType: options.contentType ?? 'text',
      redactedSecretsCount: findings.length,
      pinned,
      createdAt: now,
      expiresAt: pinned ? null : now + Math.max(1_000, ttl),
    };
    this.items.unshift(item);
    while (this.items.length > this.maxItems) {
      const idx = this.items.findLastIndex((i) => !i.pinned);
      if (idx >= 0) this.items.splice(idx, 1);
      else break;
    }
    return { ...item };
  }

  list(query?: string, nowMs = Date.now()): ClipboardItem[] {
    this.prune(nowMs);
    const q = query?.trim().toLowerCase();
    const filtered = q ? this.items.filter((i) => i.content.toLowerCase().includes(q)) : this.items;
    return filtered.map((i) => ({ ...i }));
  }

  prune(nowMs = Date.now()): number {
    let removed = 0;
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const exp = this.items[i].expiresAt;
      if (exp !== null && exp <= nowMs) {
        this.items.splice(i, 1);
        removed += 1;
      }
    }
    return removed;
  }
}

// ---------------------------------------------------------------------------
// 2. Digital Twin (User-Approved Preference Model) & Digital Concierge (U1-0259, U1-0582)
// ---------------------------------------------------------------------------

export interface ApprovedHabitFact {
  id: string;
  domain: 'schedule' | 'communication' | 'coding' | 'finance' | 'general';
  statement: string;
  approvedByUser: boolean;
  confidence: number;
  updatedAt: string;
}

export class DigitalTwinStore {
  private readonly facts = new Map<string, ApprovedHabitFact>();

  upsert(input: {
    domain: ApprovedHabitFact['domain'];
    statement: string;
    approvedByUser: boolean;
    confidence?: number;
  }): ApprovedHabitFact {
    if (!input.approvedByUser) {
      throw new Error('Digital Twin facts require explicit user approval before persistence.');
    }
    const clean = redactSensitiveText(input.statement.trim()).redactedPreview;
    if (!clean) throw new Error('Fact statement is required.');
    const fact: ApprovedHabitFact = {
      id: crypto.randomUUID(),
      domain: input.domain,
      statement: clean,
      approvedByUser: true,
      confidence: Math.max(0, Math.min(1, input.confidence ?? 1)),
      updatedAt: new Date().toISOString(),
    };
    this.facts.set(fact.id, fact);
    return { ...fact };
  }

  list(domain?: ApprovedHabitFact['domain']): ApprovedHabitFact[] {
    const all = Array.from(this.facts.values());
    return (domain ? all.filter((f) => f.domain === domain) : all).map((f) => ({ ...f }));
  }

  remove(id: string): boolean {
    return this.facts.delete(id);
  }
}

// ---------------------------------------------------------------------------
// 3. Universal Command Registry (U1-0261)
// ---------------------------------------------------------------------------

export interface UniversalCommandEntry {
  id: string;
  title: string;
  category: string;
  keywords: string[];
  requiresApproval: boolean;
  localOnlySafe: boolean;
}

export class UniversalCommandRegistry {
  private readonly commands = new Map<string, UniversalCommandEntry>();

  register(cmd: UniversalCommandEntry): void {
    if (!cmd.id.trim() || !cmd.title.trim()) throw new Error('Command id and title are required.');
    this.commands.set(cmd.id, { ...cmd, keywords: [...cmd.keywords] });
  }

  search(query: string, options: { localOnly?: boolean } = {}): UniversalCommandEntry[] {
    const q = query.trim().toLowerCase();
    return Array.from(this.commands.values())
      .filter((cmd) => (options.localOnly ? cmd.localOnlySafe : true))
      .filter((cmd) => {
        if (!q) return true;
        const hay = `${cmd.title} ${cmd.category} ${cmd.keywords.join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }
}

// ---------------------------------------------------------------------------
// 4. Deterministic What-If Scenario Simulator & Opportunity Scorer (U1-0263, U1-0264)
// ---------------------------------------------------------------------------

export interface ScenarioInput {
  name: string;
  initialValue: number;
  monthlyContribution: number;
  annualGrowthRate: number;
  annualVolatility: number;
  months: number;
}

export interface ScenarioProjection {
  name: string;
  months: number;
  baseCaseFinal: number;
  conservativeFinal: number;
  optimisticFinal: number;
  totalContributed: number;
  disclaimer: string;
}

export function runDeterministicScenario(input: ScenarioInput): ScenarioProjection {
  if (input.months < 1 || input.months > 600) {
    throw new Error('Scenario horizon must be between 1 and 600 months.');
  }
  const project = (annualRate: number): number => {
    const monthlyRate = annualRate / 12;
    let value = input.initialValue;
    for (let m = 0; m < input.months; m += 1) {
      value = value * (1 + monthlyRate) + input.monthlyContribution;
    }
    return Number(value.toFixed(2));
  };
  return {
    name: input.name.trim() || 'Scenario',
    months: input.months,
    baseCaseFinal: project(input.annualGrowthRate),
    conservativeFinal: project(input.annualGrowthRate - Math.abs(input.annualVolatility)),
    optimisticFinal: project(input.annualGrowthRate + Math.abs(input.annualVolatility)),
    totalContributed: Number((input.initialValue + input.monthlyContribution * input.months).toFixed(2)),
    disclaimer: 'Deterministic mathematical projection only — not financial or investment advice.',
  };
}

export interface OpportunityCandidate {
  id: string;
  title: string;
  impact: number; // 1..10
  effort: number; // 1..10
  confidence: number; // 0..1
  risk: number; // 1..10
}

export function rankOpportunities(candidates: OpportunityCandidate[]): Array<OpportunityCandidate & { score: number }> {
  return candidates
    .map((c) => {
      const impact = Math.max(1, Math.min(10, c.impact));
      const effort = Math.max(1, Math.min(10, c.effort));
      const confidence = Math.max(0, Math.min(1, c.confidence));
      const risk = Math.max(1, Math.min(10, c.risk));
      const score = Number(((impact * confidence * 10) / (effort + risk * 0.5)).toFixed(3));
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------
// 5. Workflow Recorder -> Exports WorkflowDefinition (U1-0266)
// ---------------------------------------------------------------------------

export interface RecordedActionStep {
  label: string;
  kind: 'transform' | 'side_effect' | 'notify';
  requiresApproval?: boolean;
  config?: Record<string, unknown>;
}

export function compileRecordedWorkflow(name: string, steps: RecordedActionStep[]): WorkflowDefinition {
  if (!steps.length) throw new Error('At least one recorded step is required.');
  const nodes: WorkflowDefinition['nodes'] = [
    { id: 'trigger', type: 'trigger', label: 'Recorded Trigger' },
  ];
  const edges: WorkflowDefinition['edges'] = [];
  let prev = 'trigger';

  steps.forEach((step, idx) => {
    const needsGate = step.kind === 'side_effect' || step.requiresApproval;
    if (needsGate) {
      const gateId = `gate_${idx + 1}`;
      nodes.push({ id: gateId, type: 'approval_gate', label: `Approve: ${step.label}` });
      edges.push({ from: prev, to: gateId });
      prev = gateId;
    }
    const stepId = `step_${idx + 1}`;
    nodes.push({
      id: stepId,
      type: step.kind === 'side_effect' ? 'side_effect' : 'transform',
      label: step.label,
      config: step.config,
    });
    edges.push({ from: prev, to: stepId });
    prev = stepId;
  });

  return {
    id: crypto.randomUUID(),
    name: name.trim() || 'Recorded Workflow',
    nodes,
    edges,
  };
}

// ---------------------------------------------------------------------------
// 6. Collaboration Rooms, Meeting Action Extractor & Presentation Outliner (U1-0269, U1-0335..0337)
// ---------------------------------------------------------------------------

export interface RoomMessage {
  id: string;
  authorId: string;
  authorRole: 'human' | 'agent';
  content: string;
  createdAt: string;
}

export interface CollaborationRoom {
  id: string;
  name: string;
  members: string[];
  messages: RoomMessage[];
  createdAt: string;
}

export class CollaborationRoomStore {
  private readonly rooms = new Map<string, CollaborationRoom>();

  createRoom(name: string, members: string[]): CollaborationRoom {
    const cleanName = name.trim();
    const cleanMembers = Array.from(new Set(members.map((m) => m.trim()).filter(Boolean)));
    if (!cleanName || cleanMembers.length === 0) {
      throw new Error('Room name and at least one member are required.');
    }
    const room: CollaborationRoom = {
      id: crypto.randomUUID(),
      name: cleanName,
      members: cleanMembers,
      messages: [],
      createdAt: new Date().toISOString(),
    };
    this.rooms.set(room.id, room);
    return { ...room, members: [...room.members], messages: [] };
  }

  post(roomId: string, authorId: string, authorRole: 'human' | 'agent', rawContent: string): RoomMessage {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error(`Room not found: ${roomId}`);
    if (!room.members.includes(authorId)) {
      throw new Error(`Author "${authorId}" is not an authorized member of room "${room.name}".`);
    }
    const safeContent = redactSensitiveText(rawContent.trim()).redactedPreview;
    if (!safeContent) throw new Error('Message content is required.');
    const msg: RoomMessage = {
      id: crypto.randomUUID(),
      authorId,
      authorRole,
      content: safeContent,
      createdAt: new Date().toISOString(),
    };
    room.messages.push(msg);
    return { ...msg };
  }

  get(roomId: string): CollaborationRoom | undefined {
    const r = this.rooms.get(roomId);
    return r ? { ...r, members: [...r.members], messages: r.messages.map((m) => ({ ...m })) } : undefined;
  }
}

export interface ExtractedActionItem {
  owner: string;
  task: string;
  dueHint?: string;
}

export function extractMeetingActions(transcript: string): ExtractedActionItem[] {
  const actions: ExtractedActionItem[] = [];
  const lines = transcript.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    const m = line.match(/^(?:[-*]\s*)?(?:ACTION|TODO|FOLLOW-UP)\s*(?:\(([^)]+)\))?\s*:\s*(.+)$/i);
    if (!m) continue;
    const owner = (m[1] ?? 'unassigned').trim();
    const body = m[2].trim();
    const dueMatch = body.match(/\b(?:by|due)\s+([A-Za-z0-9 ,/-]{3,30})$/i);
    actions.push({
      owner,
      task: body,
      dueHint: dueMatch?.[1]?.trim(),
    });
  }
  return actions;
}

export interface SlideOutline {
  slideNumber: number;
  title: string;
  bullets: string[];
}

export function buildPresentationOutline(title: string, sections: Array<{ heading: string; points: string[] }>): SlideOutline[] {
  const slides: SlideOutline[] = [
    { slideNumber: 1, title: title.trim() || 'Presentation', bullets: [`Sections: ${sections.length}`] },
  ];
  sections.forEach((sec, idx) => {
    slides.push({
      slideNumber: idx + 2,
      title: sec.heading.trim() || `Section ${idx + 1}`,
      bullets: sec.points.map((p) => p.trim()).filter(Boolean).slice(0, 6),
    });
  });
  return slides;
}

// ---------------------------------------------------------------------------
// 7. Defect Intelligence, Negotiation BATNA Matrix & Benchmark Harness (U1-0274, U1-0293, U1-0583, U1-0594)
// ---------------------------------------------------------------------------

export interface DefectEvent {
  component: string;
  errorCode: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  message: string;
}

export function clusterDefects(events: DefectEvent[]): Array<{
  signature: string;
  component: string;
  errorCode: string;
  count: number;
  highestSeverity: DefectEvent['severity'];
}> {
  const rank: Record<DefectEvent['severity'], number> = { low: 0, medium: 1, high: 2, critical: 3 };
  const map = new Map<string, { component: string; errorCode: string; count: number; highestSeverity: DefectEvent['severity'] }>();
  for (const e of events) {
    const sig = `${e.component}::${e.errorCode}`;
    const prev = map.get(sig);
    if (!prev) {
      map.set(sig, { component: e.component, errorCode: e.errorCode, count: 1, highestSeverity: e.severity });
    } else {
      prev.count += 1;
      if (rank[e.severity] > rank[prev.highestSeverity]) prev.highestSeverity = e.severity;
    }
  }
  return Array.from(map.entries())
    .map(([signature, val]) => ({ signature, ...val }))
    .sort((a, b) => rank[b.highestSeverity] - rank[a.highestSeverity] || b.count - a.count);
}

export interface NegotiationPlanInput {
  targetPrice: number;
  reservationPrice: number;
  counterpartyOpening: number;
  role: 'buyer' | 'seller';
}

export interface NegotiationAnalysis {
  role: 'buyer' | 'seller';
  zopaExists: boolean;
  recommendedCounter: number;
  walkAwayThreshold: number;
  concessionSteps: number[];
}

export function evaluateNegotiationMatrix(input: NegotiationPlanInput): NegotiationAnalysis {
  const { targetPrice, reservationPrice, counterpartyOpening, role } = input;
  const zopaExists =
    role === 'buyer' ? counterpartyOpening <= reservationPrice : counterpartyOpening >= reservationPrice;
  const mid = (targetPrice + counterpartyOpening) / 2;
  const recommendedCounter =
    role === 'buyer'
      ? Number(Math.min(reservationPrice, Math.max(targetPrice, mid)).toFixed(2))
      : Number(Math.max(reservationPrice, Math.min(targetPrice, mid)).toFixed(2));
  const step1 = Number((targetPrice + (reservationPrice - targetPrice) * 0.35).toFixed(2));
  const step2 = Number((targetPrice + (reservationPrice - targetPrice) * 0.7).toFixed(2));
  return {
    role,
    zopaExists,
    recommendedCounter,
    walkAwayThreshold: reservationPrice,
    concessionSteps: [targetPrice, step1, step2, reservationPrice],
  };
}

export const defaultSmartClipboard = new SmartClipboardStore();
export const defaultDigitalTwin = new DigitalTwinStore();
export const defaultCommandRegistry = new UniversalCommandRegistry();
export const defaultCollaborationRooms = new CollaborationRoomStore();
