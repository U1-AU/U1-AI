import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { toFile } from 'openai';
import { SHAPES } from '../shared/images.js';
import { costOf } from '../shared/prices.js';
import type { ChatMessage, Conversation, ImageMaker, ImageRequest, MadeImage, StreamEvent } from '../shared/types.js';
import { recordAnswer, recordRequest } from './analytics.js';
import { googleImageKey, openaiClient, plainError } from './cloud.js';
import { addSpending, assertWithinLimit } from './limits.js';
import { DATA_DIR, store } from './store.js';

/**
 * Makes pictures from a description, with OpenAI's image models or with an app on this computer
 * that has the interface of Stable Diffusion web UI, such as Draw Things.
 */

const DIR = path.join(DATA_DIR, 'images');
const ID = /^[0-9a-f-]{36}$/;
/** 7860 is what these apps usually use. Draw Things sometimes starts on the other. */
const PORTS = process.env.U1_IMAGE_PORT ? [Number(process.env.U1_IMAGE_PORT)] : [7860, 7859];
const MAX_IMAGE = 60 * 1024 * 1024;

// ---------------------------------------------------------------- an app on this computer

function local(port: number, at: string, body?: unknown, options: { signal?: AbortSignal; timeout?: number } = {}): Promise<any> {
  // Not `fetch`, which gives up after five minutes. A slow computer can need longer for one picture.
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        path: at,
        method: data ? 'POST' : 'GET',
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
        signal: options.signal,
        timeout: options.timeout,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_IMAGE * 2) request.destroy(new Error('The picture is too large.'));
          else chunks.push(chunk);
        });
        response.on('end', () => {
          try {
            const answer = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (response.statusCode === 200) resolve(answer);
            else reject(new Error(String(answer.detail || answer.error || `It answered with ${response.statusCode}.`).slice(0, 300)));
          } catch {
            reject(new Error('It gave an answer that U1 can’t read.'));
          }
        });
        response.on('error', reject);
      },
    );
    request.on('timeout', () => request.destroy(new Error('It did not answer in time.')));
    request.on('error', reject);
    request.end(data);
  });
}

async function findLocal(): Promise<{ port: number; name: string; model?: string } | undefined> {
  for (const port of PORTS) {
    try {
      const options = await local(port, '/sdapi/v1/options', undefined, { timeout: 1200 });
      const model = options.sd_model_checkpoint ?? options.model;
      return { port, name: 'sd_model_checkpoint' in options ? 'Stable Diffusion' : 'Draw Things', model: typeof model === 'string' ? model : undefined };
    } catch {
      // Nothing there, or something else.
    }
  }
  return undefined;
}

// ---------------------------------------------------------------- makers

export async function imageMakers(): Promise<ImageMaker[]> {
  const here = await findLocal();
  const makers: ImageMaker[] = here ? [{ id: 'local', name: here.name, about: here.model ? `On this computer, with ${here.model}` : 'On this computer' }] : [];
  if (store.getSettings().allowPaidModels===true && openaiClient() && !store.getSettings().blockOutside) {
    makers.push(
      { id: 'openai:gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare', about: 'OpenAI, quick' },
      { id: 'openai:gpt-image-2.6-sunburst', name: 'GPT Image 2.6 Sunburst', about: 'OpenAI, finest detail' },
    );
  }
  if (store.getSettings().allowPaidModels===true && googleImageKey() && !store.getSettings().blockOutside) makers.push({id:'google:gemini-nano-banana-3',name:'Nano Banana 3',about:'Google · paid API, 1K output; image output about US$0.0336 plus input and thinking'});
  return makers;
}

interface Made {
  data: Buffer;
  read?: number;
  readImages?: number;
  written?: number;
  charged?: number;
}

