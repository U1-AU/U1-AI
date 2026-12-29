import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Scoped Personal & Business Ops Tracker (U1-0400..U1-0409)
//
// Starts completely empty — never inserts placeholder or sample entries.
// ---------------------------------------------------------------------------

export type OpsScope = 'global' | `project:${string}`;

const PROJECT_SCOPE_RE = /^project:[a-zA-Z0-9._-]+$/;
const MS_PER_DAY = 86_400_000;

export function isValidOpsScope(value: string): value is OpsScope {
  return value === 'global' || PROJECT_SCOPE_RE.test(value);
}

export type PersonalOpsKind = 'cashflow' | 'expiry' | 'decision' | 'action';

export interface CashflowEntry {
  id: string;
  scope: OpsScope;
  kind: 'cashflow';
  direction: 'income' | 'expense';
  amount: number;
  currency: string;
  category: string;
  description: string;
  occurredAt: number;
  recurring: boolean;
  createdAt: number;
}

export interface ExpiryItem {
  id: string;
  scope: OpsScope;
  kind: 'expiry';
  category: 'document' | 'subscription' | 'warranty' | 'medication' | 'other';
  title: string;
  expiresAt: number;
  alertDaysBefore: number;
  notes?: string;
  resolved: boolean;
  createdAt: number;
}

export interface DecisionLogEntry {
  id: string;
  scope: OpsScope;
  kind: 'decision';
  title: string;
  rationale: string;
  alternatives: string[];
  status: 'pending_review' | 'active' | 'superseded' | 'reversed';
  decidedAt: number;
  reviewDate: number | null;
  createdAt: number;
}

export interface ActionItem {
  id: string;
  scope: OpsScope;
  kind: 'action';
  title: string;
  owner: string;
  dueAt: number | null;
  status: 'open' | 'done' | 'cancelled';
  source?: string;
  notes?: string;
  createdAt: number;
}

export type PersonalOpsItem = CashflowEntry | ExpiryItem | DecisionLogEntry | ActionItem;

export type PersonalOpsItemInput =
  | {
      id?: string;
      scope: OpsScope;
      kind: 'cashflow';
      direction: 'income' | 'expense';
      amount: number;
      currency?: string;
      category: string;
      description: string;
      occurredAt: number;
      recurring?: boolean;
    }
  | {
      id?: string;
      scope: OpsScope;
      kind: 'expiry';
      category: 'document' | 'subscription' | 'warranty' | 'medication' | 'other';
      title: string;
      expiresAt: number;
      alertDaysBefore?: number;
      notes?: string;
      resolved?: boolean;
    }
  | {
      id?: string;
      scope: OpsScope;
      kind: 'decision';
      title: string;
      rationale: string;
      alternatives?: string[];
      status?: 'pending_review' | 'active' | 'superseded' | 'reversed';
      decidedAt?: number;
      reviewDate?: number | null;
    }
  | {
      id?: string;
      scope: OpsScope;
      kind: 'action';
      title: string;
      owner: string;
      dueAt?: number | null;
      status?: 'open' | 'done' | 'cancelled';
      source?: string;
      notes?: string;
    };

export interface CashflowCurrencySummary {
  income: number;
  expense: number;
  netBalance: number;
  burnLast30Days: number;
  recurringMonthlyExpense: number;
  entryCount: number;
}

export interface CashflowSummary {
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  burnLast30Days: number;
  recurringMonthlyExpense: number;
  entryCount: number;
  byCurrency: Record<string, CashflowCurrencySummary>;
}

export interface ExpiryAlert {
  item: ExpiryItem;
  daysUntilExpiry: number;
  overdue: boolean;
}

export interface MorningBriefing {
  scope: OpsScope;
  generatedAt: number;
  empty: boolean;
  windowDays: number;
  overdueActions: ActionItem[];
  upcomingActions: ActionItem[];
  expiredItems: ExpiryAlert[];
  upcomingExpiries: ExpiryAlert[];
  pendingDecisions: DecisionLogEntry[];
  cashflow: CashflowSummary;
  summaryText: string;
}

interface PersistedOpsData {
  items: PersonalOpsItem[];
}

