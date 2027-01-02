import type { OrbMood } from './PrismOrb';
import { isProfessionalVoice, normalizeVoiceRate, voiceLocaleLabel, VOICE_RATE_DEFAULT } from '../../../../shared/voiceOptions';

export type Phase = 'starting' | 'listening' | 'hearing' | 'writing' | 'thinking' | 'speaking' | 'paused' | 'ready' | 'failed';
export type Voice = { name: string; locale: string; localeLabel?: string; provider?: 'macos-say' };
export type VoiceChoice = { id:string; name:string; locale:string; label:string; provider:'macOS'|'Device voice' };
export const PREVIEW_TEXT = 'Hello. This is your local U1 voice preview.';
export function localBrowserVoices(): SpeechSynthesisVoice[] {
  if(typeof window==='undefined')return [];
  return (window.speechSynthesis?.getVoices()??[]).filter(item=>item.localService===true&&isProfessionalVoice(item.name));
}
export function browserChoices(): VoiceChoice[] {
  return localBrowserVoices().map(item=>({id:'browser:'+item.voiceURI,name:item.name,locale:item.lang,label:voiceLocaleLabel(item.lang),provider:'Device voice'}));
}
export function readVoicePreference(): string {
  try { const value=localStorage.getItem('u1-voice')??''; return value && !/^(mac|browser):/.test(value)?'mac:'+value:value; } catch { return ''; }
}
export function readVoiceRate(): number {
  try {return normalizeVoiceRate(localStorage.getItem('u1-voice-rate'));} catch {return VOICE_RATE_DEFAULT;}
}
export function saveVoicePreference(voice:string,rate:number):void {
  try {localStorage.setItem('u1-voice',voice);localStorage.setItem('u1-voice-rate',String(normalizeVoiceRate(rate)));}catch{/* unavailable storage: this call only */}
}
export function pickBrowserVoice(selection:string): SpeechSynthesisVoice | undefined {
  const voices=localBrowserVoices();
  if(selection.startsWith('browser:'))return voices.find(item=>'browser:'+item.voiceURI===selection);
  if(selection.startsWith('mac:')) {
    const match=voices.find(item=>item.name===selection.slice(4));if(match)return match;
  }
  const locale=typeof navigator==='undefined'?'en':navigator.language;
  return voices.find(item=>item.lang.toLowerCase()===locale.toLowerCase())??voices.find(item=>item.lang.startsWith(locale.split('-')[0]))??voices[0];
}
// A bounded playback watchdog must allow the selected rate and longer replies.
export function playbackBudgetMs(text:string,rate:number,duration=0):number {
  const words=Math.max(text.trim().split(/\s+/).length,Math.ceil(text.length/4));
  const estimate=words/normalizeVoiceRate(rate)*60000;
  return Math.min(900000,Math.max(30000,estimate*2+15000,Number.isFinite(duration)?duration*1000+15000:0));
}
async function waitForBrowserVoice(selection:string,signal?:AbortSignal):Promise<SpeechSynthesisVoice|undefined> {
  if(signal?.aborted||typeof window==='undefined'||!window.speechSynthesis)return undefined;
  const available=pickBrowserVoice(selection);
  if(available||localBrowserVoices().length)return available;
  const synth=window.speechSynthesis;
  return new Promise(resolve=>{
    let finished=false;
    const done=(voice?:SpeechSynthesisVoice)=>{if(finished)return;finished=true;clearTimeout(timeout);synth.removeEventListener('voiceschanged',changed);signal?.removeEventListener('abort',abort);resolve(voice);};
    const changed=()=>{const voice=pickBrowserVoice(selection);if(voice||localBrowserVoices().length)done(voice);};
    const abort=()=>done();
    const timeout=setTimeout(()=>done(pickBrowserVoice(selection)),2500);
    synth.addEventListener('voiceschanged',changed);
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();else changed();
  });
}
export async function playBrowserVoice(text:string, selection:string, rate:number, signal?:AbortSignal):Promise<boolean> {
  const voice=await waitForBrowserVoice(selection,signal);
  if(!voice||typeof SpeechSynthesisUtterance==='undefined'||signal?.aborted)return Promise.resolve(false);
  return new Promise(resolve=>{
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.voice=voice;utterance.rate=normalizeVoiceRate(rate)/VOICE_RATE_DEFAULT;
    let finished=false;
    const done=(ok:boolean)=>{if(finished)return;finished=true;signal?.removeEventListener('abort',abort);clearTimeout(timeout);resolve(ok);};
    const abort=()=>{window.speechSynthesis.cancel();done(false);};
    const timeout=setTimeout(abort,playbackBudgetMs(text,rate));
    signal?.addEventListener('abort',abort,{once:true});
    utterance.onend=()=>done(true);utterance.onerror=()=>done(false);
    try{window.speechSynthesis.speak(utterance);}catch{done(false);}
  });
}

