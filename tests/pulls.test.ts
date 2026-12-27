import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromList, packConnectors, packItems, readVersions } from '../server/pulls.js';
import { bestPassages, checkReferences, onTopic, readQuestions } from '../server/research.js';
import { checkTrial } from '../server/trial.js';
import { handoffText } from '../shared/handoff.js';
import { findFiles, wordAt } from '../src/lib/mentions.js';
import type { Conversation } from '../shared/types.js';

const row = (tag: string, digest: string, size: string) =>
  `<a href="/library/qwen3.5:${tag}"><span>${tag}</span></a><p><span>${digest}</span> • ${size} • 256K context window • Text, Image input</p>`.repeat(2);

test('the versions of a model are read once each, without those that this computer cannot run', () => {
  const page = row('latest', 'aaaaaaaaaaaa', '6.6GB') + row('9b', 'aaaaaaaaaaaa', '6.6GB') + row('27b-q8_0', 'bbbbbbbbbbbb', '30GB') + row('9b-mlx', 'cccccccccccc', '7GB') + row('big-cloud', 'dddddddddddd', '-');
  const names = (apple: boolean) => readVersions(page, 'library/qwen3.5', apple).map((option) => option.name);
  assert.deepEqual(names(false), ['qwen3.5:9b', 'qwen3.5:27b-q8_0']);
  assert.deepEqual(names(true), ['qwen3.5:9b', 'qwen3.5:27b-q8_0', 'qwen3.5:9b-mlx']);
  const [plain, large] = readVersions(page, 'library/qwen3.5', false);
  assert.deepEqual([plain.sizeBytes, plain.quant, plain.context], [6.6e9, undefined, '256K']);
  assert.equal(large.quant, 'Q8_0');
});

test('a size that depends on the computer becomes the one that will be downloaded', () => {
  const page = row('9b', 'aaaaaaaaaaaa', '6.6GB - 7.6GB') + row('9b-q4_K_M', 'bbbbbbbbbbbb', '6.6GB') + row('4b', 'cccccccccccc', '3.4GB - 4.0GB');
  const sizes = (apple: boolean) => readVersions(page, 'library/qwen3.5', apple).map((option) => option.sizeBytes);
  assert.deepEqual(sizes(false), [6.6e9, 6.6e9, 4e9]);
  assert.deepEqual(sizes(true), [7.6e9, 6.6e9, 4e9]);
});

test('a plugin list gives links that stay on GitHub', () => {
  const list = { repo: 'maker/list', by: 'Maker' };
  assert.equal(fromList({ name: 'my-tool', source: './plugins/my-tool' }, list)?.link, 'https://github.com/maker/list/tree/HEAD/plugins/my-tool');
  assert.equal(fromList({ name: 'my-tool', source: './plugins/my-tool' }, list)?.name, 'My tool');
  assert.equal(fromList({ name: 'x', source: { source: 'url', url: 'https://github.com/a/b.git', sha: 'abc' } }, list)?.link, 'https://github.com/a/b/tree/abc');
  assert.equal(fromList({ name: 'x', source: { source: 'url', url: 'https://elsewhere.example/a/b' } }, list), undefined);
  assert.equal(fromList({ name: 'x', source: '../../other' }, list), undefined);
});

test('a plugin gives its skills, bots and commands, and nothing from its neighbours', () => {
  const files = ['a/skills/look-first/SKILL.md', 'a/agents/helper.md', 'a/commands/ship.md', 'a/README.md', 'a/hooks/run.sh', 'b/agents/other.md'];
  const found = packItems(files, 'a', undefined, (file) => file).map((item) => [item.kind, item.name]);
  assert.deepEqual(found, [['skill', 'Look first'], ['bot', 'Helper'], ['command', 'Ship']]);
  assert.deepEqual(packItems(files, '', ['a/skills/look-first'], (file) => file).length, 1);
});

