import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayModelName } from '../shared/models.ts';

test('model presentation uses the supplied provider label without changing the routing identifier', () => {
  const model = { name: 'anthropic:claude-opus-5-6', label: 'Claude Opus 5.6' };
  assert.equal(displayModelName(model), 'Claude Opus 5.6');
  assert.equal(model.name, 'anthropic:claude-opus-5-6');
});
test('unlabelled models retain their exact variants while hiding transport prefixes', () => {
  assert.equal(displayModelName({ name: 'hf.co/owner/Qwen3-8B-GGUF:Q4_K_M' }), 'Qwen3-8B-GGUF:Q4_K_M');
  assert.equal(displayModelName({ name: 'openai:gpt-6.3-astra-max' }), 'gpt-6.3-astra-max');
  assert.equal(displayModelName({ name: 'my-custom:Q8_0', label: '   ' }), 'my-custom:Q8_0');
  assert.equal(displayModelName({ name: 'openrouter:vendor/custom-model' }), 'vendor/custom-model');
});
