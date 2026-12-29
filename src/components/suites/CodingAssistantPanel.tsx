import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  FileCode2,
  FolderGit2,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trophy,
} from 'lucide-react';

interface CodingWorkspaceScript {
  name: string;
  command: string;
  runCommand: string;
  category: 'verify' | 'test' | 'build' | 'lint' | 'typecheck' | 'dev' | 'other';
}

interface CodingWorkspaceInspection {
  workspacePath: string;
  exists: boolean;
  projectName: string;
  projectStack: string;
  packageManager: string;
  sourceFileCount: number;
  testFileCount: number;
  totalFilesScanned: number;
  scanCapped: boolean;
  configFiles: string[];
  scripts: CodingWorkspaceScript[];
  recommendedCommands: {
    verify: string | null;
    test: string | null;
    build: string | null;
    lint: string | null;
    typecheck: string | null;
  };
}

interface CodingPlanStep {
  phase: 'inspect' | 'implement' | 'verify' | 'review';
  title: string;
  detail: string;
  commands?: string[];
}

interface CodingRiskItem {
  id: string;
  category: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  check: string;
}

interface CodingModelSelection {
  selectedModel: string;
  recommendedModel: string;
  projectStack: string;
  confidence: number;
  learnedFromHistory: boolean;
  learnedBonus: number;
  reason: string;
  statSummary: {
    turns: number;
    testsPassed: number;
    testsFailed: number;
    editsKept: number;
    editsRejected: number;
    upVotes: number;
  } | null;
}

interface CodingPlanResult {
  task: string;
  generatedAt: string;
  workspace: CodingWorkspaceInspection;
  modelSelection: CodingModelSelection;
  steps: CodingPlanStep[];
  verifyCommands: string[];
  riskChecklist: CodingRiskItem[];
  codeModePrompt: string;
}

function severityTone(severity: CodingRiskItem['severity']): 'bad' | 'warn' | 'accent' {
  if (severity === 'high') return 'bad';
  if (severity === 'medium') return 'warn';
  return 'accent';
}

