import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asksForImage } from '../shared/images.js';
import type { ChatMessage, Conversation, ImageRequest, StreamEvent } from '../shared/types.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// An app on this computer with the interface of Stable Diffusion web UI.
const asked: Array<{ path: string; body: any }> = [];
let reply: unknown = { images: [PNG.toString('base64')] };
const app = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (req.url === '/sdapi/v1/options') return void res.end(JSON.stringify({ model: 'sample.ckpt' }));
  asked.push({ path: req.url!, body: JSON.parse(raw) });
  res.end(JSON.stringify(reply));
}).listen(0, '127.0.0.1');
await once(app, 'listening');

const root = mkdtempSync(join(tmpdir(), 'u1-images-'));
process.env.AETHER_DATA_DIR = root;
process.env.U1_IMAGE_PORT = String((app.address() as AddressInfo).port);
writeFileSync(join(root, 'keys.json'), JSON.stringify({ openai: 'sk-test', google:'synthetic-google-key' }));
test.after(() => {
  app.close();
  rmSync(root, { recursive: true, force: true });
});

const { answer } = await import('../server/answers.js');
const { deleteImage, imageMakers, listImages, readImage } = await import('../server/images.js');
const { buildProviderMessages } = await import('../server/providers.js');
const { store } = await import('../server/store.js');

async function make(content: string, image: ImageRequest, attachments?: ChatMessage['attachments']) {
  const message: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', content: '', createdAt: 2, streaming: true, image };
  const conversation: Conversation = {
    id: crypto.randomUUID(), title: 'Picture', pinned: false, model: 'example', mode: 'chat', workspacePath: null, createdAt: 1, updatedAt: 1,
    messages: [{ id: crypto.randomUUID(), role: 'user', content, attachments, createdAt: 1 }, message],
  };
  store.saveConversation(conversation);
  const events: StreamEvent[] = [];
  await answer(conversation, message, (event) => events.push(event), new AbortController().signal);
  return { message, events, conversation };
}
const base: ImageRequest = { maker: 'local', shape: 'wide', quality: 'auto' };

test('an app on this computer makes a picture, and changes it', async () => {
  assert.deepEqual((await imageMakers()).map(m=>m.id),['local']);
  assert.match((await make('A fox',{...base,maker:'google:gemini-nano-banana-3'})).message.error!,/Free-only mode/);
  store.updateSettings({allowPaidModels:true});
  assert.deepEqual((await imageMakers()).map((maker) => maker.id), ['local', 'openai:gpt-image-2.6-flare', 'openai:gpt-image-2.6-sunburst', 'google:gemini-nano-banana-3']);
  const first = await make('A red fox', base);
  assert.equal(first.message.error, undefined);
  assert.deepEqual(asked.at(-1), { path: '/sdapi/v1/txt2img', body: { prompt: 'A red fox', width: 1216, height: 832 } });
  const [picture] = first.message.images!;
  assert.equal(picture.prompt, 'A red fox');
  assert.equal(picture.cost, undefined);
  assert.deepEqual(readImage(picture.id)?.data, PNG);
  assert.equal(first.events.at(-1)?.type, 'done');
  // A model that answers later is told what the picture was.
  assert.match(buildProviderMessages('', first.conversation.messages)[1].content, /You made a picture for the user: A red fox/);

  await make('Make it blue', { ...base, shape: 'auto', from: picture.id });
  assert.deepEqual(asked.at(-1), { path: '/sdapi/v1/img2img', body: { prompt: 'Make it blue', init_images: [PNG.toString('base64')] } });
  assert.equal(listImages().length, 2);
  deleteImage(picture.id);
  assert.equal(readImage(picture.id), undefined);
  assert.match((await make('Again', { ...base, from: picture.id })).message.error!, /was deleted/);
});

test('something that is not a picture is never saved, and names cannot leave the folder', async () => {
  const before = listImages().length;
  reply = { images: [Buffer.from('<svg onload="alert(1)"/>').toString('base64')] };
  assert.match((await make('A trap', base)).message.error!, /not a PNG, JPEG or WebP/);
  assert.equal(listImages().length, before);
  assert.equal(readImage('../../keys'), undefined);
  assert.doesNotThrow(() => deleteImage('../keys'));
  assert.ok((await imageMakers()).length === 4);
});

