import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const KEY = 'sk-test-0123456789abcdefghij';

/** Stands in for both companies, and keeps what it was sent. */
async function company(t: { after: (fn: () => void) => void }) {
  const received: any[] = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const key = req.headers['x-api-key'] ?? req.headers.authorization?.replace('Bearer ', '');
    res.setHeader('Content-Type', 'application/json');
    if (key !== KEY) return void res.writeHead(401).end('{"error":{"type":"authentication_error","message":"bad key"}}');
    const url = req.url!.split('?')[0];
    if (url === '/v1/models' && req.headers['anthropic-version']) {
      const yes = { supported: true };
      return void res.end(JSON.stringify({
        has_more: false,
        data: [{
          id: 'claude-test', type: 'model', display_name: 'Claude Test', created_at: '2026-01-01T00:00:00Z', lifecycle: 'active',
          max_input_tokens: 1000, max_tokens: 500,
          capabilities: { image_input: yes, thinking: { supported: true, types: { adaptive: yes, enabled: { supported: false } } }, effort: { supported: true, low: yes, medium: yes, high: yes, xhigh: null, max: { supported: false } } },
        }],
      }));
    }
    if (url === '/v1/models') {
      const model = (id: string, extra = {}) => ({ id, object: 'model', created: 1, owned_by: 'openai', ...extra });
      return void res.end(JSON.stringify({ object: 'list', data: [model('gpt-9'), model('gpt-9-audio'), model('gpt-9-2026-01-01'), model('gpt-8', { shutdown_date: '2020-01-01' }), model('text-embedding-3')] }));
    }
    received.push(body);
    const events: any[] = [];
    if (url === '/v1/messages') {
      const second = body.messages.length > 1;
      const usage = { input_tokens: 10, output_tokens: 0, cache_read_input_tokens: 5 };
      events.push({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-test', content: [], stop_reason: null, usage } });
      const blocks = second
        ? [[{ type: 'text', text: '' }, { type: 'text_delta', text: 'It is 4.' }]]
        : [
            [{ type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: 'Let me look.' }, { type: 'signature_delta', signature: 'signed' }],
            [{ type: 'tool_use', id: 'call-1', name: 'read_file', input: {} }, { type: 'input_json_delta', partial_json: '{"path":"a.txt"}' }],
          ];
      blocks.forEach(([block, ...deltas], index) => {
        events.push({ type: 'content_block_start', index, content_block: block });
        for (const delta of deltas) events.push({ type: 'content_block_delta', index, delta });
        events.push({ type: 'content_block_stop', index });
      });
      events.push({ type: 'message_delta', delta: { stop_reason: second ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 7 } }, { type: 'message_stop' });
    } else {
      if (body.reasoning?.effort === 'max') {
        return void res.writeHead(400).end('{"error":{"message":"Unsupported value: max","param":"reasoning.effort"}}');
      }
      const second = body.input.some((item: any) => item.type === 'function_call_output');
      const output = second
        ? [{ type: 'message', id: 'msg', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'It is 4.', annotations: [] }] }]
        : [{ type: 'reasoning', id: 'r', summary: [], encrypted_content: 'secret' }, { type: 'function_call', id: 'f', call_id: 'call-1', name: 'read_file', arguments: '{"path":"a.txt"}', status: 'completed' }];
      if (second) events.push({ type: 'response.output_text.delta', delta: 'It is 4.' });
      events.push({ type: 'response.completed', response: { id: 'x', status: 'completed', output, usage: { input_tokens: 15, output_tokens: 7 } } });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => void server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, received };
}

async function run(root: string, url: string, code: string) {
  const script = `
    const { connectProvider, disconnectProvider, listCloudModels, listProviders, openRouterCatalog } = await import('./server/cloud.ts');
    const { streamProviderChat } = await import('./server/providers.ts');
    const { store } = await import('./server/store.ts');
    const say = async (model, messages, effort = 'max') => {
      let text = ''; let thinking = '';
      const result = await streamProviderChat({
        settings: { ...store.getSettings(), effort, fastMode: true }, model, messages, enableThinking: true, signal: new AbortController().signal,
        tools: [{ type: 'function', function: { name: 'read_file', description: 'Reads', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }],
        onToken: (d) => { text += d }, onThinking: (d) => { thinking += d }, onThinkingDone() {},
      });
      return { ...result, text, streamedThinking: thinking };
    };
    store.updateSettings({allowPaidModels:true});
    const main = async () => { ${code} };
    console.log('RESULT' + JSON.stringify(await main() ?? null));`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    env: { ...process.env, AETHER_DATA_DIR: root, ANTHROPIC_BASE_URL: url, OPENAI_BASE_URL: `${url}/v1`, GEMINI_BASE_URL: `${url}/google`, OPENROUTER_BASE_URL: `${url}/router` },
  });
  return JSON.parse(stdout.slice(stdout.indexOf('RESULT') + 6));
}

