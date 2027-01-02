import { useState } from 'react';
import { Bot as BotIcon, ChartNoAxesCombined, Wallet, HeartPulse, FlaskConical, Code2, Telescope, Palette, CalendarClock, Loader2, MessageSquare, Pencil, Trash2, Wand2 } from 'lucide-react';
import type { Bot } from '../../../../shared/types';
import { Badge, Empty } from '../../../ui';
import { BOT_DOMAINS, type BotDomain } from '../../../../shared/botDomains';
import { botProfileCategory, BOT_JOB_TITLES } from '../../../../shared/botIdentity';
import { BotProfileArt } from './BotProfileArt';
import { CatalogInstructions } from './CatalogInstructions';
import { LucidEvaluation } from './LucidEvaluation';

const DOMAIN_ICONS = { trading: ChartNoAxesCombined, finance: Wallet, health: HeartPulse, science: FlaskConical, coding: Code2, research: Telescope, creative: Palette, productivity: CalendarClock, general: BotIcon } as const;
const TEMPLATES: { domain: BotDomain; text: string }[] = [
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
  bots,
  matches,
  building,
  onBuild,
  onChat,
  onSchedule,
  onChange,
  onDelete,
}: {
  bots: Bot[];
  matches: Matches;
  building: boolean;
  onBuild: (goal: string) => Promise<boolean>;
  onChat: (bot: Bot) => void;
  onSchedule: (bot: Bot) => void;
  onChange: (bot: Bot) => void;
  onDelete: (bot: Bot) => void;
}) {
  const [goal, setGoal] = useState('');
  const [tradingBotId, setTradingBotId] = useState<string>();
  const tradingBot = bots.find(bot => bot.id === tradingBotId && botProfileCategory(bot) === 'trading');
  const shown = bots.filter((bot) => matches(bot.name, bot.description, bot.jobTitle ?? '', BOT_DOMAINS[botProfileCategory(bot)].label));
  return (
    <>
      {tradingBot && <Section title={tradingBot.name} note="This manual evaluation review belongs to the selected trading bot only."><LucidEvaluation key={tradingBot.id} /><button type="button" className="btn" onClick={() => setTradingBotId(undefined)}>Close trading review</button></Section>}
      <Section title="Build a bot" note="Say what it should do. U1 creates a specialist profile and, when permitted, searches for general domain references without sharing your original goal. Creating a bot does not start background work or grant permissions. You can also type “build a bot to …” in any chat.">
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
        <div className="cat-card-actions" aria-label="Bot starter ideas">
          {TEMPLATES.map(({domain, text}) => { const Icon = DOMAIN_ICONS[domain]; return <button key={text} type="button" className="btn quiet" disabled={building} onClick={() => setGoal(text)}><Icon size={16} /> {BOT_DOMAINS[domain].label}</button>; })}
        </div>
      </Section>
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
                badges={<><Badge>{BOT_DOMAINS[botProfileCategory(bot)].label}</Badge><Badge>Saved profile</Badge><Badge>Local artwork</Badge>{bot.instructions.includes('## Mandatory Trading & Risk Guardrails') && <Badge tone="ember">Paper trading only</Badge>}</>}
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
