import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND_CATALOG,
  BrandLogo,
  computeFallbackBrand,
  resolveBrandKey,
  type CatalogBrandKey,
} from '../src/components/BrandLogo.tsx';

describe('BrandLogo catalog and resolution', () => {
  it('exports BRAND_CATALOG covering all required AI providers and app connectors', () => {
    const requiredKeys: CatalogBrandKey[] = [
      // AI Companies & Models
      'openai',
      'anthropic',
      'google',
      'meta',
      'xai',
      'deepseek',
      'qwen',
      'mistral',
      'moonshot',
      'microsoft',
      'ollama',
      'huggingface',
      'omniroute',
      'lmstudio',
      'openrouter',
      'groq',
      'perplexity',
      'nvidia',
      'cohere',
      'localai',
      // Apps & Connectors
      'github',
      'notion',
      'slack',
      'discord',
      'linear',
      'jira',
      'figma',
      'canva',
      'runway',
      'elevenlabs',
      'blender',
      'webflow',
      'stripe',
      'supabase',
      'postgres',
      'sqlite',
      'docker',
      'vercel',
      'cloudflare',
      'aws',
      'gdrive',
      'gmail',
      'gcalendar',
      'todoist',
      'evernote',
      'zapier',
      'fireflies',
      'playwright',
      'obsidian',
      'filesystem',
      'memory',
      'time',
    ];

    for (const key of requiredKeys) {
      assert.ok(key in BRAND_CATALOG, `Missing brand definition for "${key}"`);
      assert.ok(BRAND_CATALOG[key].label.length > 0, `Empty label for "${key}"`);
      assert.ok(BRAND_CATALOG[key].accent.length > 0, `Empty accent for "${key}"`);
      assert.ok(BRAND_CATALOG[key].bg.length > 0, `Empty bg for "${key}"`);
      assert.ok(BRAND_CATALOG[key].glyph, `Missing SVG glyph for "${key}"`);
    }
    assert.equal(typeof BrandLogo, 'function');
  });

  it('maps major AI model providers and model names accurately', () => {
    assert.equal(resolveBrandKey('OpenAI'), 'openai');
    assert.equal(resolveBrandKey('ChatGPT-4o (Chatbot)'), 'openai');
    assert.equal(resolveBrandKey('GPT-4.1'), 'openai');
    assert.equal(resolveBrandKey('o3-mini'), 'openai');

    assert.equal(resolveBrandKey('Anthropic'), 'anthropic');
    assert.equal(resolveBrandKey('Claude 3.7 Sonnet'), 'anthropic');
    assert.equal(resolveBrandKey('claude-opus-4'), 'anthropic');

    assert.equal(resolveBrandKey('Google DeepMind'), 'google');
    assert.equal(resolveBrandKey('Gemini 2.5 Pro'), 'google');
    assert.equal(resolveBrandKey('Gemma 3 12B'), 'google');
    assert.equal(resolveBrandKey('unsloth / Google', 'Gemma 3 12B Instruct GGUF'), 'google');

    assert.equal(resolveBrandKey('Meta'), 'meta');
    assert.equal(resolveBrandKey('Llama 3.3 70B'), 'meta');
    assert.equal(resolveBrandKey('llama3.2:3b'), 'meta');
    assert.equal(resolveBrandKey('ollama', 'Llama 3.1 8B (Chatbot)'), 'meta');

    assert.equal(resolveBrandKey('xAI'), 'xai');
    assert.equal(resolveBrandKey('X / xAI'), 'xai');
    assert.equal(resolveBrandKey('x'), 'xai');
    assert.equal(resolveBrandKey('Grok 3'), 'xai');

    assert.equal(resolveBrandKey('DeepSeek'), 'deepseek');
    assert.equal(resolveBrandKey('bartowski / DeepSeek', 'DeepSeek-R1-Distill-Qwen-14B GGUF'), 'deepseek');
    assert.equal(resolveBrandKey('DeepSeek-R1-Distill-Qwen-14B'), 'deepseek');

    assert.equal(resolveBrandKey('Alibaba / Qwen'), 'qwen');
    assert.equal(resolveBrandKey('Qwen 2.5 Coder 14B'), 'qwen');
    assert.equal(resolveBrandKey('QwQ-32B'), 'qwen');

    assert.equal(resolveBrandKey('Mistral AI'), 'mistral');
    assert.equal(resolveBrandKey('Mistral Small 24B'), 'mistral');
    assert.equal(resolveBrandKey('Codestral'), 'mistral');

    assert.equal(resolveBrandKey('Moonshot AI'), 'moonshot');
    assert.equal(resolveBrandKey('Kimi K2'), 'moonshot');

    assert.equal(resolveBrandKey('Microsoft'), 'microsoft');
    assert.equal(resolveBrandKey('Phi-4 14B'), 'microsoft');
    assert.equal(resolveBrandKey('VS Code'), 'microsoft');

    assert.equal(resolveBrandKey('Ollama'), 'ollama');
    assert.equal(resolveBrandKey('ollama'), 'ollama');

    assert.equal(resolveBrandKey('Hugging Face'), 'huggingface');
    assert.equal(resolveBrandKey('huggingface'), 'huggingface');
    assert.equal(resolveBrandKey('hf.co/org/custom-model'), 'huggingface');

    assert.equal(resolveBrandKey('OmniRoute'), 'omniroute');
    assert.equal(resolveBrandKey('OmniRoute Gateway'), 'omniroute');
    assert.equal(resolveBrandKey('LM Studio'), 'lmstudio');
    assert.equal(resolveBrandKey('OpenRouter'), 'openrouter');
    assert.equal(resolveBrandKey('Groq'), 'groq');
    assert.equal(resolveBrandKey('Perplexity'), 'perplexity');
    assert.equal(resolveBrandKey('NVIDIA'), 'nvidia');
    assert.equal(resolveBrandKey('Cohere'), 'cohere');
    assert.equal(resolveBrandKey('LocalAI / vLLM'), 'localai');
    assert.equal(resolveBrandKey('llama.cpp Server'), 'localai');
  });

  it('maps major apps and connectors accurately without false positives', () => {
    assert.equal(resolveBrandKey('GitHub'), 'github');
    assert.equal(resolveBrandKey('GitHub projects'), 'github');
    assert.equal(resolveBrandKey('Notion'), 'notion');
    assert.equal(resolveBrandKey('Slack'), 'slack');
    assert.equal(resolveBrandKey('Discord'), 'discord');
    assert.equal(resolveBrandKey('Linear'), 'linear');
    assert.equal(resolveBrandKey('Jira'), 'jira');
    assert.equal(resolveBrandKey('Figma'), 'figma');
    assert.equal(resolveBrandKey('Canva'), 'canva');
    assert.equal(resolveBrandKey('Runway'), 'runway');
    assert.equal(resolveBrandKey('ElevenLabs'), 'elevenlabs');
    assert.equal(resolveBrandKey('Blender'), 'blender');
    assert.equal(resolveBrandKey('Webflow'), 'webflow');
    assert.equal(resolveBrandKey('Stripe'), 'stripe');
    assert.equal(resolveBrandKey('Supabase'), 'supabase');
    assert.equal(resolveBrandKey('PostgreSQL'), 'postgres');
    assert.equal(resolveBrandKey('SQLite'), 'sqlite');
    assert.equal(resolveBrandKey('Docker'), 'docker');
    assert.equal(resolveBrandKey('Vercel'), 'vercel');
    assert.equal(resolveBrandKey('Cloudflare docs'), 'cloudflare');
    assert.equal(resolveBrandKey('AWS Knowledge'), 'aws');
    assert.equal(resolveBrandKey('Google Drive'), 'gdrive');
    assert.equal(resolveBrandKey('Gmail'), 'gmail');
    assert.equal(resolveBrandKey('Google Calendar'), 'gcalendar');
    assert.equal(resolveBrandKey('Todoist'), 'todoist');
    assert.equal(resolveBrandKey('Evernote'), 'evernote');
    assert.equal(resolveBrandKey('Zapier'), 'zapier');
    assert.equal(resolveBrandKey('Fireflies'), 'fireflies');
    assert.equal(resolveBrandKey('Browser'), 'playwright');
    assert.equal(resolveBrandKey('Playwright'), 'playwright');
    assert.equal(resolveBrandKey('Obsidian'), 'obsidian');
    assert.equal(resolveBrandKey('Documents'), 'filesystem');
    assert.equal(resolveBrandKey('Knowledge graph'), 'memory');
    assert.equal(resolveBrandKey('Time zones'), 'time');

    // Guard against short-token false positives (e.g. 'x', 'phi', 'llama')
    assert.equal(resolveBrandKey('Exa'), 'fallback');
    assert.equal(resolveBrandKey('Xcode'), 'fallback');
    assert.equal(resolveBrandKey('Wix'), 'fallback');
    assert.equal(resolveBrandKey('Dolphin 2.9'), 'fallback');
  });

  it('produces deterministic futuristic fallback badges for unknown names', () => {
    assert.equal(resolveBrandKey('Acme Quantum Plugin'), 'fallback');
    assert.equal(resolveBrandKey(''), 'fallback');

    const first = computeFallbackBrand('Acme Quantum Plugin');
    const second = computeFallbackBrand('Acme Quantum Plugin');
    const caseVariant = computeFallbackBrand('acme quantum plugin');
    const singleWord = computeFallbackBrand('Nebula');

    assert.deepEqual(first, second);
    assert.equal(first.from, caseVariant.from);
    assert.equal(first.to, caseVariant.to);
    assert.equal(first.initials, 'AQ');
    assert.equal(singleWord.initials, 'NE');
    assert.match(first.from, /^#[0-9a-f]{6}$/i);
    assert.match(first.to, /^#[0-9a-f]{6}$/i);
  });
});