test('OpenAI shows a rough version first, and U1 says what the picture cost', async (t) => {
  const real = globalThis.fetch;
  t.after(() => void (globalThis.fetch = real));
  const sent: Array<{ url: string; body: unknown }> = [];
  let refuse = false;
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input.url ?? input);
    sent.push({ url, body: init.body });
    if (refuse) return new Response(JSON.stringify({ error: { code: 'moderation_blocked', message: 'Blocked' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    const kind = url.endsWith('/edits') ? 'image_edit' : 'image_generation';
    const b64_json = PNG.toString('base64');
    const events = [
      { type: `${kind}.partial_image`, b64_json, partial_image_index: 0 },
      { type: `${kind}.completed`, b64_json, usage: { input_tokens: 1100, output_tokens: 1000, total_tokens: 2100, input_tokens_details: { image_tokens: 1000, text_tokens: 100 } } },
    ];
    return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
  }) as typeof fetch;

  const request: ImageRequest = { maker: 'openai:gpt-image-2.6-flare', shape: 'tall', quality: 'max' };
  const { message, events } = await make('A lighthouse', request);
  assert.equal(message.error, undefined);
  assert.ok(events.some((event) => event.type === 'image_preview'));
  const { model, size, quality, prompt } = JSON.parse(sent[0].body as string);
  assert.deepEqual({ model, size, quality, prompt }, { model: 'gpt-image-2.6-flare', size: '1024x1536', quality: 'max', prompt: 'A lighthouse' });
  // 100 text tokens at $5, 1000 picture tokens at $8 and 1000 written at $30, each for a million.
  assert.ok(Math.abs(message.images![0].cost! - 0.0385) < 1e-9);

  const attached = { id: 'a', name: 'me.png', kind: 'image' as const, mimeType: 'image/png', size: PNG.length, data: PNG.toString('base64') };
  await make('Add a hat', request, [attached]);
  assert.match(sent.at(-1)!.url, /\/images\/edits$/);
  assert.ok(sent.at(-1)!.body instanceof FormData);

  refuse = true;
  assert.match((await make('Something else', request)).message.error!, /declined this description/);
  store.updateSettings({ blockOutside: true });
  assert.deepEqual((await imageMakers()).map((maker) => maker.id), ['local']);
  store.updateSettings({ blockOutside: false });
});

test('U1 offers a picture only when a message asks for one', () => {
  for (const text of ['Draw a picture of a cat', 'please make a logo for my café', 'Can you generate an image of rain?']) assert.ok(asksForImage(text), text);
  for (const text of ['Write a component that shows an image', 'Make an image gallery page', 'What is in this picture?', 'Create a Docker image', 'Draw a conclusion']) assert.ok(!asksForImage(text), text);
});

test('Nano Banana is explicitly selected, uses Google key and returns a valid local image with estimated cost', async t=>{
  const real=globalThis.fetch;
  let sent:any;
  globalThis.fetch=(async(input:any,init:any)=>{
    sent={url:String(input),body:JSON.parse(init.body),headers:init.headers};
    return Response.json({candidates:[{content:{parts:[{thought:true,inlineData:{mimeType:'image/png',data:PNG.toString('base64')}},{inlineData:{mimeType:'image/png',data:PNG.toString('base64')}}]}}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:1120,thoughtsTokenCount:10,candidatesTokensDetails:[{modality:'IMAGE',tokenCount:1120}]}});
  }) as typeof fetch;
  t.after(()=>{globalThis.fetch=real});
  const result=await make('A new picture',{maker:'google:gemini-nano-banana-3',quality:'auto',shape:'square'});
  assert.equal(result.message.error,undefined);
  assert.equal(sent.url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent');
  assert.equal(sent.headers['x-goog-api-key'],'synthetic-google-key');
  assert.equal(sent.body.generationConfig.imageConfig.imageSize,'1K');
  const image=result.message.images?.[0];
  assert.ok(image);
  assert.deepEqual(readImage(image!.id)?.data,PNG);
  assert.ok(Math.abs(image!.cost!-(100*1.5+1120*30+10*7.5)/1e6)<1e-9);
});
