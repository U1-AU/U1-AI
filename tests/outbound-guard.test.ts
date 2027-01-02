import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicSocketLookup, guardedOutboundFetch } from '../server/outboundFetch.js';

test('the actual socket lookup rejects a changed private DNS answer instead of re-resolving an approved name', async()=>{
 let hits=0;
 const resolve=async()=>{hits++;return [{address:hits===1?'93.184.216.34':'127.0.0.1',family:4}];};
 // A separate first validation can see a public destination. Socket lookup must enforce its own answer.
 assert.equal((await resolve())[0].address,'93.184.216.34');
 await assert.rejects(publicSocketLookup('example.test',false,resolve),/private|loopback/i);
 assert.equal(hits,2);
 await assert.rejects(publicSocketLookup('example.test',false,async()=>[{address:'93.184.216.34',family:4},{address:'169.254.169.254',family:4}]),/private|loopback/i);
 assert.deepEqual(await publicSocketLookup('example.test',false,async()=>[{address:'93.184.216.34',family:4}]),[{address:'93.184.216.34',family:4}]);
});
test('only a deliberately configured local connector may resolve loopback; public URL fetch rejects local literals',async()=>{
 await assert.rejects(guardedOutboundFetch('http://127.0.0.1:1/'),/private|loopback/i);
 await assert.rejects(guardedOutboundFetch('http://user:secret@example.test/'),/credentials/i);
 assert.deepEqual(await publicSocketLookup('localhost',true,async()=>[{address:'::1',family:6}]),[{address:'::1',family:6}]);
 await assert.rejects(publicSocketLookup('outside.test',true,async()=>[{address:'127.0.0.1',family:4}]),/private|loopback/i);
});

test('an explicit loopback connector can read its local response, while public fetch cannot use that address',async(t)=>{
 const {createServer}=await import('node:http');
 const server=createServer((_req,res)=>res.end('local test fixture'));
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const port=(server.address() as {port:number}).port;
 const url=`http://127.0.0.1:${port}/`;
 await assert.rejects(guardedOutboundFetch(url),/private|loopback/i);
 const res=await guardedOutboundFetch(url,{},true);
 assert.equal(await res.text(),'local test fixture');
});
