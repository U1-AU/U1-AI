import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChatModel, readEntry, readFiles, withoutWrongSize } from '../server/huggingface.js';
import { compressionWords, contextWords, licenceWords, modelTags, supportsChat, tagsOfHub, type TagSource } from '../shared/modelTags.js';
import { runsOnline } from '../shared/models.js';

const labels = (source: TagSource) => modelTags(source).map((tag) => tag.label);

test('models whose refusals were removed say how', () => {
  assert.deepEqual(labels({ name: 'OBLITERATUS/Qwen4-35B-A3B-OBLITERATED', tags: ['abliterated'] }), ['Obliterated', 'Mixture']);
  assert.deepEqual(labels({ name: 'hf.co/huihui-ai/Huihui-Qwen3-8B-abliterated-GGUF:Q4_K_M' }), ['Abliterated']);
  assert.deepEqual(labels({ name: 'someone/Muse-30B-GGUF', tags: ['decensored', 'heretic'] }), ['Heretic', 'Uncensored']);
  assert.deepEqual(labels({ name: 'dolphin3:8b' }), ['Uncensored']);
  assert.deepEqual(labels({ name: 'a/story-7B', tags: ['not-for-all-audiences', 'roleplay'] }), ['Adults only', 'Roleplay']);
});

test('an ordinary model is not given tags that nobody gave it', () => {
  assert.deepEqual(labels({ name: 'qwen3.5:9b' }), []);
  // Neither the maker's name nor the model it came from describes this one.
  assert.deepEqual(labels({ name: 'uncensored-labs/phi-5-mini' }), []);
  assert.deepEqual(labels({ name: 'me/safe-8B', tags: ['base_model:quantized:x/y-abliterated'] }), []);
  // Words inside other words
  assert.deepEqual(labels({ name: 'encoder-visionary-codex' }), []);
  assert.deepEqual(labels({ name: 'emerged-1B', tags: ['toolshed', 'decode'] }), []);
});

test('abilities come from the files, and from what Ollama says', () => {
  assert.deepEqual(labels({ name: 'gemma4:26b', capabilities: ['completion', 'vision', 'tools', 'thinking'] }), ['Vision', 'Reasoning', 'Tools']);
  assert.deepEqual(labels({ name: 'nomic-embed-text', capabilities: ['embedding'] }), ['Search only']);
  assert.deepEqual(labels({ name: 'gpt-oss:120b-cloud', remote: true }), ['Runs online']);
  assert.ok(runsOnline('gemma4:cloud') && runsOnline('gpt-oss:120b-cloud') && !runsOnline('cloudy:7b'));
});

test('a model on Hugging Face is read in full', () => {
  const model = readEntry({
    id: 'huihui-ai/Huihui-Qwen4-35B-A3B-abliterated-GGUF',
    downloads: 3_360_000,
    lastModified: '2026-12-09T08:12:28.000Z',
    gated: 'auto',
    pipeline_tag: 'image-text-to-text',
    tags: ['gguf', 'abliterated', 'qwen4_moe', 'en', 'zh', 'moe', 'region:us', 'license:apache-2.0', 'base_model:Qwen/Qwen4-35B-A3B', 'base_model:quantized:Qwen/Qwen4-35B-A3B'],
    // The count of a small helper file must not replace the size in the name.
    gguf: { total: 34_531_328, context_length: 1_048_576, chat_template: '{% if tools %}{{ tools }}{% endif %}<think>' },
  });
  assert.equal(model.sizeB, 35);
  assert.equal(model.licence, 'apache-2.0');
  assert.equal(model.madeFrom, 'Qwen/Qwen4-35B-A3B');
  assert.deepEqual(model.languages, ['en', 'zh']);
  assert.deepEqual(model.tags, ['abliterated', 'qwen4_moe', 'moe']);
  assert.deepEqual(tagsOfHub(model).map((tag) => tag.label), ['Abliterated', 'Needs approval', 'Vision', 'Reasoning', 'Tools', 'Mixture']);
  // A model that says almost nothing about itself
  const bare = readEntry({ id: 'a/b' });
  assert.equal(bare.sizeB, undefined);
  assert.deepEqual(tagsOfHub(bare), []);
  assert.equal(readEntry({ id: 'a/tiny-270M' }).sizeB, 0.27);
  assert.equal(readEntry({ id: 'a/Mixtral-8x7B' }).sizeB, 56);
});

