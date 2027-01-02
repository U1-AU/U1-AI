import dns from 'node:dns/promises';
import net, { type LookupFunction } from 'node:net';
import { Agent } from 'undici';
import { isPrivateAddress } from './addresses.js';

type Address = { address: string; family: number };
type ResolveAll = (host: string) => Promise<Address[]>;
const normalize=(host:string)=>host.toLowerCase().replace(/^\[|\]$/g,'').replace(/\.+$/,'');
const loopback=(host:string)=>['localhost','127.0.0.1','::1'].includes(normalize(host));
function hostAllowed(host:string,allowLoopback:boolean) {
  const h=normalize(host);
  if (allowLoopback&&loopback(h)) return;
  if (!h||h==='localhost'||h.endsWith('.local')||h.endsWith('.internal')||isPrivateAddress(h)) throw new Error('Private or loopback outbound address blocked.');
}
/** Use the exact validated records in the socket's lookup callback; the TLS
 * hostname and HTTP Host remain the original URL. Never validate then dial by name. */
export async function publicSocketLookup(host:string,allowLoopback=false,resolve:ResolveAll=h=>dns.lookup(h,{all:true})):Promise<Address[]> {
  hostAllowed(host,allowLoopback);
  const records=await resolve(host);
  if (!records.length) throw new Error('Outbound hostname has no addresses.');
  for(const r of records) {
    if (net.isIP(r.address)!==r.family|| (allowLoopback&&loopback(host)?!loopback(r.address):isPrivateAddress(r.address))) throw new Error('Private or loopback socket address blocked.');
  }
  return records;
}
export async function guardedOutboundFetch(input:Parameters<typeof fetch>[0],init:RequestInit={},allowLoopback=false):Promise<Response> {
  const url=new URL(input instanceof Request?input.url:String(input));
  if (!['https:','http:'].includes(url.protocol)) throw new Error('Unsupported outbound protocol.');
  if (url.username||url.password) throw new Error('Credentials in outbound URLs are blocked.');
  hostAllowed(url.hostname,allowLoopback);
  const lookup:LookupFunction=(host,opts,callback)=>{
    // Restrict the allowed local exception to a deliberately local connector URL.
    const local=allowLoopback&&loopback(url.hostname);
    if(normalize(host)!==normalize(url.hostname)) return callback(new Error('Outbound lookup unexpectedly changed hostname.'),'',0);
    void publicSocketLookup(host,local).then(records=>{
      const candidates=records.filter(r=>!opts.family||r.family===opts.family);
      if(!candidates.length) return callback(new Error('No allowed address for the requested family.'),'',0);
      if(opts.all) callback(null,candidates);else callback(null,candidates[0].address,candidates[0].family);
    },err=>callback(err instanceof Error?err:new Error(String(err)),'',0));
  };
  const dispatcher=new Agent({connect:{lookup}});
  try {
    const result=await globalThis.fetch(input,{...init,redirect:init.redirect==='error'?'error':'manual',dispatcher} as unknown as RequestInit);
    // close is graceful: in-flight response bodies remain readable until consumed.
    void dispatcher.close().catch(()=>{});
    return result;
  } catch(error) {void dispatcher.destroy().catch(()=>{});throw error;}
}
