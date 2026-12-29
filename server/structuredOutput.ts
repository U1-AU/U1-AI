import type { z } from 'zod';

// ---------------------------------------------------------------------------
// Structured Output Enforcement, Grounded Claim Verification & Task Decomposition
// Covers U1-0012, U1-0216, U1-0302, U1-0304..U1-0310, U1-0603
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

function findBalancedJsonSegments(text: string): string[] {
  const candidates: string[] = [];
  let inString = false;
  let escape = false;
  const stack: string[] = [];
  let startIdx = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      if (stack.length > 0) {
        inString = true;
      }
      continue;
    }

    if (ch === '{' || ch === '[') {
      if (stack.length === 0) {
        startIdx = i;
      }
      stack.push(ch);
      continue;
    }

    if (ch === '}' || ch === ']') {
      const top = stack[stack.length - 1];
      const matches = (top === '{' && ch === '}') || (top === '[' && ch === ']');
      if (!matches) {
        // Mismatched delimiter resets partial scan cleanly.
        stack.length = 0;
        startIdx = -1;
        continue;
      }
      stack.pop();
      if (stack.length === 0 && startIdx !== -1) {
        candidates.push(text.slice(startIdx, i + 1).trim());
        startIdx = -1;
      }
    }
  }

  return candidates;
}