function roundMoney(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function assertValidScope(scope: string): asserts scope is OpsScope {
  if (!isValidOpsScope(scope)) {
    throw new Error(`Invalid ops scope "${scope}". Expected "global" or "project:<id>".`);
  }
}

export class PersonalOpsStore {
  private readonly items = new Map<string, PersonalOpsItem>();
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
    const parsed = JSON.parse(raw) as Partial<PersistedOpsData>;
    for (const item of parsed.items ?? []) {
      if (isValidOpsScope(item.scope)) {
        this.items.set(`${item.scope}::${item.id}`, structuredClone(item));
      }
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    const payload: PersistedOpsData = { items: [...this.items.values()] };
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  addItem(input: PersonalOpsItemInput, nowMs = Date.now()): PersonalOpsItem {
    assertValidScope(input.scope);
    const id = input.id?.trim() || `${input.kind}_${crypto.randomUUID().slice(0, 12)}`;
    let record: PersonalOpsItem;

    if (input.kind === 'cashflow') {
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        throw new Error('Cashflow amount must be a positive finite number.');
      }
      if (!Number.isFinite(input.occurredAt)) {
        throw new Error('Cashflow occurredAt must be a finite timestamp.');
      }
      record = {
        id,
        scope: input.scope,
        kind: 'cashflow',
        direction: input.direction,
        amount: roundMoney(input.amount),
        currency: (input.currency?.trim() || 'AUD').toUpperCase(),
        category: input.category.trim(),
        description: input.description.trim(),
        occurredAt: input.occurredAt,
        recurring: input.recurring === true,
        createdAt: nowMs,
      };
    } else if (input.kind === 'expiry') {
      if (!Number.isFinite(input.expiresAt)) {
        throw new Error('Expiry expiresAt must be a finite timestamp.');
      }
      const alertDaysBefore = input.alertDaysBefore ?? 30;
      if (!Number.isFinite(alertDaysBefore) || alertDaysBefore < 0) {
        throw new Error('Expiry alertDaysBefore must be non-negative.');
      }
      record = {
        id,
        scope: input.scope,
        kind: 'expiry',
        category: input.category,
        title: input.title.trim(),
        expiresAt: input.expiresAt,
        alertDaysBefore,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        resolved: input.resolved === true,
        createdAt: nowMs,
      };
    } else if (input.kind === 'decision') {
      const decidedAt = input.decidedAt ?? nowMs;
      const reviewDate = input.reviewDate ?? null;
      if (!Number.isFinite(decidedAt)) {
        throw new Error('Decision decidedAt must be a finite timestamp.');
      }
      if (reviewDate !== null && !Number.isFinite(reviewDate)) {
        throw new Error('Decision reviewDate must be a finite timestamp or null.');
      }
      record = {
        id,
        scope: input.scope,
        kind: 'decision',
        title: input.title.trim(),
        rationale: input.rationale.trim(),
        alternatives: (input.alternatives ?? []).map((a) => a.trim()).filter(Boolean),
        status: input.status ?? (reviewDate !== null ? 'pending_review' : 'active'),
        decidedAt,
        reviewDate,
        createdAt: nowMs,
      };
    } else {
      const dueAt = input.dueAt ?? null;
      if (dueAt !== null && !Number.isFinite(dueAt)) {
        throw new Error('Action item dueAt must be a finite timestamp or null.');
      }
      record = {
        id,
        scope: input.scope,
        kind: 'action',
        title: input.title.trim(),
        owner: input.owner.trim(),
        dueAt,
        status: input.status ?? 'open',
        ...(input.source !== undefined ? { source: input.source } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        createdAt: nowMs,
      };
    }

    this.items.set(`${record.scope}::${record.id}`, record);
    this.persist();
    return structuredClone(record);
  }

  get cashflowEntries(): CashflowEntry[] {
    return [...this.items.values()]
      .filter((item): item is CashflowEntry => item.kind === 'cashflow')
      .map((item) => structuredClone(item));
  }

  get expiryItems(): ExpiryItem[] {
    return [...this.items.values()]
      .filter((item): item is ExpiryItem => item.kind === 'expiry')
      .map((item) => structuredClone(item));
  }

  get decisionLog(): DecisionLogEntry[] {
    return [...this.items.values()]
      .filter((item): item is DecisionLogEntry => item.kind === 'decision')
      .map((item) => structuredClone(item));
  }

  get actionItems(): ActionItem[] {
    return [...this.items.values()]
      .filter((item): item is ActionItem => item.kind === 'action')
      .map((item) => structuredClone(item));
  }

  listItems(
    scope: OpsScope,
    filter: { kind?: PersonalOpsKind; status?: string } = {},
  ): PersonalOpsItem[] {
    assertValidScope(scope);
    const out: PersonalOpsItem[] = [];
    for (const item of this.items.values()) {
      if (item.scope !== scope) continue;
      if (filter.kind && item.kind !== filter.kind) continue;
      if (filter.status) {
        if (item.kind === 'action' || item.kind === 'decision') {
          if (item.status !== filter.status) continue;
        } else {
          continue;
        }
      }
      out.push(structuredClone(item));
    }
    return out.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  getCashflowSummary(scope: OpsScope, nowMs = Date.now()): CashflowSummary {
    assertValidScope(scope);
    const thirtyDaysAgo = nowMs - 30 * MS_PER_DAY;
    const byCurrency: Record<string, CashflowCurrencySummary> = {};
    let totalIncome = 0;
    let totalExpense = 0;
    let burnLast30Days = 0;
    let recurringMonthlyExpense = 0;
    let entryCount = 0;

    for (const item of this.items.values()) {
      if (item.scope !== scope || item.kind !== 'cashflow') continue;
      entryCount += 1;
      const cur = (byCurrency[item.currency] ??= {
        income: 0,
        expense: 0,
        netBalance: 0,
        burnLast30Days: 0,
        recurringMonthlyExpense: 0,
        entryCount: 0,
      });
      cur.entryCount += 1;

      if (item.direction === 'income') {
        totalIncome += item.amount;
        cur.income += item.amount;
      } else {
        totalExpense += item.amount;
        cur.expense += item.amount;
        if (item.occurredAt >= thirtyDaysAgo && item.occurredAt <= nowMs) {
          burnLast30Days += item.amount;
          cur.burnLast30Days += item.amount;
        }
        if (item.recurring) {
          recurringMonthlyExpense += item.amount;
          cur.recurringMonthlyExpense += item.amount;
        }
      }
    }

    for (const cur of Object.values(byCurrency)) {
      cur.income = roundMoney(cur.income);
      cur.expense = roundMoney(cur.expense);
      cur.netBalance = roundMoney(cur.income - cur.expense);
      cur.burnLast30Days = roundMoney(cur.burnLast30Days);
      cur.recurringMonthlyExpense = roundMoney(cur.recurringMonthlyExpense);
    }

    return {
      totalIncome: roundMoney(totalIncome),
      totalExpense: roundMoney(totalExpense),
      netBalance: roundMoney(totalIncome - totalExpense),
      burnLast30Days: roundMoney(burnLast30Days),
      recurringMonthlyExpense: roundMoney(recurringMonthlyExpense),
      entryCount,
      byCurrency,
    };
  }

  getUpcomingExpiries(scope: OpsScope, withinDays = 30, nowMs = Date.now()): ExpiryAlert[] {
    assertValidScope(scope);
    const alerts: ExpiryAlert[] = [];
    for (const item of this.items.values()) {
      if (item.scope !== scope || item.kind !== 'expiry' || item.resolved) continue;
      const daysUntilExpiry = (item.expiresAt - nowMs) / MS_PER_DAY;
      const threshold = Math.max(withinDays, item.alertDaysBefore);
      if (daysUntilExpiry <= threshold) {
        alerts.push({
          item: structuredClone(item),
          daysUntilExpiry: Math.round(daysUntilExpiry * 10) / 10,
          overdue: item.expiresAt < nowMs,
        });
      }
    }
    return alerts.sort((a, b) => a.item.expiresAt - b.item.expiresAt);
  }

  /**
   * Compiles a real-data-only morning briefing for the specified scope.
   * Contains zero placeholder or sample entries when the store is empty.
   */
  buildMorningBriefing(
    nowMs = Date.now(),
    scope: OpsScope = 'global',
    options: { upcomingWindowDays?: number } = {},
  ): MorningBriefing {
    assertValidScope(scope);
    if (!Number.isFinite(nowMs)) {
      throw new Error('nowMs must be a finite timestamp.');
    }
    const windowDays = options.upcomingWindowDays ?? 30;
    const windowEnd = nowMs + windowDays * MS_PER_DAY;

    const scopedItems = this.listItems(scope);
    const overdueActions: ActionItem[] = [];
    const upcomingActions: ActionItem[] = [];
    const pendingDecisions: DecisionLogEntry[] = [];

    for (const item of scopedItems) {
      if (item.kind === 'action' && item.status === 'open' && item.dueAt !== null) {
        if (item.dueAt < nowMs) {
          overdueActions.push(item);
        } else if (item.dueAt <= windowEnd) {
          upcomingActions.push(item);
        }
      } else if (item.kind === 'decision') {
        const reviewDue = item.reviewDate !== null && item.reviewDate <= windowEnd;
        if (item.status === 'pending_review' || (item.status === 'active' && reviewDue)) {
          pendingDecisions.push(item);
        }
      }
    }

    overdueActions.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
    upcomingActions.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
    pendingDecisions.sort((a, b) => (a.reviewDate ?? a.decidedAt) - (b.reviewDate ?? b.decidedAt));

    const expiryAlerts = this.getUpcomingExpiries(scope, windowDays, nowMs);
    const expiredItems = expiryAlerts.filter((a) => a.overdue);
    const upcomingExpiries = expiryAlerts.filter((a) => !a.overdue);
    const cashflow = this.getCashflowSummary(scope, nowMs);

    const empty = scopedItems.length === 0;
    const summaryText = empty
      ? `No stored personal ops entries exist in scope "${scope}".`
      : [
          `${overdueActions.length} overdue action(s)`,
          `${upcomingActions.length} upcoming action(s)`,
          `${expiredItems.length} expired item(s)`,
          `${upcomingExpiries.length} upcoming expir(y/ies)`,
          `${pendingDecisions.length} pending decision review(s)`,
          cashflow.entryCount > 0
            ? `net balance ${cashflow.netBalance} (${cashflow.entryCount} cashflow entries)`
            : 'no cashflow entries recorded',
        ].join('; ') + '.';

    return {
      scope,
      generatedAt: nowMs,
      empty,
      windowDays,
      overdueActions,
      upcomingActions,
      expiredItems,
      upcomingExpiries,
      pendingDecisions,
      cashflow,
      summaryText,
    };
  }
}

export const personalOpsStore = new PersonalOpsStore();
