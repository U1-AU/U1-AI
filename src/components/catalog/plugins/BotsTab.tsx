import { useState } from 'react';
import { Bot as BotIcon, ChartNoAxesCombined, Wallet, HeartPulse, FlaskConical, Code2, Telescope, Palette, CalendarClock, Loader2, MessageSquare, Pencil, Trash2, Wand2 } from 'lucide-react';
import type { Bot } from '../../../../shared/types';
import { Badge, Empty } from '../../../ui';
import { BOT_DOMAINS, type BotDomain } from '../../../../shared/botDomains';
import { botProfileCategory, BOT_JOB_TITLES, botProfileBio } from '../../../../shared/botIdentity';
import { BotProfileArt } from './BotProfileArt';
import { CommunityRadar } from './CommunityRadar';
import { BotPresetLibrary } from './BotPresetLibrary';
import type { Draft } from './Editor';
import { CatalogInstructions } from './CatalogInstructions';
import { LucidEvaluation } from './LucidEvaluation';

const DOMAIN_ICONS = { trading: ChartNoAxesCombined, finance: Wallet, health: HeartPulse, science: FlaskConical, coding: Code2, research: Telescope, creative: Palette, productivity: CalendarClock, general: BotIcon } as const;
const TEMPLATES: { domain: BotDomain; text: string; title?:string }[] = [
  {domain:'science',title:'Neuroscience analyst',text:'Build a neuroscience research assistant that compares human and animal evidence and sources; no diagnosis'},
  {domain:'research',title:'Data science analyst',text:'Build a data science agent that checks dataset quality, validates analyses and reports reproducible statistics'},
  {domain:'research',title:'Forensic analyst',text:'Build a forensic evidence agent for authorized records, provenance and chain of custody'},
  {domain:'research',title:'Legal researcher',text:'Build a legal research agent that identifies jurisdiction and verifies official legislation and cases; information only'},
  {domain:'research',title:'Historian',text:'Build a history research agent that distinguishes primary sources, chronology and disputed interpretation'},
  {domain:'coding',title:'Repository engineer',text:'Build a repository engineering agent that reviews GitHub projects and proposes small tested fixes'},
  {domain:'coding',title:'Supabase specialist',text:'Build a Supabase database agent that reviews schema, RLS, migrations and query performance in a test environment'},
  {domain:'coding',title:'Security reviewer',text:'Build a defensive security reviewer for my authorized code, with reproducible evidence and minimal tested patches'},
  {domain:'creative',title:'Design director',text:'Build a design agent that reviews real rendered interfaces, visual hierarchy and accessibility'},
  {domain:'productivity',title:'Career operations',text:'Build a career operations agent that researches job listings and drafts truthful applications for review'},
  {domain:'research',title:'Trend Radar',text:'Build a trend radar researcher that tracks measured technology and skill popularity from dated public sources'},
  { domain: 'health',title:'Health information guide', text:'Build a health information assistant that explains trusted public sources, flags uncertainty and prepares questions to ask a clinician; no diagnosis or prescriptions' },
  { domain: 'research', text: 'Research a topic using primary sources and compare findings' },
  { domain: 'coding', text: 'Review my repository, find bugs and propose tested fixes' },
  { domain: 'science', text: 'Review scientific literature and evaluate reproducibility' },
  { domain: 'finance', text: 'Review my budget and identify opportunities to save money' },
  { domain: 'trading', text: 'Analyse crypto market data and paper-test a risk-managed strategy' },
  { domain: 'trading', text: 'Prepare a Lucid funded evaluation research briefing, daily rule checks and reviewed market setups; no orders' },
  { domain: 'productivity', text: 'Organise my tasks and suggest practical next steps' },
];
import { Card, Grid, Note, SearchField, Section } from '../parts';

type Matches = (...texts: string[]) => boolean;

/** A bot's own mark: its first letter on its own colour. */
function BotMark({ bot }: { bot: Bot }) {
  const Icon = DOMAIN_ICONS[botProfileCategory(bot)];
  return (
    <span className="cat-logo cat-bot-mark" data-size="l" style={{ '--hue': bot.hue ?? 250 } as React.CSSProperties} aria-hidden="true">
      <BotProfileArt bot={bot} Icon={Icon} />
    </span>
  );
}