function canParseJson(candidate: string): boolean {
  try {
    JSON.parse(candidate);
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts the best JSON candidate from raw LLM output:
 * 1. Fenced ```json blocks (preferring valid JSON)
 * 2. Generic fenced ``` blocks whose trimmed body starts with `{` or `[`
 * 3. Direct trimmed JSON body
 * 4. Outermost balanced `{...}` or `[...]` segments respecting string escapes
 */
export function extractJsonCandidate(rawText: string): string | null {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (trimmed.length === 0) return null;

  const jsonFenced: string[] = [];
  const genericFenced: string[] = [];
  const fenceRe = /```([^\r\n`]*)\r?\n?([\s\S]*?)```/g;
  let match: RegExpExecArray | null;

  while ((match = fenceRe.exec(rawText)) !== null) {
    const lang = match[1].trim().toLowerCase();
    const body = match[2].trim();
    if (!body) continue;
    if (lang === 'json' || lang === 'jsonc') {
      jsonFenced.push(body);
    } else if (body.startsWith('{') || body.startsWith('[')) {
      genericFenced.push(body);
    }
  }

  for (const list of [jsonFenced, genericFenced]) {
    const parseable = list.find((item) => canParseJson(item));
    if (parseable !== undefined) return parseable;
  }
  if (jsonFenced.length > 0) return jsonFenced[0];
  if (genericFenced.length > 0) return genericFenced[0];

  if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && canParseJson(trimmed)) {
    return trimmed;
  }

  const balanced = findBalancedJsonSegments(rawText);
  const parseableBalanced = balanced.find((seg) => canParseJson(seg));
  if (parseableBalanced !== undefined) return parseableBalanced;
  if (balanced.length > 0) return balanced[0];

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return trimmed;
  }

  return null;
}

export type StructuredOutputResult<T> =
  | {
      ok: true;
      data: T;
      rawJson: string;
    }
  | {
      ok: false;
      errors: string[];
      rawCandidate?: string;
      repairPrompt: string;
    };

function formatIssue(issue: z.core.$ZodIssue): string {
  const pathText = issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)';
  return `${pathText}: [${issue.code}] ${issue.message}`;
}

/**
 * Extracts, parses, and validates raw model output against a Zod schema.
 * On failure, returns actionable errors and a targeted repair prompt listing
 * every exact Zod validation issue.
 */
export function enforceStructuredOutput<T>(
  rawText: string,
  schema: z.ZodType<T>,
): StructuredOutputResult<T> {
  const candidate = extractJsonCandidate(rawText);
  if (candidate === null) {
    const errors = ['No JSON object or array candidate found in model output.'];
    return {
      ok: false,
      errors,
      repairPrompt:
        'Your previous response did not contain valid JSON.\n' +
        'Issues:\n- No JSON object or array candidate found in model output.\n' +
        'Respond again with ONLY a single valid JSON value that satisfies the required schema.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch (err) {
    const message = `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`;
    return {
      ok: false,
      errors: [message],
      rawCandidate: candidate,
      repairPrompt:
        'Your previous JSON output could not be parsed.\n' +
        `Issues:\n- ${message}\n` +
        'Fix the syntax error (quotes, commas, braces, escaping) and respond with ONLY valid JSON matching the required schema.',
    };
  }

  const validation = schema.safeParse(parsed);
  if (!validation.success) {
    const errors = validation.error.issues.map(formatIssue);
    const bulletIssues = errors.map((item) => `- ${item}`).join('\n');
    return {
      ok: false,
      errors,
      rawCandidate: candidate,
      repairPrompt:
        'Your previous JSON output failed schema validation.\n' +
        `Zod validation issues:\n${bulletIssues}\n` +
        'Fix ONLY the listed issues while preserving valid fields, and respond with ONLY the corrected JSON object.',
    };
  }

  return {
    ok: true,
    data: validation.data,
    rawJson: candidate,
  };
}

// ---------------------------------------------------------------------------
// Grounded Claim Verification (U1-0012, U1-0216, U1-0305, U1-0310)
// ---------------------------------------------------------------------------

export type ClaimStance = 'affirm' | 'negate' | 'supports' | 'contradicts' | 'neutral';

export interface GroundingSource {
  id: string;
  url: string;
  title: string;
  excerpt: string;
  retrievedAt: string | number | Date;
  stance?: ClaimStance;
}

export interface GroundedClaimInput {
  id?: string;
  text: string;
  sourceIds?: string[];
  stance?: ClaimStance;
  expectedValue?: string | number;
}

export type ClaimVerificationStatus = 'supported' | 'uncited' | 'stale' | 'contradicted';

export interface ClaimVerificationResult {
  id: string;
  text: string;
  status: ClaimVerificationStatus;
  confidence: number;
  citedSourceIds: string[];
  matchedSourceIds: string[];
  unknownSourceIds: string[];
  staleSourceIds: string[];
  contradictingSourceIds: string[];
  reasons: string[];
}

export interface VerifyGroundedClaimsOptions {
  maxAgeDays?: number;
  now?: Date | number | string;
}

export interface VerifyGroundedClaimsReport {
  claims: ClaimVerificationResult[];
  summary: {
    total: number;
    supported: number;
    uncited: number;
    stale: number;
    contradicted: number;
  };
  maxAgeDays: number;
  verifiedAt: string;
  note: string;
}

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'this',
  'with',
  'from',
  'were',
  'was',
  'are',
  'is',
  'be',
  'been',
  'have',
  'has',
  'had',
  'not',
  'but',
  'about',
  'into',
  'over',
  'under',
  'will',
  'would',
  'should',
  'could',
  'their',
  'there',
  'they',
  'them',
  'then',
  'than',
  'only',
  'also',
  'does',
  'did',
]);

const NEGATION_RE =
  /\b(?:not|never|no|none|neither|nor|cannot|can't|won't|didn't|doesn't|don't|isn't|aren't|wasn't|weren't|false|failed|did not|does not|is not|are not|was not|were not)\b/i;

interface NumericToken {
  raw: string;
  value: number;
  unit: string;
}

function normalizeUnit(unit: string): string {
  const lowered = unit.trim().toLowerCase();
  if (lowered === 'percent' || lowered === 'pct') return '%';
  if (lowered === 'sec' || lowered === 'secs' || lowered === 'second' || lowered === 'seconds') {
    return 's';
  }
  if (lowered === 'min' || lowered === 'mins' || lowered === 'minute' || lowered === 'minutes') {
    return 'min';
  }
  if (lowered === 'hr' || lowered === 'hrs' || lowered === 'hour' || lowered === 'hours') {
    return 'hr';
  }
  if (lowered === 'day' || lowered === 'days') return 'day';
  if (lowered === 'dollars' || lowered === 'dollar' || lowered === 'usd') return '$';
  if (lowered === 'ms' || lowered === 'millisecond' || lowered === 'milliseconds') return 'ms';
  return lowered;
}

function extractNumericTokens(text: string): NumericToken[] {
  const tokens: NumericToken[] = [];
  const prefixCurrencyRe = /(\$|€|£)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = prefixCurrencyRe.exec(text)) !== null) {
    tokens.push({
      raw: m[0],
      value: Number(m[2].replaceAll(',', '')),
      unit: m[1],
    });
  }

  const numUnitRe =
    /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|percent|pct|ms|milliseconds?|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|gb|mb|kb|tb|usd|dollars?|x|°c|°f)?\b/gi;
  while ((m = numUnitRe.exec(text)) !== null) {
    const unit = normalizeUnit(m[2] ?? '');
    if (!unit && m[1].length === 4 && Number(m[1]) >= 1900 && Number(m[1]) <= 2100) {
      // Avoid confusing standalone years with metric values unless explicitly compared.
      continue;
    }
    const val = Number(m[1].replaceAll(',', ''));
    if (Number.isFinite(val)) {
      tokens.push({ raw: m[0].trim(), value: val, unit });
    }
  }
  return tokens;
}

function contentTerms(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  return new Set(words.filter((w) => !STOPWORDS.has(w)));
}

function hasSharedContext(claimText: string, sourceText: string): boolean {
  const claimTerms = contentTerms(claimText);
  const sourceTerms = contentTerms(sourceText);
  if (claimTerms.size === 0 || sourceTerms.size === 0) return false;
  let overlap = 0;
  for (const term of claimTerms) {
    if (sourceTerms.has(term)) overlap += 1;
  }
  return overlap >= Math.min(2, claimTerms.size);
}

function detectContradiction(claim: GroundedClaimInput, source: GroundingSource): string | null {
  const claimStance = claim.stance;
  const sourceStance = source.stance;

  if (sourceStance === 'contradicts') {
    return `Source "${source.id}" is marked as contradicting this claim.`;
  }
  if ((claimStance === 'affirm' || claimStance === 'supports') && sourceStance === 'negate') {
    return `Source "${source.id}" stance ("${sourceStance}") conflicts with claim stance ("${claimStance}").`;
  }
  if (
    (claimStance === 'negate' || claimStance === 'contradicts') &&
    (sourceStance === 'affirm' || sourceStance === 'supports')
  ) {
    return `Source "${source.id}" stance ("${sourceStance}") conflicts with negated claim stance ("${claimStance}").`;
  }

  const claimText = claim.text ?? '';
  const excerpt = source.excerpt ?? '';

  if (hasSharedContext(claimText, excerpt)) {
    const claimNegated = NEGATION_RE.test(claimText);
    const sourceNegated = NEGATION_RE.test(excerpt);

    const claimNums = extractNumericTokens(claimText);
    const sourceNums = extractNumericTokens(excerpt);

    // Explicit numeric mismatch sharing the same unit (e.g., 45% vs 12%, 30s vs 5s).
    for (const cNum of claimNums) {
      if (!cNum.unit) continue;
      const sameUnitSourceNums = sourceNums.filter((sNum) => sNum.unit === cNum.unit);
      if (sameUnitSourceNums.length > 0) {
        const hasMatch = sameUnitSourceNums.some(
          (sNum) => Math.abs(sNum.value - cNum.value) <= 1e-6,
        );
        if (!hasMatch) {
          return `Numeric mismatch with source "${source.id}": claim states ${cNum.raw}, source reports ${sameUnitSourceNums[0].raw}.`;
        }
      }
    }

    // Explicit polarity inversion when referencing the same numeric figure or expectedValue.
    if (claimNegated !== sourceNegated) {
      if (claim.expectedValue !== undefined) {
        const valStr = String(claim.expectedValue).toLowerCase();
        if (valStr.length > 0 && excerpt.toLowerCase().includes(valStr)) {
          return `Polarity contradiction with source "${source.id}" around value "${claim.expectedValue}".`;
        }
      }
      const sharedNum = claimNums.find((cNum) =>
        sourceNums.some((sNum) => sNum.unit === cNum.unit && Math.abs(sNum.value - cNum.value) <= 1e-6),
      );
      if (sharedNum) {
        return `Negation mismatch with source "${source.id}" regarding "${sharedNum.raw}".`;
      }
    }
  }

  return null;
}

function parseTimestampMs(input: string | number | Date): number | null {
  if (input instanceof Date) {
    const ms = input.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : null;
  }
  const ms = Date.parse(input);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Verifies claims strictly against caller-supplied sources without ever
 * fabricating citations. Flags `uncited`, `stale`, `contradicted`, and
 * `supported` statuses along with aggregate counts.
 */
export function verifyGroundedClaims(
  claims: GroundedClaimInput[],
  sources: GroundingSource[],
  options: VerifyGroundedClaimsOptions = {},
): VerifyGroundedClaimsReport {
  const maxAgeDays =
    options.maxAgeDays !== undefined && Number.isFinite(options.maxAgeDays) && options.maxAgeDays > 0
      ? options.maxAgeDays
      : 365;

  const nowMs =
    options.now !== undefined ? parseTimestampMs(options.now) ?? Date.now() : Date.now();
  const maxAgeMs = maxAgeDays * DAY_MS;

  const sourceMap = new Map<string, GroundingSource>();
  for (const src of sources) {
    if (src && typeof src.id === 'string' && src.id.trim().length > 0) {
      sourceMap.set(src.id.trim(), src);
    }
  }

  const results: ClaimVerificationResult[] = [];
  const summary = {
    total: claims.length,
    supported: 0,
    uncited: 0,
    stale: 0,
    contradicted: 0,
  };

  claims.forEach((claim, index) => {
    const id = claim.id?.trim() || `claim-${index + 1}`;
    const citedSourceIds = Array.from(
      new Set(
        (claim.sourceIds ?? [])
          .filter((sid): sid is string => typeof sid === 'string')
          .map((sid) => sid.trim())
          .filter((sid) => sid.length > 0),
      ),
    );

    const matchedSources: GroundingSource[] = [];
    const unknownSourceIds: string[] = [];

    for (const sid of citedSourceIds) {
      const found = sourceMap.get(sid);
      if (found) {
        matchedSources.push(found);
      } else {
        unknownSourceIds.push(sid);
      }
    }

    const matchedSourceIds = matchedSources.map((s) => s.id);
    const staleSourceIds: string[] = [];
    const contradictingSourceIds: string[] = [];
    const reasons: string[] = [];

    if (unknownSourceIds.length > 0) {
      reasons.push(`Unknown citation ID(s) not present in supplied sources: ${unknownSourceIds.join(', ')}.`);
    }

    if (citedSourceIds.length === 0) {
      reasons.push('Claim has no citations attached.');
      summary.uncited += 1;
      results.push({
        id,
        text: claim.text,
        status: 'uncited',
        confidence: 0,
        citedSourceIds,
        matchedSourceIds,
        unknownSourceIds,
        staleSourceIds,
        contradictingSourceIds,
        reasons,
      });
      return;
    }

    if (matchedSources.length === 0) {
      reasons.push('None of the cited source IDs matched a supplied source; citations were not fabricated.');
      summary.uncited += 1;
      results.push({
        id,
        text: claim.text,
        status: 'uncited',
        confidence: 0,
        citedSourceIds,
        matchedSourceIds,
        unknownSourceIds,
        staleSourceIds,
        contradictingSourceIds,
        reasons,
      });
      return;
    }

    for (const src of matchedSources) {
      const retrievedMs = parseTimestampMs(src.retrievedAt);
      if (retrievedMs === null || nowMs - retrievedMs > maxAgeMs) {
        staleSourceIds.push(src.id);
        const ageNote =
          retrievedMs === null
            ? 'unparseable retrievedAt timestamp'
            : `older than ${maxAgeDays} days`;
        reasons.push(`Source "${src.id}" is stale (${ageNote}).`);
      }

      const contradictionReason = detectContradiction(claim, src);
      if (contradictionReason) {
        contradictingSourceIds.push(src.id);
        reasons.push(contradictionReason);
      }
    }

    let status: ClaimVerificationStatus;
    let confidence: number;
    const freshCount = matchedSources.length - staleSourceIds.length;

    if (contradictingSourceIds.length > 0) {
      status = 'contradicted';
      confidence = 0.1;
      summary.contradicted += 1;
    } else if (freshCount === 0) {
      status = 'stale';
      confidence = 0.35;
      summary.stale += 1;
    } else {
      status = 'supported';
      const baseConfidence = freshCount >= 2 ? 0.92 : 0.82;
      const penalty = (unknownSourceIds.length > 0 ? 0.12 : 0) + (staleSourceIds.length > 0 ? 0.08 : 0);
      confidence = Number(Math.max(0.5, baseConfidence - penalty).toFixed(2));
      reasons.push(
        `Supported by ${freshCount} fresh, non-contradicting source(s): ${matchedSourceIds
          .filter((sid) => !staleSourceIds.includes(sid))
          .join(', ')}.`,
      );
      summary.supported += 1;
    }

    results.push({
      id,
      text: claim.text,
      status,
      confidence,
      citedSourceIds,
      matchedSourceIds,
      unknownSourceIds,
      staleSourceIds,
      contradictingSourceIds,
      reasons,
    });
  });

  return {
    claims: results,
    summary,
    maxAgeDays,
    verifiedAt: new Date(nowMs).toISOString(),
    note: 'Deterministic citation, freshness, and contradiction checks only. No external citations are fabricated.',
  };
}

// ---------------------------------------------------------------------------
// Deterministic Task Decomposition & Ambiguity Detection
// Covers U1-0302, U1-0306, U1-0307, U1-0308, U1-0309
// ---------------------------------------------------------------------------

export type SubtaskCategory =
  | 'clarify'
  | 'research'
  | 'design'
  | 'implement'
  | 'verify'
  | 'review'
  | 'math'
  | 'science'
  | 'general';

export interface DecomposedSubtask {
  id: string;
  order: number;
  title: string;
  category: SubtaskCategory;
  dependsOn: string[];
  verificationHint: string;
}

export interface TaskDecomposition {
  goal: string;
  subtasks: DecomposedSubtask[];
  clarifyingQuestions: string[];
  missingInformation: string[];
  complexity: 'simple' | 'moderate' | 'complex';
  requiresClarification: boolean;
}

const VERIFICATION_HINTS: Record<SubtaskCategory, string> = {
  clarify: 'Confirm written answers to every open question before starting dependent work.',
  research: 'Record verified source excerpts and timestamps supporting key findings.',
  design: 'Review interface boundaries, edge cases, and failure modes against the goal.',
  implement: 'Ensure clean compilation/typecheck and focused coverage for the new behavior.',
  verify: 'Run automated checks or calculations and capture concrete pass/fail evidence.',
  review: 'Confirm changes meet all requirements without regressions or unrequested edits.',
  math: 'Cross-check units, boundary values, and algebraic derivation independently.',
  science: 'Verify assumptions, experimental controls, units, and cited literature.',
  general: 'Confirm tangible output directly satisfies this subtask criterion.',
};

function classifySubtask(text: string): SubtaskCategory {
  const lower = text.toLowerCase();
  if (/\b(clarify|confirm requirements|ask user|gather requirements|scope)\b/.test(lower)) {
    return 'clarify';
  }
  if (/\b(test|tests|verify|validate|benchmark|audit|lint|typecheck|assert|check)\b/.test(lower)) {
    return 'verify';
  }
  if (/\b(calculate|compute|solve|equation|integral|derivative|probability|statistics|math|estimate)\b/.test(lower)) {
    return 'math';
  }
  if (/\b(experiment|hypothesis|physics|chemistry|biology|assay|dataset|simulation|scientific)\b/.test(lower)) {
    return 'science';
  }
  if (/\b(design|architect|plan|schema|spec|specification|wireframe|model|outline)\b/.test(lower)) {
    return 'design';
  }
  if (/\b(research|investigate|compare|search|analyze|inspect|read|explore|inventory)\b/.test(lower)) {
    return 'research';
  }
  if (/\b(review|approve|ship|publish|release|document|summarize|present)\b/.test(lower)) {
    return 'review';
  }
  if (/\b(build|implement|create|add|write|code|refactor|fix|deploy|migrate|configure|integrate|wire|update)\b/.test(lower)) {
    return 'implement';
  }
  return 'general';
}

function splitGoalClauses(goal: string): string[] {
  const normalized = goal.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Prefer explicit numbered/bulleted lines when present.
  const lines = normalized
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter((line) => line.length > 0);

  const rawParts =
    lines.length > 1
      ? lines
      : normalized
          .split(/\s*(?:;\s*|\b(?:and then|after that|followed by|next|finally)\b|\bthen\b)\s*/i)
          .flatMap((part) => part.split(/,\s*(?=(?:then|and|build|add|create|write|test|verify|deploy|design|research|implement|fix|review|document|compare|calculate)\b)/i))
          .map((part) => part.replace(/^and\s+/i, '').replace(/[.,;:\s]+$/, '').trim())
          .filter((part) => part.length > 0);

  const cleaned: string[] = [];
  for (const part of rawParts) {
    // Also split simple two-verb conjunctions like "design the schema and write tests".
    const subParts = part.split(
      /\s+\band\b\s+(?=(?:build|add|create|write|test|verify|deploy|design|research|implement|fix|review|document|compare|calculate|measure|ship|configure|integrate|validate|update|refactor)\b)/i,
    );
    for (const sub of subParts) {
      const text = sub.replace(/[.,;:\s]+$/, '').trim();
      if (text.length >= 3) {
        cleaned.push(text.charAt(0).toUpperCase() + text.slice(1));
      }
    }
  }

  return cleaned.length > 0 ? cleaned : [normalized];
}

function detectAmbiguities(goal: string): {
  clarifyingQuestions: string[];
  missingInformation: string[];
} {
  const trimmed = goal.trim();
  const lower = trimmed.toLowerCase();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const clarifyingQuestions: string[] = [];
  const missingInformation: string[] = [];

  if (words.length < 5) {
    missingInformation.push('Goal description is brief and lacks concrete scope.');
    clarifyingQuestions.push(
      'What specific deliverable, system, or file should this task target, and what does "done" look like?',
    );
  }

  if (/\b(it|this|that|something|stuff|things)\b/.test(lower) && words.length <= 12) {
    missingInformation.push('Pronoun or vague placeholder lacks an explicit referent.');
    clarifyingQuestions.push(
      'Which exact component, dataset, or workflow does the task refer to?',
    );
  }

  if (/\b(better|faster|improve|optimize|optimise|clean up|scale)\b/.test(lower)) {
    const hasMetric = /\b(\d+\s*(?:%|ms|s|x|gb|mb|usd|rps|qps)|latency|memory|cost|accuracy|throughput)\b/i.test(
      lower,
    );
    if (!hasMetric) {
      missingInformation.push('Optimization target or measurable success metric is missing.');
      clarifyingQuestions.push(
        'Which metric and target threshold define success (for example, latency, cost, memory, or accuracy)?',
      );
    }
  }

  if (/\b(deploy|publish|ship|migrate|integrate)\b/.test(lower)) {
    const hasEnv = /\b(prod|production|staging|dev|local|aws|gcp|azure|cloud|mac|linux|docker|kubernetes|github|vercel|firebase)\b/i.test(
      lower,
    );
    if (!hasEnv) {
      missingInformation.push('Target environment or destination platform is unspecified.');
      clarifyingQuestions.push(
        'Which target environment or platform should this deploy, publish, or migrate to?',
      );
    }
  }

  if (/\b(calculate|compute|solve|estimate|convert)\b/.test(lower)) {
    const hasNumbersOrUnits = /\d/.test(lower) || /\b(units?|usd|meters?|seconds?|kg|percent|%)\b/i.test(lower);
    if (!hasNumbersOrUnits) {
      missingInformation.push('Input values or units required for calculation are missing.');
      clarifyingQuestions.push(
        'What input values, units, and assumptions should be used for the calculation?',
      );
    }
  }

  if (/\b(compare|choose|recommend|pick)\b/.test(lower) && !/\b(vs\.?|versus|between|criteria|budget|constraint)\b/i.test(lower)) {
    missingInformation.push('Comparison candidates or decision criteria are not specified.');
    clarifyingQuestions.push(
      'Which options should be compared and what constraints or priorities should weight the recommendation?',
    );
  }

  return { clarifyingQuestions, missingInformation };
}

/**
 * Deterministically decomposes a multi-part goal into ordered, typed subtasks
 * with dependency edges, verification hints, and ambiguity/clarification checks.
 */
export function decomposeTask(goal: string): TaskDecomposition {
  const normalizedGoal = typeof goal === 'string' ? goal.trim() : '';
  if (!normalizedGoal) {
    return {
      goal: '',
      subtasks: [],
      clarifyingQuestions: ['What concrete goal or task would you like decomposed?'],
      missingInformation: ['Goal text is empty.'],
      complexity: 'simple',
      requiresClarification: true,
    };
  }

  const { clarifyingQuestions, missingInformation } = detectAmbiguities(normalizedGoal);
  const clauses = splitGoalClauses(normalizedGoal);
  const subtasks: DecomposedSubtask[] = [];

  if (clarifyingQuestions.length > 0 && clauses.length >= 1) {
    subtasks.push({
      id: 'step-1',
      order: 1,
      title: 'Clarify missing requirements and target constraints',
      category: 'clarify',
      dependsOn: [],
      verificationHint: VERIFICATION_HINTS.clarify,
    });
  }

  for (const clause of clauses) {
    const stepId = `step-${subtasks.length + 1}`;
    const prevId = subtasks.length > 0 ? subtasks[subtasks.length - 1].id : null;
    const category = classifySubtask(clause);
    subtasks.push({
      id: stepId,
      order: subtasks.length + 1,
      title: clause,
      category,
      dependsOn: prevId ? [prevId] : [],
      verificationHint: VERIFICATION_HINTS[category],
    });
  }

  const hasVerifyStep = subtasks.some((step) => step.category === 'verify');
  const hasActionStep = subtasks.some((step) =>
    ['implement', 'design', 'math', 'science'].includes(step.category),
  );
  if (hasActionStep && !hasVerifyStep) {
    const prevId = subtasks[subtasks.length - 1].id;
    subtasks.push({
      id: `step-${subtasks.length + 1}`,
      order: subtasks.length + 1,
      title: 'Verify outcomes and confirm acceptance criteria',
      category: 'verify',
      dependsOn: [prevId],
      verificationHint: VERIFICATION_HINTS.verify,
    });
  }

  const complexity: TaskDecomposition['complexity'] =
    subtasks.length <= 2 ? 'simple' : subtasks.length <= 4 ? 'moderate' : 'complex';

  return {
    goal: normalizedGoal,
    subtasks,
    clarifyingQuestions,
    missingInformation,
    complexity,
    requiresClarification: clarifyingQuestions.length > 0,
  };
}
