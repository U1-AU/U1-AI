import type { Conversation } from '../shared/types.js';
import type { ProviderToolSpec } from './providers.js';
import { forPerson, pluginSkills } from './plugins.js';
import { ownSkillFiles, type SkillFile } from './skillFiles.js';

/** The skills that a model may pick by itself: from plugins that are on, from the project, and from this person's own folders. */

const recent = new Map<string, { at: number; found: SkillFile[] }>();
function ownFiles(project: string | null): SkillFile[] {
  const saved = recent.get(project ?? '');
  if (saved && Date.now() - saved.at < 10_000) return saved.found;
  const found = ownSkillFiles(project);
  if (recent.size > 20) recent.clear();
  recent.set(project ?? '', { at: Date.now(), found });
  return found;
}

export const skillsIn = (project: string | null): SkillFile[] => [...ownFiles(project), ...pluginSkills()];

/** The tool with a list of names, in at most `budget` characters. Undefined when there are no skills. */
export function skillTool(conversation: Pick<Conversation, 'workspacePath'>, budget: number): ProviderToolSpec | undefined {
  const skills = skillsIn(conversation.workspacePath).filter((skill) => !skill.byHand);
  if (!skills.length) return undefined;
  const about = Math.max(40, Math.min(240, Math.floor(budget / skills.length) - 40));
  let list = '';
  for (const skill of skills) {
    const line = `\n- ${skill.name}: ${skill.about.slice(0, about)}`;
    if (list.length + line.length > budget) break;
    list += line;
  }
  return {
    type: 'function',
    function: {
      name: 'use_skill',
      description: `Read the instructions of a skill before you start work that it fits, then follow them. Other texts may call this the Skill tool. Skills:${list}`,
      parameters: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: 'The name of the skill, exactly as in the list.' } } },
    },
  };
}

export function readSkill(conversation: Pick<Conversation, 'workspacePath'>, name: string): SkillFile {
  const wanted = name.trim().replace(/^\//, '').toLowerCase();
  const skills = skillsIn(conversation.workspacePath);
  // Texts of a plugin often leave out its name.
  const found = skills.find((skill) => skill.name.toLowerCase() === wanted) ?? skills.find((skill) => skill.name.toLowerCase().endsWith(`:${wanted}`));
  if (!found) throw new Error(`There is no skill named ${name.slice(0, 80)}.`);
  return { ...found, text: forPerson(found) };
}
