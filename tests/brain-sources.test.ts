import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BrainSources, PUBLIC_BRAIN_SOURCES } from '../src/components/settings/BrainSources';

test('native source directory is explicit links only, and offline mode hides all external links', () => {
  const urls = PUBLIC_BRAIN_SOURCES.flatMap(group => group.links.map(link => link.url));
  assert.equal(urls.length, new Set(urls).size);
  for (const source of urls) {
    const url = new URL(source);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.username, '');
    assert.equal(url.password, '');
  }
  const online = renderToStaticMarkup(createElement(BrainSources, {blocked:false, connections:[]}));
  assert.match(online, /links only, not downloaded, indexed or connected/);
  assert.match(online, /href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//);
  const offline = renderToStaticMarkup(createElement(BrainSources, {blocked:true, connections:[]}));
  assert.doesNotMatch(offline, /href=/);
  assert.match(offline, /Outside connections are blocked/);
});

test('connection list distinguishes disabled, unverified, failed and last checked online', () => {
  const connections = [
    {id:'a', name:'Database A', enabled:true, createdAt:0},
    {id:'b', name:'Database B', enabled:false, createdAt:0},
    {id:'c', name:'Database C', enabled:true, status:'error' as const, createdAt:0},
    {id:'d', name:'Database D', enabled:true, status:'online' as const, createdAt:0},
  ];
  const html = renderToStaticMarkup(createElement(BrainSources,{blocked:false, connections}));
  for (const label of ['Enabled, not verified','Disabled','Last check failed','Last checked online']) assert.match(html, new RegExp(label));
  assert.doesNotMatch(html, /api[_-]?key/i);
});