/** What the screen says U1 is doing, in big type. */
export const LABELS: Record<Phase, string> = {
  starting: 'Turning on the microphone…',
  listening: 'Listening',
  hearing: 'Go on, I’m listening',
  writing: 'One moment…',
  thinking: 'Thinking…',
  speaking: 'Speaking. Talk to interrupt.',
  paused: 'Paused',
  ready: 'Type to talk with U1',
  failed: 'Microphone transcription unavailable',
};

export const MOODS: Record<Phase, OrbMood> = {
  starting: 'idle',
  listening: 'listening',
  hearing: 'listening',
  writing: 'thinking',
  thinking: 'thinking',
  speaking: 'speaking',
  paused: 'resting',
  ready: 'idle',
  failed: 'resting',
};

/** How loud the sound in an analyser is now, 0 and up. */
export function loudness(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const value of samples) sum += value * value;
  return Math.sqrt(sum / samples.length);
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The sentence as sound from the Mac's voice, or the sentence itself where there is none. */
export async function speak(sentence: string, voice: string, rate=VOICE_RATE_DEFAULT, signal?:AbortSignal): Promise<Blob | string> {
  if(voice.startsWith('browser:')||signal?.aborted)return sentence;
  try {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: sentence.slice(0, 1400), rate:normalizeVoiceRate(rate), ...(voice ? { voice:voice.startsWith('mac:')?voice.slice(4):voice } : {}) }),
    });
    return res.ok ? await res.blob() : sentence;
  } catch {
    return sentence;
  }
}

/** Plays an explicit preview/read-aloud with no network voice and clean cancellation. */
export async function playLocalSpeech(text:string, voice:string, rate:number, signal?:AbortSignal, strict=false):Promise<boolean>{
  const result=await speak(text,voice,rate,signal);
  if(signal?.aborted)return false;
  if(typeof result==='string')return strict&&voice.startsWith('mac:')?false:playBrowserVoice(result,voice,rate,signal);
  const url=URL.createObjectURL(result), player=new Audio(url);
  try{return await new Promise<boolean>(resolve=>{
    let finished=false;
    const done=(ok:boolean)=>{if(finished)return;finished=true;signal?.removeEventListener('abort',abort);clearTimeout(timeout);player.onloadedmetadata=null;resolve(ok);};
    const abort=()=>{player.pause();done(false);};
    const started=Date.now();
    let timeout=setTimeout(abort,playbackBudgetMs(text,rate));
    player.onloadedmetadata=()=>{
      clearTimeout(timeout);
      timeout=setTimeout(abort,Math.max(1,playbackBudgetMs(text,rate,player.duration)-(Date.now()-started)));
    };
    signal?.addEventListener('abort',abort,{once:true});
    player.onended=()=>done(true);player.onerror=()=>done(false);player.onpause=()=>done(false);
    player.play().catch(()=>done(false));
  });}finally{URL.revokeObjectURL(url);}
}