test('each size of a model is offered once, with all of its parts', () => {
  const files = readFiles('a/m-GGUF', [
    { rfilename: 'README.md', size: 9 },
    { rfilename: 'mmproj-F16.gguf', size: 5 },
    { rfilename: 'm-Q4_K_M.gguf', size: 40 },
    { rfilename: 'mtp-m-Q4_K_M.gguf', size: 2 },
    { rfilename: 'm-UD-Q4_K_XL.gguf', size: 44 },
    { rfilename: 'BF16/m-BF16-00001-of-00002.gguf', size: 100 },
    { rfilename: 'BF16/m-BF16-00002-of-00002.gguf', size: 60 },
    { rfilename: 'm-special.gguf', size: 50 },
  ]);
  assert.deepEqual(files.map((file) => [file.quant, file.sizeBytes, file.pullRef]), [
    ['Q4_K_M', 40, 'hf.co/a/m-GGUF:Q4_K_M'],
    ['UD-Q4_K_XL', 44, 'hf.co/a/m-GGUF:UD-Q4_K_XL'],
    ['m-special', 50, 'hf.co/a/m-GGUF:m-special.gguf'],
    ['BF16', 160, 'hf.co/a/m-GGUF:BF16'],
  ]);
});

test('the search leaves out what Ollama cannot chat with', () => {
  assert.ok(isChatModel({ id: 'a/m-GGUF' }));
  for (const kind of ['text-generation', 'image-text-to-text', 'any-to-any', 'audio-text-to-text', 'feature-extraction']) {
    assert.ok(isChatModel({ id: 'a/m-GGUF', pipeline_tag: kind }), kind);
  }
  for (const kind of ['text-to-image', 'text-to-speech', 'text-to-audio', 'text-to-3d', 'automatic-speech-recognition', 'image-to-video']) {
    assert.ok(!isChatModel({ id: 'a/m-GGUF', pipeline_tag: kind }), kind);
  }
  assert.ok(!isChatModel({ id: 'a/Qwen4-35B-Heretic-LoRA', pipeline_tag: 'text-generation' }));
  assert.ok(isChatModel({ id: 'flora/explorative-7B' }));
  assert.ok(!isChatModel({ id: 'a/refusal-direction', gguf: { architecture: 'controlvector' } }));
});

test('a count that belongs to a small helper file is not shown as the size', () => {
  const large = readEntry({ id: 'a/Flash-GGUF', gguf: { total: 115_000_000 } });
  const files = readFiles('a/Flash-GGUF', [
    { rfilename: 'Flash-LoRA.gguf', size: 5e8 },
    { rfilename: 'Flash-Q3_K_M.gguf', size: 222e9 },
    { rfilename: 'Flash-Q4_K_M.gguf', size: 246e9 },
  ]);
  assert.deepEqual(files.map((file) => file.quant), ['Q3_K_M', 'Q4_K_M']);
  assert.equal(withoutWrongSize(large, files).sizeB, undefined);
  const small = readEntry({ id: 'a/Mini-GGUF', gguf: { total: 2e9 } });
  assert.equal(withoutWrongSize(small, [{ quant: 'Q4_K_M', sizeBytes: 1.3e9, pullRef: '' }]).sizeB, 2);
});

test('numbers and licences are put in plain words', () => {
  assert.equal(contextWords(262_144), '256K tokens, about 390 pages');
  assert.equal(contextWords(1_048_576), '1M tokens, about 1,570 pages');
  assert.match(compressionWords('UD-Q4_K_XL')!, /good balance/);
  assert.match(compressionWords('IQ2_M')!, /heavily/);
  assert.equal(compressionWords('BF16'), 'not compressed');
  assert.equal(compressionWords('nvfp4'), undefined);
  assert.match(licenceWords('mit'), /also for business/);
  assert.match(licenceWords('cc-by-nc-sa-4.0'), /not for business/);
  assert.match(licenceWords('llama3.1'), /its own terms/);
});

test('chat eligibility uses reported capabilities and allows unknown ones', () => {
  assert.equal(supportsChat({ capabilities: [] }), true);
  assert.equal(supportsChat({ capabilities: ['embedding'] }), false);
  assert.equal(supportsChat({ capabilities: ['completion', 'embedding'] }), true);
});