test('a connector that needs files of the plugin is left out', () => {
  const found = packConnectors(
    JSON.stringify({ mcpServers: { web: { type: 'http', url: 'https://mcp.example.com/x' }, own: { command: '${CLAUDE_PLUGIN_ROOT}/run' }, odd: { command: 'npx', args: ['-y', 'a b; rm x'], env: { TOKEN: '' } }, plain: { url: 'http://example.com' } } }),
    '',
  );
  assert.deepEqual(found.map((item) => [item.name, item.target]), [['web', 'https://mcp.example.com/x'], ['odd', "npx -y 'a b; rm x'"]]);
  assert.deepEqual(found[1].keys?.map((key) => key.name), ['TOKEN']);
  assert.deepEqual(packConnectors('not json', ''), []);
});

test('research reads questions in any form, picks fitting passages and drops invented sources', () => {
  assert.deepEqual(readQuestions('Here: ["How fast is it?", "How fast is it?", "What does it cost?"]', 5), ['How fast is it?', 'What does it cost?']);
  assert.deepEqual(readQuestions('1. How fast is it?\n- What does it cost?\nThanks', 5), ['How fast is it?', 'What does it cost?']);
  const page = `${'filler text here. '.repeat(100)}The solar panel costs 90 dollars. ${'more filler here. '.repeat(100)}`;
  assert.match(bestPassages(page, 'What does a solar panel cost?', 800), /90 dollars/);
  assert.equal(checkReferences('Yes [1], no [7], both [2, 9].', 2), 'Yes [1], no, both [2].');
  assert.equal(checkReferences('See [1](https://a.example).', 0), 'See [1](https://a.example).');
});

test('the test job is judged by its files', () => {
  const files: Record<string, string> = { 'menu.json': '{"coffee":4.5,"tea":4,"cake":6}', 'total.txt': '18.50\n', 'orders.txt': 'coffee\ntea\ntea\ncake\n', 'README.md': '# Cafe\n\nPrices are in menu.json. Each line in orders.txt is one sale.\n' };
  assert.deepEqual(checkTrial((name) => files[name]).map((part) => part.done), [true, true, true]);
  assert.deepEqual(checkTrial((name) => ({ ...files, 'menu.json': '{', 'total.txt': '16.5', 'README.md': '' })[name]).map((part) => part.done), [false, false, false]);
});

test('a question for a stronger model holds the last task and nothing earlier', () => {
  const message = (role: 'user' | 'assistant', content: string, extra = {}) => ({ id: content, role, content, createdAt: 1, ...extra });
  const text = handoffText({
    messages: [message('user', 'my secret plan'), message('assistant', 'noted'), message('user', 'Sort this list'), message('assistant', 'I tried bubble sort'), message('user', 'sent before', { askedModel: 'x' }), message('assistant', 'its answer', { askedModel: 'x' })],
  } as unknown as Conversation);
  assert.match(text, /Sort this list/);
  assert.match(text, /bubble sort/);
  assert.doesNotMatch(text, /secret|noted|sent before|its answer/);
});

test('a file is offered while its name is typed after an @', () => {
  assert.deepEqual(wordAt('Look at @he', 11), { start: 8, word: 'he' });
  assert.equal(wordAt('me@example', 10), undefined);
  assert.equal(wordAt('Look at @a done', 15), undefined);
  assert.deepEqual(findFiles(['src/other.ts', 'tests/header.test.ts', 'src/Header.tsx', 'the/x.ts'], 'he'), ['src/Header.tsx', 'tests/header.test.ts', 'src/other.ts', 'the/x.ts']);
});

test('research leaves out pages about another subject, but never empties itself', () => {
  const page = (title: string, text: string) => ({ title, text });
  const moon = page('Moon landing', 'Apollo 11 was the first crewed landing on the Moon.');
  const crew = page('Apollo 11', 'Its crew landed on the Moon in July 1969.');
  const shoes = page('Running shoes', 'The best shoes of the year.');
  const question = 'When did Apollo 11 make the first crewed Moon landing?';
  assert.deepEqual(onTopic([moon, shoes, crew], question), [moon, crew]);
  assert.deepEqual(onTopic([moon, shoes], question), [moon, shoes], 'too few would be left');
  assert.deepEqual(onTopic([shoes, moon, crew], 'And last year?'), [shoes, moon, crew], 'a follow-up names no subject');
});