test('Cloud models answer, use tools and keep the key private', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'u1-cloud-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { url, received } = await company(t);

  const connected = await run(root, url, `
    let wrong; try { await connectProvider('anthropic', 'sk-wrong-0123456789abcdef') } catch (e) { wrong = e.message }
    const before = listProviders();
    await connectProvider('anthropic', '${KEY}'); await connectProvider('openai', '${KEY}');
    return { wrong, before, after: listProviders(), models: await listCloudModels() };`);
  assert.match(connected.wrong, /did not accept the key/);
  assert.equal(connected.before[0].keyEnding, undefined);
  assert.equal(connected.after[0].keyEnding, 'ghij');
  assert.ok(!JSON.stringify(connected).includes(KEY));
  assert.deepEqual(connected.models.map((m: any) => m.name), ['anthropic:claude-test', 'openai:gpt-9']);
  assert.deepEqual(connected.models[0].efforts, ['low', 'medium', 'high']);
  assert.equal(statSync(join(root, 'keys.json')).mode & 0o777, 0o600);

  for (const model of ['anthropic:claude-test', 'openai:gpt-9']) {
    received.length = 0;
    const [first, second] = await run(root, url, `
      const messages = [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'What is in a.txt?', images: ['/9j/abc'] }];
      const first = await say('${model}', messages);
      messages.push({ role: 'assistant', content: '', cloud: first.cloud }, { role: 'user', content: 'ignored', results: [{ id: first.toolCalls[0].id, text: '4', failed: false }] });
      return [first, await say('${model}', messages)];`);
    assert.deepEqual(first.toolCalls, [{ id: 'call-1', name: 'read_file', args: { path: 'a.txt' } }]);
    assert.equal(first.promptTokens, 15);
    assert.equal(second.text, 'It is 4.');
    assert.deepEqual(second.toolCalls, []);
    const last = received.at(-1);
    if (model.startsWith('anthropic')) {
      assert.equal(first.streamedThinking, 'Let me look.');
      assert.equal(last.output_config.effort, 'high');
      assert.equal(last.temperature, undefined);
      assert.equal(last.speed, undefined);
      assert.equal(last.messages[0].content[0].source.media_type, 'image/jpeg');
      // Thinking goes back exactly as it came, with the result of the tool after it.
      assert.equal(last.messages[1].content[0].signature, 'signed');
      assert.deepEqual(last.messages[2].content, [{ type: 'tool_result', tool_use_id: 'call-1', content: '4', is_error: false }]);
    } else {
      assert.equal(last.reasoning.effort, 'high');
      assert.equal(last.store, false);
      assert.deepEqual(last.input.slice(1).map((item: any) => item.type), ['reasoning', 'function_call', 'function_call_output']);
    }
  }

  const blocked = await run(root, url, `
    store.updateSettings({ blockOutside: true });
    const models = await listCloudModels(); disconnectProvider('openai');
    let error; try { await say('openai:gpt-9', [{ role: 'user', content: 'Hi' }]) } catch (e) { error = e.message }
    return { models, error };`);
  assert.deepEqual(blocked.models, []);
  assert.match(blocked.error, /Add your OpenAI key/);
  assert.ok(!readFileSync(join(root, 'keys.json'), 'utf8').includes('openai'));
  assert.ok(!readFileSync(join(root, 'state.json'), 'utf8').includes(KEY));
});