async function withOpenai(request: ImageRequest, prompt: string, sources: Buffer[], signal: AbortSignal, onPreview: (base64: string) => void): Promise<Made> {
  const client = openaiClient();
  if (!client) throw new Error('Add your OpenAI key under Models, Cloud, to make pictures with ChatGPT’s image models.');
  const body = {
    model: request.maker.replace(/^openai:/, ''),
    prompt,
    size: SHAPES[request.shape].size,
    quality: request.quality,
    output_format: 'png',
    partial_images: 2,
    stream: true,
  } as const;
  try {
    const stream = sources.length
      ? await client.images.edit(
          { ...body, image: await Promise.all(sources.map((data, index) => toFile(data, `picture-${index + 1}.${typeOf(data).extension}`, { type: typeOf(data).mime }))) },
          { signal },
        )
      : await client.images.generate(body, { signal });
    for await (const event of stream) {
      if ('usage' in event) {
        const { usage } = event;
        return {
          data: Buffer.from(event.b64_json, 'base64'),
          read: usage.input_tokens,
          readImages: usage.input_tokens_details?.image_tokens ?? 0,
          written: usage.output_tokens,
        };
      }
      onPreview(event.b64_json);
    }
  } catch (error) {
    if ((error as { code?: string }).code === 'moderation_blocked') throw new Error('OpenAI declined this description. Change it, then try again.');
    throw plainError('openai', error);
  }
  throw new Error('OpenAI ended without a picture. Try again.');
}

/** Explicit Google image selection only. No automatic cloud fallback or search add-ons. */
async function withGoogleImage(request:ImageRequest,prompt:string,sources:Buffer[],signal:AbortSignal):Promise<Made>{
  const key=googleImageKey();
  if(!key)throw new Error('Connect Google under Models → Cloud before using Nano Banana.');
  if(sources.reduce((n,b)=>n+b.length,0)>15*1024*1024)throw new Error('Reference images are too large for this integration.');
  const ratio:Record<string,string>={square:'1:1',wide:'3:2',tall:'2:3'};
  const parts=[{text:prompt},...sources.map(data=>({inlineData:{mimeType:typeOf(data).mime,data:data.toString('base64')}}))];
  const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent',{
    method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},redirect:'error',
    body:JSON.stringify({contents:[{role:'user',parts}],generationConfig:{responseModalities:['IMAGE'],candidateCount:1,imageConfig:{imageSize:'1K',...(ratio[request.shape]?{aspectRatio:ratio[request.shape]}:{})},thinkingConfig:{thinkingLevel:'MINIMAL'}}}),
    signal:AbortSignal.any([signal,AbortSignal.timeout(180000)])
  });
  if(!response.ok)throw new Error('Nano Banana could not make the picture. Check your Google account, quota, and prompt.');
  if(Number(response.headers.get('content-length'))>MAX_IMAGE*2)throw new Error('The picture response is too large.');
  // Bound decoded response length even if the server uses chunked encoding.
  const reader=response.body?.getReader();if(!reader)throw new Error('Nano Banana did not return a picture.');
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>MAX_IMAGE*2){await reader.cancel();throw new Error('The picture response is too large.');}chunks.push(part.value);}}
  finally{reader.releaseLock();}
  const answer=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {candidates?:Array<{content?:{parts?:Array<{thought?:boolean;inlineData?:{mimeType?:string;data?:string}}>}}>;usageMetadata?:{promptTokenCount?:number;candidatesTokenCount?:number;thoughtsTokenCount?:number;candidatesTokensDetails?:Array<{modality?:string;tokenCount?:number}>}};
  const image=answer.candidates?.flatMap(c=>c.content?.parts??[]).find(p=>!p.thought&&typeof p.inlineData?.data==='string'&&/^image\/(png|jpeg|webp)$/.test(p.inlineData.mimeType??''))?.inlineData;
  if(!image?.data)throw new Error('Nano Banana returned no final image. Change the description or try again.');
  const data=Buffer.from(image.data,'base64');typeOf(data);if(data.length>MAX_IMAGE)throw new Error('The picture is too large.');
  const numeric=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:0;
  const use=answer.usageMetadata;
  const read=numeric(use?.promptTokenCount);
  const imageTokens=use?.candidatesTokensDetails?.filter(d=>d.modality==='IMAGE').reduce((sum,d)=>sum+numeric(d.tokenCount),0)||1120;
  const written=Math.max(imageTokens,numeric(use?.candidatesTokenCount))+numeric(use?.thoughtsTokenCount);
  const charged=(read*1.5+imageTokens*30+(written-imageTokens)*7.5)/1000000;
  return {data,read,written,charged};
}

