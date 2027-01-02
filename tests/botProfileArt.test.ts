import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Bot as Icon } from 'lucide-react';
import { BotProfileArt } from '../src/components/catalog/plugins/BotProfileArt.js';
import type { Bot } from '../shared/types.js';
test('local profile artwork renders stable SVG geometry, with no external resource or injected markup',()=>{
 const bot:Bot={id:'sample',name:'<bad> Sample',description:'Research',instructions:'Read.',hue:42,artworkSeed:'abcdef123456'};
 const art=()=>renderToStaticMarkup(createElement(BotProfileArt,{bot,Icon}));
 assert.equal(art(),art());
 assert.match(art(),/<svg/);
 assert.match(art(),/&lt;S/);
 assert.doesNotMatch(art(),/<bad>|<image|href=|src=/);
});

import { createBotIdentity, botProfileBio } from '../shared/botIdentity.js';
import { BotProposalCard } from '../src/components/BotProposalCard.js';
test('proposal displays the same locally generated identity and approval without network imagery',()=>{
 const identity=createBotIdentity('science','proposal-23456789abcd');
 const html=renderToStaticMarkup(createElement(BotProposalCard,{proposal:{goal:'Investigate reproducibility',domain:'science',model:'local',webAllowed:false,status:'pending',profile:identity},busy:false}));
 assert.ok(html.includes(identity.name)&&html.includes(identity.jobTitle)&&html.includes(identity.bio));
 assert.match(html,/bot-proposal-avatar/);
 assert.match(html,/Approve &amp; create/);
 assert.doesNotMatch(html,/<image|href=|src=/);
 assert.ok(botProfileBio({name:'Legacy',description:'Research',instructions:'Read.'}).length>0);
});
