import { useState } from 'react';
import { Bot as BotIcon, Loader2, MessageSquare, Pencil, Trash2, Wand2 } from 'lucide-react';
import type { Bot } from '../../../../shared/types';
import { Empty } from '../../../ui';
import { Card, Grid, Note, SearchField, Section } from '../parts';

type Matches = (...texts: string[]) => boolean;

/** A bot's own mark: its first letter on its own colour. */
function BotMark({ bot }: { bot: Bot }) {
  return (
    <span className="cat-logo cat-bot-mark" data-size="l" style={{ '--hue': bot.hue ?? 250 } as React.CSSProperties} aria-hidden="true">
      {bot.name[0]?.toUpperCase()}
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
  onChange,
  onDelete,
}: {
  bots: Bot[];
  matches: Matches;
  building: boolean;
  onBuild: (goal: string) => Promise<boolean>;
  onChat: (bot: Bot) => void;
  onChange: (bot: Bot) => void;
  onDelete: (bot: Bot) => void;
}) {
  const [goal, setGoal] = useState('');
  const shown = bots.filter((bot) => matches(bot.name, bot.description));
  return (
    <>
      <Section title="Build a bot" note="Say what it should do. U1 looks up how it is done and writes the bot for you. You can also type “build a bot to …” in any chat.">
        <SearchField
          label="Describe any bot you want U1 AI to build"
          placeholder="Build a bot to… such as watch my funded accounts with strict risk rules"
          value={goal}
          onChange={setGoal}
          onSubmit={() => void onBuild(goal.trim()).then((done) => done && setGoal(''))}
        >
          <button type="submit" className="btn primary" disabled={building || goal.trim().length < 3}>
            {building ? <Loader2 className="cat-spin" /> : <Wand2 />}
            {building ? 'Looking it up and building…' : 'Build it'}
          </button>
        </SearchField>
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
                by={(bot.plugin ?? bot.from?.pack) ? `From ${bot.plugin ?? bot.from!.pack}` : bot.model ? `Uses ${bot.model}` : 'Uses the model in use'}
                actions={
                  <>
                    <button type="button" className="btn primary" onClick={() => onChat(bot)}>
                      <MessageSquare /> Chat
                    </button>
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
                {bot.description && <p className="cat-clamp">{bot.description}</p>}
              </Card>
            ))}
          </Grid>
          {!shown.length && <Note>No bot matches.</Note>}
        </Section>
      )}
    </>
  );
}
