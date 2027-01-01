import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_PICTURE_MAKER, pickPictureMaker, wantsPicture } from '../server/everydayIntent.ts';

test('everyday picture requests are recognised from the chat box', () => {
  for (const t of [
    'make me a photo of a red fox in the snow',
    'Create an image of a futuristic Melbourne skyline',
    'draw a cat wearing sunglasses',
    'generate a logo for my swim school',
    'can you give me a wallpaper with neon waves',
  ]) assert.equal(wantsPicture(t), true, t);
});

test('questions about pictures, and coding jobs, are not picture requests', () => {
  for (const t of [
    'describe this photo',
    'what is in the attached picture?',
    'add an icon button component to the settings page',
    'write a react component that shows a logo',
    'how do I compress my photos',
    'tell me about the history of painting',
    '',
  ]) assert.equal(wantsPicture(t), false, t);
});

test('a maker on this computer is preferred, then the quick cloud model', () => {
  const local = { id: 'local', name: 'Draw Things', about: '' };
  const flare = { id: 'openai:gpt-image-2.6-flare', name: 'Flare', about: '' };
  const sun = { id: 'openai:gpt-image-2.6-sunburst', name: 'Sunburst', about: '' };
  assert.equal(pickPictureMaker([sun, flare, local])?.maker, 'local');
  assert.equal(pickPictureMaker([sun, flare])?.maker, 'openai:gpt-image-2.6-flare');
  assert.equal(pickPictureMaker([]), undefined);
  assert.match(NO_PICTURE_MAKER, /OpenAI key/);
});

test('the chat route answers picture requests with a picture', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../server/routes/chat.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('wantsPicture(parsed.data.content'));
  assert.ok(src.includes('pickPictureMaker(await imageMakers()'));
});

test('smart routing prefers the newest strong model that is connected', async () => {
  const { decideAutoSwitch } = await import('../server/autoSwitch.ts');
  const availableModels = [{ name: 'llama3.2:3b' }, { name: 'claude-sonnet-4-5' }, { name: 'qwen2.5:7b' }] as never;
  const code = decideAutoSwitch({ content: 'fix the TypeError in server/index.ts', currentModel: 'llama3.2:3b', currentMode: 'chat', availableModels, modelStats: [], enabled: true } as never);
  assert.equal(code.toModel, 'claude-sonnet-4-5');
  const chat = decideAutoSwitch({ content: 'explain how tides work', currentModel: 'qwen2.5:7b', currentMode: 'chat', availableModels, modelStats: [], enabled: true } as never);
  assert.equal(chat.toModel, 'claude-sonnet-4-5');
});

test('website requests go to the coding agent in a new project folder', async () => {
  const { wantsWebsite, websiteFolderName } = await import('../server/everydayIntent.ts');
  const { classifyPromptIntent } = await import('../server/autoSwitch.ts');
  for (const t of ['make me a website for my cafe', 'Build a landing page for U1 AI', 'create a portfolio site with animations']) {
    assert.equal(wantsWebsite(t), true, t);
    assert.equal(classifyPromptIntent(t).intent, 'code', t);
  }
  for (const t of ['what is the best website builder?', 'summarise this website', 'tell me about the history of the web'])
    assert.equal(wantsWebsite(t), false, t);
  const name = websiteFolderName("make me a website for my cafe's menu", new Date('2027-01-02T00:00:00Z'));
  assert.equal(name, 'cafe-s-menu-2027-01-02');
  assert.doesNotMatch(websiteFolderName('build a site for ../../etc'), /\.\.|\//);
});

test('a picture for a website stays a picture request', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../server/routes/chat.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('wantsWebsite(parsed.data.content) && !wantsPicture(parsed.data.content)'));
  assert.equal(wantsPicture('make a logo for my website'), true);
});
