import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCustomBotFromPrompt, detectBotCreationIntent } from '../server/botBuilder.js';

test('detectBotCreationIntent detects natural chat bot-building requests and ignores ordinary questions', () => {
  const trade = detectBotCreationIntent('build a bot to autonomously trade my funded accounts or crypto');
  assert.equal(trade.isBotRequest, true);
  assert.match(trade.goal, /autonomously trade my funded accounts or crypto/i);

  const research = detectBotCreationIntent('create a bot that monitors competitor pricing every morning');
  assert.equal(research.isBotRequest, true);
  assert.match(research.goal, /monitors competitor pricing/i);

  const normal = detectBotCreationIntent('What is the weather in Sydney today?');
  assert.equal(normal.isBotRequest, false);
});

test('buildCustomBotFromPrompt researches web sources and injects funded-account/crypto safety guardrails', async () => {
  const mockSearch = async (query: string) => ({
    provider: 'mock-web',
    sources: [
      {
        title: 'Prop Firm Drawdown & Risk Rules Guide',
        url: 'https://example.com/prop-risk',
        snippet: 'Always enforce daily loss limits and trailing drawdown caps before live execution.',
      },
      {
        title: 'Crypto Paper Trading API Best Practices',
        url: 'https://example.com/crypto-paper',
        snippet: 'Start on testnet/paper accounts and never store raw private keys in prompts.',
      },
    ],
  });

  const built = await buildCustomBotFromPrompt({
    prompt: 'build a bot to autonomously trade my funded accounts or crypto',
    blockOutside: false,
    searchFn: mockSearch,
  });

  assert.equal(built.researched, true);
  assert.equal(built.sources.length, 2);
  assert.ok(built.bot.id.length > 0);
  assert.ok(built.bot.name.length > 0);
  assert.match(built.bot.instructions, /simulation \/ paper-trading/i);
  assert.match(built.bot.instructions, /daily loss limit/i);
  assert.match(built.bot.instructions, /Prop Firm Drawdown/i);
});

test('buildCustomBotFromPrompt respects blockOutside=true without fabricating web sources', async () => {
  let called = false;
  const built = await buildCustomBotFromPrompt({
    prompt: 'make a bot to organize my music production samples',
    blockOutside: true,
    searchFn: async () => {
      called = true;
      return { provider: 'mock', sources: [] };
    },
  });

  assert.equal(called, false);
  assert.equal(built.researched, false);
  assert.equal(built.sources.length, 0);
  assert.match(built.bot.instructions, /organize my music production samples/i);
});