/** Bots: helpers with their own instructions and model, built from a sentence. */
export function BotsTab({
  conversationId,
  bots,
  matches,
  building,
  onBuild,
  onReviewPreset,
  onChat,
  onSchedule,
  onChange,
  onDelete,
}: {
  conversationId?:string;
  bots: Bot[];
  matches: Matches;
  building: boolean;
  onBuild: (goal: string) => Promise<boolean>;
  onReviewPreset: (draft: Draft) => void;
  onChat: (bot: Bot) => void;
  onSchedule: (bot: Bot) => void;
  onChange: (bot: Bot) => void;
  onDelete: (bot: Bot) => void;
}) {
  const [goal, setGoal] = useState('');
  const [tradingBotId, setTradingBotId] = useState<string>();
  const tradingBot = bots.find(bot => bot.id === tradingBotId && botProfileCategory(bot) === 'trading');
  const shown = bots.filter((bot) => matches(bot.name, bot.description, bot.jobTitle ?? '', botProfileBio(bot), BOT_DOMAINS[botProfileCategory(bot)].label));
  return (
    <>
      <CommunityRadar conversationId={conversationId} initialKind="bots" onDraft={repo=>setGoal('Build a U1 research assistant that assesses the public repository '+repo+' using original sources, compares documented features and safety boundaries, and suggests first-party workflows. Do not download or execute external code.')} />
      {tradingBot && <Section title={tradingBot.name} note="This manual evaluation review belongs to the selected trading bot only."><LucidEvaluation key={tradingBot.id} /><button type="button" className="btn" onClick={() => setTradingBotId(undefined)}>Close trading review</button></Section>}
      <Section title="Build an AI agent or bot" note="Say what it should do. U1 creates a specialist profile and, when permitted, searches for general domain references without sharing your original goal. Creating a bot does not start background work or grant permissions. You can also type “build a bot to …” in any chat.">
        <SearchField
          label="Describe any bot you want U1 AI to build"
          placeholder="Build a bot to…"
          value={goal}
          onChange={setGoal}
          onSubmit={() => void onBuild(goal.trim()).then((done) => done && setGoal(''))}
        >
          <button type="submit" className="btn primary" disabled={building || goal.trim().length < 3}>
            {building ? <Loader2 className="cat-spin" /> : <Wand2 />}
            {building ? 'Looking it up and building…' : 'Build it'}
          </button>
        </SearchField>
        <h4>U1 built-in agent templates · available offline</h4>
        <div className="cat-card-actions" aria-label="Bot starter ideas">
          {TEMPLATES.map(({domain, text,title}) => { const Icon = DOMAIN_ICONS[domain]; return <button key={text} type="button" className="btn quiet" disabled={building} onClick={() => setGoal(text)}><Icon size={16} /> {title||BOT_DOMAINS[domain].label}</button>; })}
        </div>
      </Section>
      <BotPresetLibrary matches={matches} onReview={onReviewPreset} />
      {bots.length === 0 ? (
        <div className="cat-empty-hero">
          <Empty icon={BotIcon} title="No bots yet">
            Describe a job above, or say “build a bot to …” in any chat.
          </Empty>
        </div>
      ) : (
        <Section title="Your bots">
          <Grid label="Your bots">
            {shown.map((bot, index) => (
              <Card
                key={bot.id}
                index={index}
                on
                className="cat-bot"
                logo={<BotMark bot={bot} />}
                title={bot.name}
                badges={<><Badge>{BOT_DOMAINS[botProfileCategory(bot)].label}</Badge><Badge>Profile saved</Badge><Badge>Local artwork</Badge>{bot.instructions.includes('## Mandatory Trading & Risk Guardrails') && <Badge tone="ember">Paper trading only</Badge>}</>}
                more={<CatalogInstructions instructions={bot.instructions} />}
                by={(bot.plugin ?? bot.from?.pack) ? `From ${bot.plugin ?? bot.from!.pack}` : bot.model ? `Uses ${bot.model}` : 'Uses the model in use'}
                actions={
                  <>
                    <button type="button" className="btn primary" onClick={() => onChat(bot)}>
                      <MessageSquare /> Chat
                    </button>
                    <button type="button" className="btn" onClick={() => onSchedule(bot)}><CalendarClock /> Schedule</button>
                    {botProfileCategory(bot) === 'trading' && <button type="button" className="btn" onClick={() => setTradingBotId(bot.id)}><ChartNoAxesCombined /> Lucid risk review</button>}
                    {!bot.plugin && (
                      <span className="cat-card-tools">
                        <button type="button" className="cat-icon-btn" aria-label={`Change ${bot.name}`} title="Change" onClick={() => onChange(bot)}>
                          <Pencil />
                        </button>
                        <button type="button" className="cat-icon-btn" data-danger aria-label={`Delete ${bot.name}`} title="Delete" onClick={() => onDelete(bot)}>
                          <Trash2 />
                        </button>
                      </span>
                    )}
                  </>
                }
              >
                <p className="cat-clamp"><strong>{bot.jobTitle || BOT_JOB_TITLES[botProfileCategory(bot)]}</strong></p>
                <p className="bot-profile-bio">{botProfileBio(bot)}</p>
                {bot.description && <p className="cat-clamp">{bot.description}</p>}
                <p className="cat-clamp">Suggested review: {BOT_DOMAINS[botProfileCategory(bot)].permission}. No new permissions are granted by this profile.</p>
              </Card>
            ))}
          </Grid>
          {!shown.length && <Note>No bot matches.</Note>}
        </Section>
      )}
    </>
  );
}
