/** Bot specialties are local, deterministic and do not send the user's goal to a search engine. */
export type BotDomain = 'trading' | 'finance' | 'health' | 'science' | 'coding' | 'research' | 'creative' | 'productivity' | 'general';
export interface BotDomainProfile { label: string; search: string; approach: string; permission: string }
export const BOT_DOMAINS: Record<BotDomain, BotDomainProfile> = {
  trading: { label: 'Trading & markets', search: 'paper trading backtesting market data risk controls official documentation', approach: 'Analyse public market data; calculate fees and slippage; journal simulated entries and exits; compare against baselines; report drawdown and uncertainty. Do not claim profitable execution.', permission: 'Paper trading only' },
  finance: { label: 'Finance & business', search: 'financial bookkeeping reconciliation planning source verification best practices', approach: 'Reconcile actual records, label assumptions, distinguish forecasts from actuals, and request review before any financial action.', permission: 'Review financial actions' },
  health: { label: 'Health information', search: 'clinical evidence medical information trusted sources safety escalation guidance', approach: 'Use clinically reviewed sources, distinguish general information from medical advice, do not diagnose or prescribe, and escalate urgent concerns to qualified care.', permission: 'Information only' },
  science: { label: 'Science', search: 'scientific literature reproducibility systematic evidence evaluation methods research', approach: 'Frame the hypothesis, inspect primary literature, specify methods and limitations, and distinguish reproducible findings from speculation.', permission: 'Review experiments & tools' },
  coding: { label: 'Software & automation', search: 'software engineering secure automation test driven development official documentation', approach: 'Inspect the workspace, propose a scoped plan, test modifications, review the diff, and preserve rollback paths.', permission: 'Review code & commands' },
  research: { label: 'Research', search: 'research methodology source triangulation fact checking citations primary sources', approach: 'Identify the question and date, prioritise primary sources, cross-check claims and provide links, provenance and gaps.', permission: 'Review external access' },
  creative: { label: 'Creative & design', search: 'creative design workflow accessible visual design asset licensing best practices', approach: 'Develop original options, respect asset licensing, review against the brief, and verify usability and deliverable quality.', permission: 'Review publishing' },
  productivity: { label: 'Personal productivity', search: 'personal task management reminders planning productivity workflow review', approach: 'Turn the objective into achievable next actions, keep records accurate, and ask before setting recurring work or contacting anyone.', permission: 'Review scheduled actions' },
  general: { label: 'Custom assistant', search: 'task planning assistant workflow evidence verification permission best practices', approach: 'Clarify the objective, plan verifiable steps, ask when necessary, and report completed work and blockers honestly.', permission: 'Review consequential actions' },
};
export function botDomain(goal: string): BotDomain {
  if (/\b(trade|trading|funded accounts?|prop firms?|crypto|bitcoin|btc|eth|solana|forex|stocks|futures|options|broker|wallet|arbitrage|scalp|memecoins?)\b/i.test(goal)) return 'trading';
  if (/\b(finance|financial|accounting|budget|bookkeeping|portfolio|invoices?|tax|cash flow|business)\b/i.test(goal)) return 'finance';
  if (/\b(medical|health|clinical|medicine|symptoms?|patient|diagnos\w*|medication)\b/i.test(goal)) return 'health';
  if (/\b(science|scientific|forensic|biology|chemistry|physics|experiments?)\b/i.test(goal)) return 'science';
  if (/\b(code|coding|repo|github|deploy|server|api|app|website|bug|test|software|pipeline)\b/i.test(goal)) return 'coding';
  if (/\b(research|investigat\w*|monitor\w*|competitor|news|fact.check|literature)\b/i.test(goal)) return 'research';
  if (/\b(design|creative|image|artwork|music|branding|writing|animation)\b/i.test(goal)) return 'creative';
  if (/\b(tasks?|remind\w*|organis\w*|organiz\w*|calendar|routine|workflow|productivity)\b/i.test(goal)) return 'productivity';
  return 'general';
}