export function CodingAssistantPanel() {
  const [workspace, setWorkspace] = useState<CodingWorkspaceInspection | null>(null);
  const [wsBusy, setWsBusy] = useState(false);
  const [wsError, setWsError] = useState('');
  const [copiedScript, setCopiedScript] = useState<string | null>(null);

  const [task, setTask] = useState('');
  const [plan, setPlan] = useState<CodingPlanResult | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setWsBusy(true);
    setWsError('');
    try {
      const res = await fetch('/api/coding-assistant/workspace');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setWorkspace(data as CodingWorkspaceInspection);
    } catch (err) {
      setWsError(err instanceof Error ? err.message : String(err));
    } finally {
      setWsBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleScriptClick = async (script: CodingWorkspaceScript) => {
    setCopiedScript(script.name);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(script.runCommand);
      }
    } catch {
      // Clipboard may be unavailable in restricted contexts; still prefill task hint
    }
    setTask((prev) =>
      prev.trim()
        ? prev.includes(script.runCommand)
          ? prev
          : `${prev.trim()} (verify with \`${script.runCommand}\`)`
        : `Implement changes and verify with \`${script.runCommand}\``,
    );
    window.setTimeout(() => {
      setCopiedScript((cur) => (cur === script.name ? null : cur));
    }, 1800);
  };

  const handleGeneratePlan = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = task.trim();
    if (trimmed.length < 3) {
      setPlanError('Describe a coding task (at least 3 characters).');
      return;
    }

    setPlanBusy(true);
    setPlanError('');
    setCopiedPrompt(false);
    try {
      const res = await fetch('/api/coding-assistant/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: trimmed,
          workspacePath: workspace?.workspacePath || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const nextPlan = data as CodingPlanResult;
      setPlan(nextPlan);
      setWorkspace(nextPlan.workspace);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setPlanBusy(false);
    }
  };

  const handleCopyPrompt = async () => {
    if (!plan?.codeModePrompt) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(plan.codeModePrompt);
      }
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setPlanError('Could not copy prompt to clipboard.');
    }
  };

  return (
    <div className="mc-grid">
      {/* Workspace Inspector Card */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <FolderGit2 size={16} aria-hidden="true" />
            <h3>Project-Aware Coding Workspace</h3>
          </div>
          <div className="mc-row" style={{ gap: '8px', alignItems: 'center' }}>
            {workspace && (
              <span className="mc-badge" data-tone="accent">
                <Code2 size={12} aria-hidden="true" />
                {workspace.projectStack}
              </span>
            )}
            <button
              type="button"
              className="mc-btn mc-btn-sm"
              disabled={wsBusy}
              onClick={() => void loadWorkspace()}
            >
              <RefreshCw size={12} aria-hidden="true" />
              {wsBusy ? 'Scanning…' : 'Refresh'}
            </button>
          </div>
        </header>

        <p className="mc-hint">
          Automatically inspects the active repository stack, source/test footprint, config files, and real verification scripts.
        </p>

        {wsError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {wsError}
          </div>
        )}

        {workspace && (
          <div className="mc-form">
            <div className="mc-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
              <span className="mc-mono" style={{ fontSize: '12px' }}>
                {workspace.projectName} · {workspace.workspacePath}
              </span>
              <span className="mc-badge" data-tone={workspace.exists ? 'good' : 'warn'}>
                {workspace.exists ? `${workspace.packageManager} workspace` : 'Workspace not found'}
              </span>
            </div>

            <div className="mc-grid-stats">
              <div className="mc-stat">
                <span className="mc-stat-label">Source Files</span>
                <span className="mc-stat-value">{workspace.sourceFileCount}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Test Files</span>
                <span className="mc-stat-value">{workspace.testFileCount}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Scanned</span>
                <span className="mc-stat-value">
                  {workspace.totalFilesScanned}
                  {workspace.scanCapped ? '+' : ''}
                </span>
              </div>
            </div>

            {workspace.configFiles.length > 0 && (
              <div className="mc-field">
                <span className="mc-label">Detected Config Files</span>
                <div className="mc-row" style={{ flexWrap: 'wrap', gap: '6px' }}>
                  {workspace.configFiles.map((cfg) => (
                    <span key={cfg} className="mc-badge">
                      <FileCode2 size={11} aria-hidden="true" />
                      <code className="mc-mono">{cfg}</code>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mc-field">
              <span className="mc-label">Project Scripts (click to copy &amp; attach to task)</span>
              {workspace.scripts.length > 0 ? (
                <div className="mc-row" style={{ flexWrap: 'wrap', gap: '6px' }}>
                  {workspace.scripts.map((script) => (
                    <button
                      key={script.name}
                      type="button"
                      className="mc-btn mc-btn-sm"
                      title={script.command}
                      onClick={() => void handleScriptClick(script)}
                    >
                      {copiedScript === script.name ? (
                        <Check size={12} aria-hidden="true" />
                      ) : (
                        <Play size={11} aria-hidden="true" />
                      )}
                      <code className="mc-mono">{script.name}</code>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mc-hint">
                  No <code className="mc-mono">package.json</code> scripts detected. Stack defaults will be used for verification.
                </p>
              )}
            </div>
          </div>
        )}
      </article>

      {/* Coding Task Planner & Model Selector Card */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Sparkles size={16} aria-hidden="true" />
            <h3>Coding Task Planner &amp; Model Selector</h3>
          </div>
          {plan && (
            <button
              type="button"
              className="mc-btn mc-btn-sm"
              onClick={() => void handleCopyPrompt()}
            >
              {copiedPrompt ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              {copiedPrompt ? 'Copied!' : 'Copy Code-Mode Prompt'}
            </button>
          )}
        </header>

        <p className="mc-hint">
          Selects the strongest project-suited coding model (boosted by learned test &amp; edit wins) and builds a structured Code-mode execution plan.
        </p>

        <form className="mc-form" onSubmit={(e) => void handleGeneratePlan(e)}>
          <label className="mc-field">
            <span className="mc-label">Engineering Task</span>
            <textarea
              className="mc-textarea"
              rows={3}
              value={task}
              onChange={(e) => setTask(e.target.value)}
              placeholder="e.g. Add rate limiting to server/routes/chat.ts with unit tests and typecheck verification"
            />
          </label>
          <div className="mc-row" style={{ gap: '8px', alignItems: 'center' }}>
            <button type="submit" className="mc-btn mc-btn-primary" disabled={planBusy}>
              <Cpu size={14} aria-hidden="true" />
              {planBusy ? 'Planning…' : 'Generate Coding Plan'}
            </button>
          </div>
        </form>

        {planError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {planError}
          </div>
        )}

        {plan && (
          <div className="mc-form" style={{ marginTop: '12px' }}>
            {/* Selected Model & Learned Win Badge */}
            <div className="mc-row" style={{ flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <span className="mc-badge" data-tone="accent">
                <Cpu size={12} aria-hidden="true" />
                Model: <code className="mc-mono">{plan.modelSelection.selectedModel}</code>
              </span>
              <span className="mc-badge">
                Stack: <code className="mc-mono">{plan.modelSelection.projectStack}</code>
              </span>
              {plan.modelSelection.learnedFromHistory && (
                <span className="mc-badge" data-tone="good">
                  <Trophy size={12} aria-hidden="true" />
                  Learned win
                  {plan.modelSelection.learnedBonus > 0 ? ` (+${plan.modelSelection.learnedBonus})` : ''}
                  {plan.modelSelection.statSummary
                    ? ` · ${plan.modelSelection.statSummary.testsPassed} tests / ${plan.modelSelection.statSummary.editsKept} edits`
                    : ''}
                </span>
              )}
            </div>

            <p className="mc-hint">{plan.modelSelection.reason}</p>

            {/* Step-by-Step Engineering Plan */}
            <div className="mc-field">
              <span className="mc-label">Step-by-Step Engineering Plan</span>
              <ul className="mc-sublist">
                {plan.steps.map((step, idx) => (
                  <li key={step.phase}>
                    <strong>
                      {idx + 1}. [{step.phase.toUpperCase()}] {step.title}
                    </strong>
                    {' — '}
                    {step.detail}
                  </li>
                ))}
              </ul>
            </div>

            {/* Verification Commands */}
            <div className="mc-field">
              <span className="mc-label">
                <Terminal size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                Recommended Verification Commands
              </span>
              {plan.verifyCommands.length > 0 ? (
                <ul className="mc-sublist">
                  {plan.verifyCommands.map((cmd) => (
                    <li key={cmd}>
                      <CheckCircle2 size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: '6px' }} />
                      <code className="mc-mono">{cmd}</code>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mc-hint">No project scripts detected for automated verification.</p>
              )}
            </div>

            {/* Risk Checklist */}
            <div className="mc-field">
              <span className="mc-label">
                <ShieldAlert size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                Risk Checklist
              </span>
              <ul className="mc-sublist">
                {plan.riskChecklist.map((risk) => (
                  <li key={risk.id}>
                    <span className="mc-badge" data-tone={severityTone(risk.severity)} style={{ marginRight: '6px' }}>
                      {risk.severity}
                    </span>
                    <strong>{risk.title}:</strong> {risk.check}
                  </li>
                ))}
              </ul>
            </div>

            {/* Ready-to-run Code-mode Prompt */}
            <div className="mc-field">
              <div className="mc-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="mc-label">Ready-to-Run Code-Mode Prompt</span>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() => void handleCopyPrompt()}
                >
                  {copiedPrompt ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  {copiedPrompt ? 'Copied!' : 'Copy Code-Mode Prompt'}
                </button>
              </div>
              <textarea
                className="mc-textarea mc-mono"
                rows={7}
                readOnly
                value={plan.codeModePrompt}
              />
            </div>
          </div>
        )}
      </article>
    </div>
  );
}
