import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import type { FirstLaunchBenchmark } from '../shared/firstBenchmark.js';
import { DATA_DIR, store } from './store.js';
import { getBuildInfo } from './updates.js';

const file=path.join(DATA_DIR,'first-launch-benchmark.json');
const schema=z.object({
  schema:z.literal(1),at:z.number().int().nonnegative(),platform:z.enum(['darwin','linux','win32','aix','freebsd','openbsd','sunos','android','haiku','cygwin','netbsd']),arch:z.enum(['x64','arm64','arm','ia32','loong64','mips','mipsel','ppc','ppc64','riscv64','s390','s390x','unknown']),
  logicalCores:z.number().int().positive(),memoryGiB:z.number().positive(),freeMemoryGiB:z.number().nonnegative(),diskFreeGiB:z.number().nonnegative().nullable(),
  cpuHashMiBPerSecond:z.number().positive(),serverUptimeMsAtSample:z.number().nonnegative(),buildId:z.string().regex(/^[\w.-]{1,100}$/),modelInference:z.literal('not-measured'),
  recommendation:z.object({profile:z.enum(['quiet','balanced']),summary:z.string().max(300)}).strict()
}).strict();
const gib=(bytes:number)=>Math.round(bytes/1024**3*10)/10;
/** Validate the exact bytes of a local diagnostic report. */
export function isValidBenchmarkBytes(bytes: Buffer): boolean {
  try { return bytes.length <= 8192 && schema.safeParse(JSON.parse(bytes.toString('utf8'))).success; }
  catch { return false; }
}

export function readFirstBenchmark(): FirstLaunchBenchmark|null {
  try {
    const info=fs.lstatSync(file);
    if (!info.isFile() || info.size>8192 || info.nlink!==1) return null;
    return schema.parse(JSON.parse(fs.readFileSync(file,'utf8')));
  } catch { return null; }
}

/** A small fixed SHA-256 CPU sample, never a GPU stress test or speculative tokens/s.
 * No network, personal identifiers, user content, model calls or persistent settings changes. */
export function ensureFirstBenchmark(): FirstLaunchBenchmark {
  const saved=readFirstBenchmark();
  if (saved) return saved;
  const sample=Buffer.alloc(4*1024**2,0xa7);
  const start=performance.now();
  for(let i=0;i<4;i++) crypto.createHash('sha256').update(sample).digest();
  const time=Math.max(performance.now()-start,0.001);
  const memoryGiB=gib(os.totalmem());
  let diskFreeGiB:number|null=null;
  try {const disk=fs.statfsSync(DATA_DIR);diskFreeGiB=gib(disk.bavail*disk.bsize);} catch {}
  const quiet=memoryGiB<16 || (os.platform()==='darwin' && os.arch()==='x64');
  const buildId=getBuildInfo(store.getProjectRoot()).buildId;
  const report:FirstLaunchBenchmark={
    schema:1,at:Date.now(),platform:os.platform(),arch:os.arch(),logicalCores:os.availableParallelism(),memoryGiB,freeMemoryGiB:gib(os.freemem()),diskFreeGiB,
    cpuHashMiBPerSecond:Math.round(16*1000/time*10)/10,serverUptimeMsAtSample:Math.round(process.uptime()*1000),buildId:/^[\w.-]{1,100}$/.test(buildId)?buildId:'unknown',modelInference:'not-measured',
    recommendation:{profile:quiet?'quiet':'balanced',summary:quiet?'Start with a small quantized local chat model and one task at a time. Measure actual inference separately.':'Start with balanced settings and a model that fits available memory. Measure actual inference separately.'}
  };
  // Validate the exact export schema and write through a private temporary file.
  const normalized=schema.parse(report);
  fs.mkdirSync(DATA_DIR,{recursive:true,mode:0o700});
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  try {fs.writeFileSync(tmp,JSON.stringify(normalized,null,2)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}
  finally {fs.rmSync(tmp,{force:true});}
  return normalized;
}