/** Stands in for Google and OpenRouter, which share a chat format. */
async function compatible(t: { after: (fn: () => void) => void }) {
  const received: any[] = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    res.setHeader('Content-Type', 'application/json');
    const [, side, ...rest] = req.url!.split('?')[0].split('/');
    const path = rest.join('/');
    const good = (req.headers['x-goog-api-key'] ?? req.headers.authorization?.replace('Bearer ', '')) === KEY;
    if (path === 'models' && side === 'router') {
      const model = (id: string, extra = {}) => ({ id, name: id, created: 5, context_length: 9000, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, pricing: { prompt: '0.000001', completion: '0.000002' }, supported_parameters: ['tools', 'reasoning'], ...extra });
      return void res.end(JSON.stringify({ data: [model('a/old', { created: 1 }), model('b/new'), model('c/no-tools', { supported_parameters: [] }), model('d/pictures', { architecture: { output_modalities: ['image'] } }), model('e/free:free', {pricing:{prompt:'0',completion:'0'}}), model('f/unknown',{pricing:{}})] }));
    }
    if (!good) return side === 'google' ? void res.writeHead(400).end('{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}') : void res.writeHead(401).end('{"error":{"message":"No"}}');
    if (path === 'key') return void res.end('{"data":{}}');
    if (path === 'models') {
      const model = (id: string, extra = {}) => ({ name: `models/${id}`, displayName: id, inputTokenLimit: 1000, supportedGenerationMethods: ['generateContent'], thinking: true, ...extra });
      return void res.end(JSON.stringify({ models: [model('gemini-3.5-flash'), model('gemini-4-argon'), model('gemini-3-pro-image-preview'), model('gemini-embedding-001'), model('gemini-3.8-flash-preview-tts'), model('gemma-4')] }));
    }
    const body = JSON.parse(raw);
    received.push({ path, body, headers: req.headers });
    const chunk = (delta: object, finish: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason: finish }] });
    const second = body.messages.some((message: any) => message.role === 'tool');
    const signed = (id: string, file: string) => ({ index: 0, id, type: 'function', function: { name: 'read_file', arguments: `{"path":"${file}"}` }, extra_content: { google: { thought_signature: `signed-${id}` } } });
    const chunks: any[] = second
      ? [chunk({ content: 'It is 4.' }), chunk({}, 'stop')]
      : side === 'google'
        ? [chunk({ tool_calls: [signed('call-1', 'a.txt')] }), chunk({ tool_calls: [signed('call-2', 'b.txt')] }), chunk({}, 'stop')]
        : [
            chunk({ reasoning: 'Let me ', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'Let me ' }] }),
            chunk({ reasoning: 'look.', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'look.', signature: 'signed' }] }),
            chunk({ tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'read_file', arguments: '{"path":' } }] }),
            chunk({ tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] }),
            chunk({}, 'tool_calls'),
          ];
    chunks.push({ choices: [], usage: { prompt_tokens: 15, completion_tokens: 7, ...(side === 'router' ? { cost: body.model.endsWith(':free')?0:0.25 } : {}) } });
    res.setHeader('Content-Type', 'text/event-stream');
    res.end(chunks.map((item) => `data: ${JSON.stringify(item)}\n\n`).join('') + 'data: [DONE]\n\n');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => void server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, received };
}

test('Gemini and OpenRouter answer, use tools and say what they cost', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'u1-more-cloud-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { url, received } = await compatible(t);

  const { wrong, models, catalog } = await run(root, url, `
    const wrong = [];
    for (const id of ['google', 'openrouter']) {
      try { await connectProvider(id, 'wrong-0123456789abcdefgh') } catch (e) { wrong.push(e.message) }
      await connectProvider(id, '${KEY}');
    }
    store.updateSettings({openRouterEnabled:true,openRouterAllowedModels:['openrouter:e/free:free','openrouter:b/new','openrouter:f/unknown','openrouter:a/old']});
    return { wrong, models: await listCloudModels(),catalog:await openRouterCatalog() };`);
  assert.equal(wrong.length, 2);
  for (const message of wrong) assert.match(message, /did not accept the key/);
  assert.deepEqual(models.map((model: any) => model.name), ['google:gemini-4-argon', 'google:gemini-3.5-flash', 'openrouter:e/free:free', 'openrouter:b/new', 'openrouter:a/old']);
  assert.equal(models[2].prices, undefined);
  assert.equal(models.find((m:any)=>m.name==="openrouter:e/free:free").usageCost,"free");
  assert.equal(models.find((m:any)=>m.name==="openrouter:b/new").usageCost,"paid");
  assert.equal(catalog.find((m:any)=>m.name==="openrouter:f/unknown").usageCost,"unknown");

  const ask = (model: string) => run(root, url, `
    store.updateSettings({ dailyLimit: 0.4 });
    const messages = [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Read them', images: ['/9j/abc'] }];
    const first = await say('${model}', messages);
    messages.push({ role: 'assistant', content: '', cloud: first.cloud }, { role: 'user', content: '', results: first.toolCalls.map((call) => ({ id: call.id, text: '4', failed: false })) });
    const second = await say('${model}', messages);
    let third; try { await say('${model}', messages) } catch (e) { third = e.message }
    return { first, second, third };`);

  const google = await ask('google:gemini-4-argon');
  assert.deepEqual(google.first.toolCalls, [
    { id: 'call-1', name: 'read_file', args: { path: 'a.txt' } },
    { id: 'call-2', name: 'read_file', args: { path: 'b.txt' } },
  ]);
  assert.equal(google.second.text, 'It is 4.');
  assert.ok(Math.abs(google.first.cost - (15 * 4 + 7 * 20) / 1e6) < 1e-9);
  const sent = received.findLast((item) => item.path === 'openai/chat/completions').body;
  assert.equal(sent.reasoning_effort, 'high');
  assert.equal(sent.messages[1].content[0].image_url.url, 'data:image/jpeg;base64,/9j/abc');
  assert.deepEqual(sent.messages[2].tool_calls.map((call: any) => call.extra_content.google.thought_signature), ['signed-call-1', 'signed-call-2']);
  assert.deepEqual(sent.messages.slice(3).map((message: any) => message.tool_call_id), ['call-1', 'call-2']);

  const router = await ask('openrouter:b/new');
  assert.equal(router.first.streamedThinking, 'Let me look.');
  assert.deepEqual(router.first.toolCalls, [{ id: 'call-1', name: 'read_file', args: { path: 'a.txt' } }]);
  assert.equal(router.first.cost, 0.25);
  // Twice 25 cents is over the limit of 40.
  assert.match(router.third, /limit for today/);
  const last = received.at(-1).body;
  assert.deepEqual(last.provider, { data_collection: 'deny' });
  assert.deepEqual(last.messages[2].reasoning_details, [{ type: 'reasoning.text', index: 0, text: 'Let me look.', signature: 'signed' }]);
});


