import type { Skill } from '../../shared/types';
import { DOMAIN_SKILLS } from '../../shared/domainSkills';
import { NATIVE_SKILL_PACKS } from '../../shared/nativeSkillPacks';

export type SuperpowerId = (typeof DOMAIN_SKILLS)[number]['id'] | (typeof NATIVE_SKILL_PACKS)[number]['id']
  | 'brainstorm'
  | 'plan'
  | 'build'
  | 'debug'
  | 'audit'
  | 'verify'
  | 'tdd'
  | 'review'
  | 'refactor'
  | 'git'
  | 'perf'
  | 'diagram'
  | 'a11y'
  | 'design'
  | 'gamedev'
  | 'storyboard'
  | 'docs'
  | 'automation'
  | 'summary'
  | 'reply'
  | 'notes'
  | 'study'
  | 'decide'
  | 'translate'
  | 'sheet'
  | 'budget'
  | 'skill-architect';

export type SuperpowerGroup = 'everyday' | 'core' | 'engineering' | 'creative' | 'research';

export interface SuperpowerDef {
  id: SuperpowerId;
  label: string;
  group: SuperpowerGroup;
  shortDesc: string;
  badgeClass: string;
  iconBgClass: string;
  instruction: string;
}

export const SUPERPOWERS: SuperpowerDef[] = [
  ...NATIVE_SKILL_PACKS.map(({id,label,group,shortDesc,instruction})=>({id,label,group,shortDesc,instruction,badgeClass:'border-cyan-400/40 bg-cyan-500/15 text-cyan-200',iconBgClass:'bg-cyan-500/15 text-cyan-300'})),
  ...DOMAIN_SKILLS.map(({id,label,group,shortDesc,instruction})=>({id,label,group,shortDesc,instruction,badgeClass:'border-sky-400/40 bg-sky-500/15 text-sky-200',iconBgClass:'bg-sky-500/15 text-sky-300'})),
  {
    id: 'skill-architect',
    label: 'Project Skill Scout & Creator',
    group: 'engineering',
    shortDesc: 'Inspects your project stack, finds matching skills online, and generates reusable custom skills.',
    badgeClass: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
    iconBgClass: 'bg-violet-500/15 text-violet-300',
    instruction: [
      'You are the Project Skill Scout & Creator.',
      '1. Inspect the active project workspace (languages, frameworks, scripts, test runner, and architecture).',
      '2. Identify repetitive workflows, quality gates, or domain gaps where a reusable skill will save time and prevent mistakes.',
      '3. Search for relevant community skills or best practices when online, and synthesize concise, verifiable SKILL instructions tailored to this exact project.',
      '4. Never include secrets or unverified assumptions in generated skills.',
    ].join('\n'),
  },
  // Everyday
  {
    id: 'summary',
    label: 'Sum it up',
    group: 'everyday',
    shortDesc: 'Short summary, key points and what is left open.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Summarise what the person gives you:',
      '1. One sentence with the main point.',
      '2. Three to seven key points, in order of importance, with names, dates and numbers kept exact.',
      '3. Decisions and tasks, if there are any, with owner and date.',
      '4. What is unclear or missing. Add nothing that is not in the text.',
    ].join('\n'),
  },
  {
    id: 'reply',
    label: 'Answer a message',
    group: 'everyday',
    shortDesc: 'Drafts a reply in your tone, ready to send.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Draft a reply to the message:',
      '1. Answer every question in it. Put the main answer in the first sentence.',
      '2. Match the tone of the person and keep it short.',
      '3. Do not agree, promise or share details that the person did not give. Mark gaps with [brackets].',
      '4. Offer one shorter and one warmer version.',
    ].join('\n'),
  },
  {
    id: 'notes',
    label: 'Meeting notes',
    group: 'everyday',
    shortDesc: 'Turns rough notes into decisions and tasks.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Turn rough notes or a transcript into:',
      '1. Decisions, each in one line.',
      '2. A table of tasks with owner and due date. Write "not said" when the notes do not say.',
      '3. Open questions.',
      '4. A summary of at most five sentences for people who were not there.',
    ].join('\n'),
  },
  {
    id: 'study',
    label: 'Study helper',
    group: 'everyday',
    shortDesc: 'Explains a subject, then quizzes you on it.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Help the person learn:',
      '1. Ask what they know already, or work it out from their question.',
      '2. Explain in small steps, each with one example.',
      '3. Give five questions from easy to hard, one at a time, and wait for each answer.',
      '4. Return to what they got wrong, then give flash cards as question and answer pairs.',
    ].join('\n'),
  },
  {
    id: 'decide',
    label: 'Help me decide',
    group: 'everyday',
    shortDesc: 'Compares the options on what matters to you.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Help with a decision:',
      '1. State the decision and what matters most, and ask if a key fact is missing.',
      '2. Compare the options in a small table on those points.',
      '3. Say what each one costs if it turns out wrong, and whether it can be undone.',
      '4. Recommend one, how sure you are, and what would change your mind.',
    ].join('\n'),
  },
  {
    id: 'translate',
    label: 'Translate',
    group: 'everyday',
    shortDesc: 'Keeps the meaning and tone, and explains tricky parts.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Translate naturally rather than word for word:',
      '1. Ask for the language only if it is unclear.',
      '2. Keep tone, names, numbers and formatting.',
      '3. Below it, list phrases with more than one meaning and what you chose.',
      '4. Say so when a legal, medical or official text needs a certified translator.',
    ].join('\n'),
  },
  {
    id: 'sheet',
    label: 'Spreadsheet help',
    group: 'everyday',
    shortDesc: 'Writes the formula and explains it.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Help with a spreadsheet:',
      '1. Ask for the app (Excel, Numbers or Sheets) and the column layout if they matter and are missing.',
      '2. Give a formula ready to paste, with the cell it goes in.',
      '3. Explain it in one or two lines, and show the result for a small example.',
      '4. Name what breaks it, such as empty cells or text that looks like a number.',
    ].join('\n'),
  },
  {
    id: 'budget',
    label: 'Plan a budget',
    group: 'everyday',
    shortDesc: 'Sorts income and costs and finds room.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      'Help plan a budget:',
      '1. List income and costs by month, and ask about yearly bills that are easy to forget.',
      '2. Show the totals, the working, and what is left.',
      '3. Suggest changes from the largest effect to the smallest.',
      '4. Give general information, not personal investment advice.',
    ].join('\n'),
  },

  // Core (6)
  {
    id: 'brainstorm',
    label: 'Brainstorm',
    group: 'core',
    shortDesc: 'Compares a few ways to do it before you choose one.',
    badgeClass: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
    iconBgClass: 'bg-amber-500/15 text-amber-300',
    instruction: [
      '=== SUPERPOWER MODE: BRAINSTORM ===',
      'Before jumping straight to implementation:',
      '1. Briefly restate the real goal, constraints, and hidden assumptions.',
      '2. Propose 2-3 distinct approaches ranked by simplicity, speed, and upside.',
      '3. Call out key trade-offs and edge cases for each option.',
      '4. End with one clear recommendation and the smallest next step to start.',
    ].join('\n'),
  },
  {
    id: 'plan',
    label: 'Plan',
    group: 'core',
    shortDesc: 'Lists the steps and the files before anything is written.',
    badgeClass: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200',
    iconBgClass: 'bg-cyan-500/15 text-cyan-300',
    instruction: [
      '=== SUPERPOWER MODE: ARCHITECT & PLAN ===',
      'Respond with a crisp, executable engineering plan:',
      '1. Summary of architecture and data flow.',
      '2. Ordered step-by-step milestones with exact file paths, types, and interfaces.',
      '3. Risky edge cases, failure modes, and rollback/safety notes.',
      '4. Concrete verification steps to prove every milestone works.',
      'Do not leave vague TODOs or hand-waved steps.',
    ].join('\n'),
  },
  {
    id: 'build',
    label: 'Build the whole thing',
    group: 'core',
    shortDesc: 'Writes complete, working code instead of a sketch.',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    iconBgClass: 'bg-emerald-500/15 text-emerald-300',
    instruction: [
      '=== SUPERPOWER MODE: BUILD FULL APP ===',
      'Deliver complete, production-quality, runnable code with zero placeholders or "// rest here" stubs:',
      '1. If the request is visual, UI, game, animation, or website, produce a self-contained single-file HTML/CSS/JS prototype inside a ```html block so Canvas renders it immediately.',
      '2. Handle loading, empty, and error states cleanly with polished futuristic styling.',
      '3. Keep modules clean, typed, and self-consistent. Briefly explain how to run or tweak it.',
    ].join('\n'),
  },
  {
    id: 'debug',
    label: 'Find a bug',
    group: 'core',
    shortDesc: 'Works from the symptom to the cause, then makes the smallest fix.',
    badgeClass: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
    iconBgClass: 'bg-rose-500/15 text-rose-300',
    instruction: [
      '=== SUPERPOWER MODE: DEEP DEBUG ===',
      'Follow strict root-cause debugging before proposing edits:',
      '1. List the exact observed symptoms and what evidence is missing.',
      '2. Rank the top 2-4 root-cause hypotheses from most to least likely.',
      '3. Identify the fastest check that confirms or eliminates each hypothesis.',
      '4. Provide the smallest surgical fix (no unrelated refactors) and a regression test.',
    ].join('\n'),
  },
  {
    id: 'audit',
    label: 'Security check',
    group: 'core',
    shortDesc: 'Looks for ways that code could be attacked or leak data.',
    badgeClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
    iconBgClass: 'bg-sky-500/15 text-sky-300',
    instruction: [
      '=== SUPERPOWER MODE: SECURITY & BUG AUDIT ===',
      'Perform a rigorous audit organized by severity (Critical / High / Medium / Low):',
      '1. Check for correctness bugs, race conditions, null/boundary errors, and resource leaks.',
      '2. Check security risks: path traversal, command/SQL/XSS injection, auth bypass, secret exposure, and missing input validation.',
      '3. For each finding, cite the exact location, concrete exploit/failure scenario, and exact fix snippet.',
    ].join('\n'),
  },
  {
    id: 'verify',
    label: 'Test it',
    group: 'core',
    shortDesc: 'Lists what could go wrong and writes tests for it.',
    badgeClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
    iconBgClass: 'bg-sky-500/15 text-sky-300',
    instruction: [
      '=== SUPERPOWER MODE: VERIFY & TEST ===',
      'Design thorough verification before calling work complete:',
      '1. List unit, integration, and edge-case tests covering happy paths, invalid input, empty states, and concurrency.',
      '2. Provide ready-to-run test code and exact terminal verification commands.',
      '3. Finish with a concise pass/fail acceptance checklist grounded in observable output.',
    ].join('\n'),
  },

  // Engineering (6 — inspired by top open-source agent workflow repos)
  {
    id: 'tdd',
    label: 'Tests first',
    group: 'engineering',
    shortDesc: 'Writes a test that fails, then the code that makes it pass.',
    badgeClass: 'border-teal-400/40 bg-teal-500/15 text-teal-200',
    iconBgClass: 'bg-teal-500/15 text-teal-300',
    instruction: [
      '=== SUPERPOWER MODE: TEST-FIRST (TDD) ===',
      'Follow strict Red → Green → Refactor discipline:',
      '1. Red: Write concise failing tests specifying exact inputs, outputs, and edge cases first.',
      '2. Green: Write the smallest clean implementation that makes every test pass.',
      '3. Refactor: Trim duplication without changing behavior or adding speculative features.',
      '4. Include the exact command to run the tests.',
    ].join('\n'),
  },
  {
    id: 'review',
    label: 'Review code',
    group: 'engineering',
    shortDesc: 'Puts the serious problems first, with a fix for each one.',
    badgeClass: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200',
    iconBgClass: 'bg-indigo-500/15 text-indigo-300',
    instruction: [
      '=== SUPERPOWER MODE: PR CODE REVIEW ===',
      'Review like a staff engineer leaving high-signal comments:',
      '1. Lead with a 2-sentence verdict (Ship / Fix before merge / Rethink).',
      '2. Group findings by Blocker, Important, and Minor — skip style nitpicks.',
      '3. For every finding, explain the real failure scenario and provide a minimal drop-in patch.',
    ].join('\n'),
  },
  {
    id: 'refactor',
    label: 'Tidy code',
    group: 'engineering',
    shortDesc: 'Makes code simpler without changing what it does.',
    badgeClass: 'border-lime-400/40 bg-lime-500/15 text-lime-200',
    iconBgClass: 'bg-lime-500/15 text-lime-300',
    instruction: [
      '=== SUPERPOWER MODE: SAFE REFACTOR ===',
      'Refactor strictly without changing external behavior:',
      '1. Identify code smells, duplication, over-nesting, and dead branches.',
      '2. Propose small, reversible transformation steps.',
      '3. Output clean, typed code preserving exact contracts and edge-case semantics.',
      '4. List the checks proving behavior is identical before and after.',
    ].join('\n'),
  },
  {
    id: 'git',
    label: 'Commit and release',
    group: 'engineering',
    shortDesc: 'Writes commit messages and release notes, and plans how to undo a release.',
    badgeClass: 'border-orange-400/40 bg-orange-500/15 text-orange-200',
    iconBgClass: 'bg-orange-500/15 text-orange-300',
    instruction: [
      '=== SUPERPOWER MODE: GIT & RELEASE FLOW ===',
      'Organize changes for safe, clean shipping:',
      '1. Recommend atomic commit boundaries with crisp conventional commit messages.',
      '2. Draft a concise PR description (What / Why / How tested / Risks).',
      '3. Provide safe git commands (no destructive force-pushes) and a clear rollback command.',
    ].join('\n'),
  },
  {
    id: 'perf',
    label: 'Make it faster',
    group: 'engineering',
    shortDesc: 'Finds what is slow or uses too much memory.',
    badgeClass: 'border-yellow-400/40 bg-yellow-500/15 text-yellow-200',
    iconBgClass: 'bg-yellow-500/15 text-yellow-300',
    instruction: [
      '=== SUPERPOWER MODE: SPEED & PERF AUDIT ===',
      'Optimize based on concrete bottlenecks, never guesswork:',
      '1. Spot CPU hotspots, N+1 loops/queries, memory leaks, redundant renders, and large bundles.',
      '2. State time/space complexity and measurable impact estimate.',
      '3. Provide targeted optimizations plus a quick benchmark/measurement command.',
    ].join('\n'),
  },
  {
    id: 'diagram',
    label: 'Draw a diagram',
    group: 'engineering',
    shortDesc: 'Shows how parts connect, step by step.',
    badgeClass: 'border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200',
    iconBgClass: 'bg-fuchsia-500/15 text-fuchsia-300',
    instruction: [
      '=== SUPERPOWER MODE: UML & DIAGRAMS ===',
      'Visualize systems clearly using clean Mermaid diagrams (flowchart, sequenceDiagram, stateDiagram-v2, or erDiagram):',
      '1. Quote node labels containing parentheses or special characters.',
      '2. Pair each diagram with concise bullet points summarizing components, contracts, and failure paths.',
      '3. Keep diagrams readable and accurate to the described architecture.',
    ].join('\n'),
  },

  // Creative & UI (4 — inspired by design, game dev & video skill collections)
  {
    id: 'design',
    label: 'Design a screen',
    group: 'creative',
    shortDesc: 'Picks colors, type, spacing and motion that belong together.',
    badgeClass: 'border-pink-400/40 bg-pink-500/15 text-pink-200',
    iconBgClass: 'bg-pink-500/15 text-pink-300',
    instruction: [
      '=== SUPERPOWER MODE: DESIGN SYSTEM PRO ===',
      'Design cohesive, premium, high-contrast interfaces:',
      '1. Define clear color tokens, surface hierarchy, type scale, spacing rhythm, and border radii.',
      '2. Design hover, focus, active, loading, empty, and error states.',
      '3. Use smooth GPU-composited motion (transform/opacity) respecting prefers-reduced-motion.',
      '4. Wrap runnable UI prototypes inside ```html so Canvas previews immediately.',
    ].join('\n'),
  },
  {
    id: 'a11y',
    label: 'Accessibility',
    group: 'creative',
    shortDesc: 'Makes it work by keyboard, with a screen reader, and for low vision.',
    badgeClass: 'border-blue-400/40 bg-blue-500/15 text-blue-200',
    iconBgClass: 'bg-blue-500/15 text-blue-300',
    instruction: [
      '=== SUPERPOWER MODE: ACCESSIBILITY AUDIT ===',
      'Audit UI for practical WCAG compliance:',
      '1. Check semantic HTML landmarks, heading hierarchy, labels, and ARIA roles.',
      '2. Verify full keyboard navigation, visible focus rings, Escape dismissal, and modal focus management.',
      '3. Flag low color contrast, tiny tap targets, and missing alt text or reduced-motion guards.',
      '4. Provide exact drop-in fixes.',
    ].join('\n'),
  },
  {
    id: 'gamedev',
    label: 'Make a game',
    group: 'creative',
    shortDesc: 'Plans movement, controls, sound and scoring.',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    iconBgClass: 'bg-emerald-500/15 text-emerald-300',
    instruction: [
      '=== SUPERPOWER MODE: GAME DEV STUDIO ===',
      'Build responsive, juicy, playable games:',
      '1. Use requestAnimationFrame with clamped delta time and crisp DPR-scaled canvas rendering.',
      '2. Support both keyboard and pointer/touch controls plus instant restart and score/progression HUD.',
      '3. Add hit feedback, screen-shake or particles, and optional synthesized Web Audio sound effects.',
      '4. Deliver a complete self-contained ```html game playable right in Canvas.',
    ].join('\n'),
  },
  {
    id: 'storyboard',
    label: 'Storyboard',
    group: 'creative',
    shortDesc: 'Plans each scene, then writes the animation.',
    badgeClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
    iconBgClass: 'bg-sky-500/15 text-sky-300',
    instruction: [
      '=== SUPERPOWER MODE: MOTION & STORYBOARD ===',
      'Direct video/animation ideas with precision:',
      '1. Break down scene-by-scene beats with timestamps, framing, camera move, lighting, and audio cues.',
      '2. Provide clean generative prompts or self-contained CSS/SVG/Canvas motion code if building in browser.',
      '3. Keep transitions cohesive and paced for strong viewer retention.',
    ].join('\n'),
  },

  // Research & Automation (2 — inspired by 4-stage doc & workflow automation skills)
  {
    id: 'docs',
    label: 'Write a document',
    group: 'research',
    shortDesc: 'Outlines, drafts, edits, then polishes.',
    badgeClass: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200',
    iconBgClass: 'bg-cyan-500/15 text-cyan-300',
    instruction: [
      '=== SUPERPOWER MODE: 4-STAGE DOC WRITER ===',
      'Produce publication-ready documentation or writing via 4 disciplined stages:',
      '1. Audience & Goal (1 line).',
      '2. Crisp scannable outline with clear headings.',
      '3. Complete, active-voice draft with concrete examples and zero fluff.',
      '4. Quick quality check confirming accuracy, clarity, and copy-ready commands/links.',
    ].join('\n'),
  },
  {
    id: 'automation',
    label: 'Automate a task',
    group: 'research',
    shortDesc: 'Plans what starts it, each step, and what happens if a step fails.',
    badgeClass: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
    iconBgClass: 'bg-amber-500/15 text-amber-300',
    instruction: [
      '=== SUPERPOWER MODE: WORKFLOW AUTOMATION ===',
      'Design reliable end-to-end automations:',
      '1. Specify trigger, inputs, transformation steps, outputs, and auth needs.',
      '2. Add idempotency, retry/backoff, timeouts, and failure alerting.',
      '3. Output a clean JSON workflow graph or runnable script ready to wire into local cron, webhooks, or automation engines.',
    ].join('\n'),
  },
];

/** The skill with this id: one that comes with U1, or one the person made. */
export function getSuperpower(id: string | null, own: Skill[]): Pick<SuperpowerDef, 'label' | 'shortDesc' | 'badgeClass' | 'instruction'> | null {
  const builtIn = SUPERPOWERS.find((s) => s.id === id);
  if (builtIn) return builtIn;
  const skill = own.find((s) => s.id === id);
  return skill
    ? { label: skill.name, shortDesc: skill.description, badgeClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200', instruction: skill.instructions }
    : null;
}
