import { useState } from 'react';
import { Download, Loader2, Pencil, Trash2, Wand2 } from 'lucide-react';
import type { Skill } from '../../../../shared/types';
import type { FoundSkill } from '../../../../shared/connectors';
import { ONLINE_SKILLS } from '../../../lib/starters';
import { SUPERPOWERS } from '../../../lib/superpowers';
import { Badge } from '../../../ui';
import { Card, Grid, LogoTile, Note, Pills, SearchField, Section } from '../parts';

type Matches = (...texts: string[]) => boolean;

/** Skills: ways of working for one chat, kept here or downloaded from GitHub. */
export function SkillsTab({
  skills,
  matches,
  getting,
  found,
  onUse,
  onChange,
  onDelete,
  onDiscover,
  discovering,
  onDownload,
  onClearFound,
}: {
  skills: Skill[];
  matches: Matches;
  getting: string;
  found: FoundSkill[] | null;
  onUse: (id: string) => void;
  onChange: (skill: Skill) => void;
  onDelete: (skill: Skill) => void;
  onDiscover: (focus: string) => Promise<boolean>;
  discovering: boolean;
  onDownload: (from: string, known?: { name: string; about: string }) => void;
  onClearFound: () => void;
}) {
  const [online, setOnline] = useState(false);
  const [focus, setFocus] = useState('');
  const [link, setLink] = useState('');
  const onlineSkills = ONLINE_SKILLS.filter((skill) => matches(skill.name, skill.about, skill.by) && !skills.some((item) => item.name === skill.name));
  const mine = skills.filter((skill) => matches(skill.name, skill.description));
  const builtIn = SUPERPOWERS.filter((skill) => matches(skill.label, skill.shortDesc));
  return (
    <>
      <Note>A skill is a way of working for one chat. Pick one here, or under Options in the message box.</Note>
      <Pills
        label="Where skills come from"
        items={[
          { id: 'here', label: 'On this computer' },
          { id: 'online', label: 'From GitHub', logo: 'github' },
        ]}
        value={online ? 'online' : 'here'}
        onChange={(id) => setOnline(id === 'online')}
      />
      {!online ? (
        <>
          <Section title="Made for your project" note="U1 reads the project that is open and writes skills that fit it.">
            <SearchField
              label="Project skill focus"
              placeholder="What to focus on, if anything, such as API security or React tests"
              value={focus}
              onChange={setFocus}
              onSubmit={() => void onDiscover(focus).then((done) => done && setFocus(''))}
            >
              <button type="submit" className="btn primary" disabled={discovering}>
                {discovering ? <Loader2 className="cat-spin" /> : <Wand2 />}
                {discovering ? 'Reading the project…' : 'Make project skills'}
              </button>
            </SearchField>
          </Section>
          <Section title="Your skills">
            <Grid label="Your skills">
              {mine.map((skill, index) => (
                <Card
                  key={skill.id}
                  index={index}
                  on
                  logo={<LogoTile of={[skill.name]} size="l" fallback={<Wand2 />} />}
                  title={skill.name}
                  by={(skill.plugin ?? skill.from?.pack) ? `From ${skill.plugin ?? skill.from!.pack}` : 'Yours'}
                  actions={
                    <>
                      <button type="button" className="btn" onClick={() => onUse(skill.id)}>
                        Use
                      </button>
                      {!skill.plugin && (
                        <span className="cat-card-tools">
                          <button type="button" className="cat-icon-btn" aria-label={`Change ${skill.name}`} title="Change" onClick={() => onChange(skill)}>
                            <Pencil />
                          </button>
                          <button type="button" className="cat-icon-btn" data-danger aria-label={`Delete ${skill.name}`} title="Delete" onClick={() => onDelete(skill)}>
                            <Trash2 />
                          </button>
                        </span>
                      )}
                    </>
                  }
                >
                  {skill.description && <p className="cat-clamp">{skill.description}</p>}
                </Card>
              ))}
              {builtIn.map((skill, index) => (
                <Card
                  key={skill.id}
                  index={mine.length + index}
                  logo={<LogoTile of={[skill.id, skill.label]} size="l" fallback={<Wand2 />} />}
                  title={skill.label}
                  by="Comes with U1"
                  actions={
                    <button type="button" className="btn" onClick={() => onUse(skill.id)}>
                      Use
                    </button>
                  }
                >
                  <p className="cat-clamp">{skill.shortDesc}</p>
                </Card>
              ))}
            </Grid>
            {!mine.length && !builtIn.length && <Note>No skill matches.</Note>}
          </Section>
        </>
      ) : (
        <>
          <SearchField
            label="Link to a skill"
            placeholder="Paste a link to a skill or a repository"
            value={link}
            onChange={setLink}
            onSubmit={() => {
              if (!link.trim()) return;
              onClearFound();
              onDownload(link);
            }}
          >
            <button className="btn primary" disabled={Boolean(getting) || !link.trim()}>
              {getting === link && getting ? <Loader2 className="cat-spin" /> : <Download />}
              Get it
            </button>
          </SearchField>
          {found && (
            <Section title="Skills at this link">
              <Pills label="Skills at this link" items={found.map((skill) => ({ id: skill.link, label: skill.name }))} value={[]} onChange={(id) => !getting && onDownload(id)} />
            </Section>
          )}
          <Grid label="Skills on GitHub">
            {onlineSkills.map((skill, index) => (
              <Card
                key={skill.link}
                index={index}
                logo={<LogoTile of={[skill.name, skill.by]} size="l" fallback={<Wand2 />} />}
                title={skill.name}
                by={`By ${skill.by}`}
                badges={<Badge>GitHub</Badge>}
                actions={
                  <button type="button" className="btn" disabled={Boolean(getting)} onClick={() => onDownload(skill.link, skill)}>
                    {getting === skill.link ? <Loader2 className="cat-spin" /> : <Download />}
                    {getting === skill.link ? 'Getting it…' : 'Get'}
                  </button>
                }
              >
                <p className="cat-clamp">{skill.about}</p>
              </Card>
            ))}
          </Grid>
        </>
      )}
    </>
  );
}