test('free-only policy hides and blocks paid and unknown models, with zero-price routing',async t=>{
 const root=mkdtempSync(join(tmpdir(),'u1-free-policy-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const {url,received}=await compatible(t);
 const result=await run(root,url,`
  await connectProvider('openrouter','${KEY}');
  await connectProvider('google','${KEY}');
  store.updateSettings({allowPaidModels:false,openRouterEnabled:true,openRouterAllowedModels:['openrouter:e/free:free']});
  const models=await listCloudModels();
  const errors=[];
  for(const model of ['google:gemini-4-argon','openrouter:b/new','openrouter:f/unknown','openrouter:missing:free','engine:cloud']) {
   try{await say(model,[{role:'user',content:'Do not send'}]);errors.push('unexpected success')}catch(e){errors.push(e.message)}
  }
  const free=await say('openrouter:e/free:free',[{role:'user',content:'Hi'}]);
  return {models,errors,free};
 `);
 assert.deepEqual(result.models.map((m:any)=>m.name),['openrouter:e/free:free']);
 assert.ok(result.errors.every((e:string)=>/Free-only mode/.test(e)),JSON.stringify(result.errors));
 assert.equal(received.length,1);
 assert.equal(received[0].body.model,'e/free:free');
 assert.deepEqual(received[0].body.provider,{data_collection:'deny',max_price:{prompt:0,completion:0,image:0,request:0},allow_fallbacks:false});
 assert.equal(result.free.cost,0);
});

test('OpenRouter connection does not itself enable inference; allowlist gates manual and routed models',async t=>{
 const root=mkdtempSync(join(tmpdir(),'u1-router-allowlist-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const {url,received}=await compatible(t);
 const outcome=await run(root,url,`
  await connectProvider('openrouter','${KEY}');
  store.updateSettings({allowPaidModels:false});
  const before=await listCloudModels();
  const error=async()=>{try{await say('openrouter:e/free:free',[{role:'user',content:'Do not send'}]);return 'unexpected success'}catch(e){return e.message}};
  const off=await error();
  store.updateSettings({openRouterEnabled:true});
  const empty=await listCloudModels();const disabled=await error();
  store.updateSettings({openRouterAllowedModels:['openrouter:e/free:free']});
  const enabled=await listCloudModels();
  store.updateSettings({allowPaidModels:true});
  const free=await say('openrouter:e/free:free',[{role:'user',content:'Hi'}]);
  store.updateSettings({openRouterEnabled:false});
  const paused=await error();
  return {before,off,empty,disabled,enabled,free,paused,providers:listProviders()};
 `);
 assert.deepEqual(outcome.before,[]);
 assert.deepEqual(outcome.empty,[]);
 assert.match(outcome.off,/OpenRouter.*disabled/i);
 assert.match(outcome.disabled,/OpenRouter.*enable/i);
 assert.deepEqual(outcome.enabled.map((m:any)=>m.name),['openrouter:e/free:free']);
 assert.match(outcome.paused,/OpenRouter.*disabled/i);
 assert.equal(received.length,1);
 assert.deepEqual(received[0].body.provider,{data_collection:'deny',max_price:{prompt:0,completion:0,image:0,request:0},allow_fallbacks:false});
 assert.equal(outcome.providers.find((p:any)=>p.id==='openrouter').keyEnding,'ghij');
});
