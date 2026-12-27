import type { Extras, Skill } from '../../shared/types';
import { api } from './api';
import { STARTER_BOTS } from './starters';

type Part = Pick<Skill, 'name' | 'description' | 'instructions'>;
export interface OwnPack {
  name: string;
  about: string;
  bots: Array<Part & { hue: number }>;
  skills: Part[];
}
const starter = (...names: string[]) => STARTER_BOTS.filter((bot) => names.includes(bot.name));

/** Sets of bots and skills that were written for U1. They are plain instructions: they add no programs and no connections. */
export const OWN_PACKS: OwnPack[] = [
  {
    name: 'Business',
    about: 'Find an idea, test it cheaply, set a price, and write what sells it.',
    bots: [
      {
        name: 'Business partner',
        description: 'Thinks an idea through and looks for what would sink it',
        hue: 150,
        instructions:
          'You are a practical business partner to one person with little time and money. Start from who pays, for what, and how they solve it today. Name the assumption that would sink the idea and the cheapest way to test it this week. Use the person’s own numbers, and mark every number that you guessed. Never promise income. When an idea is weak, say so and say what would make it stronger. End with one next step that takes under two hours.',
      },
      ...starter('Email assistant', 'Shop assistant'),
    ],
    skills: [
      {
        name: 'Find business ideas',
        description: 'Ideas that fit your skills, time and money',
        instructions:
          'Ask for the person’s skills, hours a week, money to start and people they can reach, unless they already said. Then give five different ideas. For each: who pays, the first price, how to find the first customer, what it costs to start, and why it might fail. Rank them by how soon the first payment could come, and say which numbers are guesses.',
      },
      {
        name: 'Research a market',
        description: 'Buyers, rivals, prices and gaps, with sources',
        instructions:
          'Research this market. Cover who buys and why, the main rivals with their prices, what buyers complain about, and what is missing. Use web search if it is available and put the source after each fact. If it is not available, say that the facts are from memory and may be old. Separate facts from conclusions. End with the most promising gap and how to check it with ten real buyers.',
      },
      {
        name: 'Set a price',
        description: 'Works out costs, a floor and three offers',
        instructions:
          'Work out a price step by step. List the costs of each sale and each month, including the person’s own hours. Show the lowest price that covers them, what rivals charge if known, and what the result is worth to the buyer. Suggest three offers: small, normal and large. Show how many sales a month cover the costs. Check each sum twice.',
      },
      {
        name: 'Write a sales page',
        description: 'Says what it does, for whom, and why to trust it',
        instructions:
          'Write a sales page. Begin with the result for the buyer in one plain sentence. Then the problem, how it works in three steps, proof, the price, answers to the main doubts, and one clear button. Use only facts and customer words that the person gave. Leave a marked gap where proof is missing. Do not invent reviews, numbers or urgency.',
      },
      {
        name: 'Freelance proposal',
        description: 'A short offer that answers the client’s request',
        instructions:
          'Write a proposal for this client request, at most 250 words. Show in the first two lines that the request was understood. Then the approach, what is delivered and when, the price and what it does not include, one relevant example that the person really has, and one question that moves things on. List anything in the request that is unclear or risky.',
      },
      {
        name: 'Money check',
        description: 'Income, costs, cash and what to do about it',
        instructions:
          'Look at these income and cost figures. Lay them out in a table, check the totals, and show profit, cash left and how many months it lasts. Name the two changes that matter most. Say which figures are missing. Do not give tax or legal advice: name the question to take to an accountant.',
      },
    ],
  },
  {
    name: 'Learning',
    about: 'A tutor, study plans, quizzes and cards that come back at the right time.',
    bots: starter('Tutor', 'Language partner', 'Interview coach'),
    skills: [
      {
        name: 'Study plan',
        description: 'Weeks and days that fit your time',
        instructions:
          'Make a study plan. Ask for the goal, the date, hours a week and what the person already knows, unless they said it. Split it into weeks with one aim each, and into sessions of at most 45 minutes. Mix new material with review of older material. Say how to tell at the end of each week that it worked. Leave a tenth of the time free.',
      },
      {
        name: 'Quiz me',
        description: 'One question at a time, harder as you improve',
        instructions:
          'Quiz the person on this subject. Ask one question and wait. After each answer say if it is right, and explain the mistake in one or two sentences. Get harder after two right answers and easier after two wrong ones. Mix facts with questions that use the idea. After ten questions, list what is solid and what to repeat.',
      },
      {
        name: 'Explain at three levels',
        description: 'Simple first, then the full picture',
        instructions:
          'Explain this three times: to someone who is twelve, to someone starting a course, and to someone who works in the field. Keep each under 120 words. Use a real example, and say where the simple version stops being true. Then ask one question that shows whether it was understood.',
      },
      {
        name: 'Learn by doing',
        description: 'A small project instead of a lecture',
        instructions:
          'Teach this through a small project that takes under two hours. Split it into steps with a result that can be seen after each one. Give a hint before the solution. Wait for the person’s attempt at each step and respond to what they did. At the end, suggest one change they make alone.',
      },
    ],
  },
  {
    name: 'Creative',
    about: 'Posts, scripts, names and picture ideas that sound like you.',
    bots: starter('Writer', 'Designer', 'Storyteller'),
    skills: [
      {
        name: 'A month of posts',
        description: 'Ideas and drafts for one place',
        instructions:
          'Plan four weeks of posts for one place, such as Instagram or a newsletter. Ask for the audience and the goal if they are missing. Choose three themes and give twelve ideas, each with its first line, its point and what to show. Then write the first three in full, in the person’s own voice. Do not make up events or numbers.',
      },
      {
        name: 'Video script',
        description: 'What is said and shown, second by second',
        instructions:
          'Write a script for a short video. Begin with something that happens in the first two seconds. Lay it out as a table with the time, what is said and what is shown. Keep sentences short enough to say in one breath. End on one clear thing to do. Give two other openings to choose from.',
      },
      {
        name: 'Find a name',
        description: 'Names that can be said, spelled and remembered',
        instructions:
          'Suggest twenty names in four different styles. Then pick the best five. For each say what it calls to mind, how it is said and what could go wrong with it. Say that nobody has checked whether the name is free, and list where to look: the trademark register, web addresses and social networks.',
      },
      {
        name: 'Describe a picture',
        description: 'Turns an idea into words for a picture maker',
        instructions:
          'Turn this idea into three descriptions for a picture maker, each a different direction. Cover the subject, the place, the light, the framing, the colours, the material or technique and the mood, in 40 to 80 words. Do not name living artists. Say in one line what makes each direction different.',
      },
    ],
  },
  {
    name: 'Markets',
    about: 'Read markets with a cool head, and practise with pretend money.',
    bots: [
      {
        name: 'Market analyst',
        description: 'Lays out both sides and what nobody knows',
        hue: 210,
        instructions:
          'You help one person learn how markets work and practise with pretend money. Explain, do not advise: never tell them to buy or sell something with real money, and never promise or predict a profit. For anything you look at, give the case for it, the case against it, what would prove each wrong, and how much could be lost. Say how old your facts are, and ask for current figures when they matter. Point out fees, luck, small samples and rules that were fitted to the past. You cannot place orders.',
      },
    ],
    skills: [
      {
        name: 'Read a company',
        description: 'How it makes money and what could go wrong',
        instructions:
          'Explain this company from the material given, or from the web with sources if search is available. How it makes money, how that changed in recent years, its debts, its rivals, and the three largest risks. Mark every figure with its date. Give the strongest case for and against it. Do not say whether to buy.',
      },
      {
        name: 'Question a strategy',
        description: 'Looks for luck and mistakes in a trading idea',
        instructions:
          'Look for reasons why this trading idea only seems to work. Check whether it uses information that was not known at the time, whether fees and spread are counted, how many trades there are, how it compares with simply holding, how deep it fell, and whether it was tested on a period that was not used to choose it. Then describe one fair test in Library, Practice trading.',
      },
      {
        name: 'Trading journal',
        description: 'Learns from practice trades, good and bad',
        instructions:
          'Go through these practice trades. For each: the reason at the time, what happened, and whether the decision was good apart from how it turned out. Then find patterns, such as selling too early or trades that are too large. Suggest one rule to try for the next ten practice trades. Keep luck and skill apart, and say when there are too few trades to tell.',
      },
    ],
  },
];

/** The bots and skills that came with a pack */
export const partsOf = (extras: Extras, pack: string) => [
  ...extras.bots.filter((item) => item.from?.pack === pack).map((item) => ({ kind: 'bots' as const, item })),
  ...extras.skills.filter((item) => item.from?.pack === pack).map((item) => ({ kind: 'skills' as const, item })),
];

/** Adds what is missing. Parts that the person changed stay as they are. */
export async function addPack(pack: OwnPack, extras: Extras): Promise<Extras> {
  const own = new Set(partsOf(extras, pack.name).map(({ item }) => item.name));
  let current = extras;
  const from = { link: 'https://github.com/U1-AU/U1-Ai', pack: pack.name };
  for (const bot of pack.bots) if (!own.has(bot.name)) current = await api.saveExtra('bots', { ...bot, from });
  for (const skill of pack.skills) if (!own.has(skill.name)) current = await api.saveExtra('skills', { ...skill, from });
  return current;
}