async function onThisComputer(request: ImageRequest, prompt: string, sources: Buffer[], signal: AbortSignal): Promise<Made> {
  const app = await findLocal();
  if (!app) throw new Error('The picture app on this computer does not answer. Open it, and check that its API server is on.');
  // Draw Things refuses fields that it doesn't know, so only the few that both apps share are sent.
  const [width, height] = SHAPES[request.shape].local ?? [];
  const body = { prompt, ...(width && { width, height }), ...(sources.length && { init_images: [sources[0].toString('base64')] }) };
  const answer = await local(app.port, sources.length ? '/sdapi/v1/img2img' : '/sdapi/v1/txt2img', body, { signal });
  const image = answer.images?.[0];
  if (typeof image !== 'string') throw new Error(`${app.name} ended without a picture.`);
  return { data: Buffer.from(image.replace(/^data:[^,]+,/, ''), 'base64') };
}

// ---------------------------------------------------------------- files

/** Tells pictures apart by how they begin, so that nothing else is ever saved or shown as one. */
function typeOf(data: Buffer): { mime: string; extension: string } {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', extension: 'png' };
  if (data[0] === 0xff && data[1] === 0xd8) return { mime: 'image/jpeg', extension: 'jpg' };
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return { mime: 'image/webp', extension: 'webp' };
  throw new Error('This is not a PNG, JPEG or WebP picture.');
}

const place = (id: string, extension: string) => path.join(DIR, `${id}.${extension}`);

export function readImage(id: string): { data: Buffer; mime: string; extension: string } | undefined {
  if (!ID.test(id)) return undefined;
  try {
    const data = fs.readFileSync(place(id, 'image'));
    return { data, ...typeOf(data) };
  } catch {
    return undefined;
  }
}

/** Every picture that was made here, newest first. They stay when their chat is deleted. */
export function listImages(): MadeImage[] {
  let names: string[];
  try {
    names = fs.readdirSync(DIR);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      try {
        return [JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8')) as MadeImage];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteImage(id: string): void {
  if (!ID.test(id)) return;
  for (const extension of ['image', 'json']) fs.rmSync(place(id, extension), { force: true });
}

function save(image: MadeImage, data: Buffer): void {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(place(image.id, 'image'), data, { mode: 0o600 });
  fs.writeFileSync(place(image.id, 'json'), JSON.stringify(image), { mode: 0o600 });
}

// ---------------------------------------------------------------- an answer that is a picture

export async function answerWithImage(params: {
  conversation: Conversation;
  message: ChatMessage;
  emit: (event: StreamEvent) => void;
  signal: AbortSignal;
  titleUpdated?: string;
}): Promise<void> {
  const { conversation, message, emit, signal } = params;
  const request = message.image!;
  emit({ type: 'meta', messageId: message.id, model: conversation.model, conversationTitle: params.titleUpdated });
  const asked = conversation.messages.findLast((item) => item.role === 'user');
  const prompt = asked?.content.trim() || 'Improve this picture.';
  const sources = [
    ...(request.from ? [readImage(request.from)?.data] : []),
    ...(asked?.attachments ?? []).filter((item) => item.kind === 'image').map((item) => Buffer.from(item.data, 'base64')),
  ].filter((data): data is Buffer => Boolean(data));
  if (request.from && !sources.length) throw new Error('The picture to change was deleted.');
  sources.forEach(typeOf);

  const started = Date.now();
  const online = request.maker !== 'local';
  if (online && store.getSettings().allowPaidModels!==true) throw new Error('Free-only mode: connect a local image engine. Paid image generation is disabled.');
  if (online) assertWithinLimit(request.maker);
  const made = request.maker === 'google:gemini-nano-banana-3'
    ? await withGoogleImage(request,prompt,sources,signal)
    : online ? await withOpenai(request,prompt,sources,signal,(data)=>emit({type:'image_preview',data})) : await onThisComputer(request,prompt,sources,signal);
  const use = { read: made.read ?? 0, readImages: made.readImages, written: made.written ?? 0, charged:made.charged };
  if (online) addSpending(request.maker, use);
  if (signal.aborted) throw new Error('Stopped');
  typeOf(made.data);
  const image: MadeImage = {
    id: crypto.randomUUID(),
    prompt,
    ...request,
    cost: online ? costOf(request.maker, use) : undefined,
    createdAt: Date.now(),
  };
  save(image, made.data);
  message.images = [image];
  message.streaming = false;
  message.metrics = { model: request.maker, totalDurationMs: Date.now() - started };
  recordRequest(request.maker, { ...use, ms: Date.now() - started });
  recordAnswer(request.maker, true);
  conversation.updatedAt = Date.now();
  if (store.getConversation(conversation.id) === conversation) store.saveConversation(conversation);
  emit({ type: 'done', message, conversation });
}
