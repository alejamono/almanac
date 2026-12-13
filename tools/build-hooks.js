#!/usr/bin/env node
// Builds data/hooks.json ({"<id>": "sentence"}) using the rules in hook.js (UX-SPEC section 6).
// Sources: entries.json facts/sum, dex.json notes/flav, whole wiki article (minus taxonomy-ish sections). Never invents text.
// Run from anywhere: node tools/build-hooks.js
'use strict';
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),Hook=require(path.join(root,'hook.js'));
const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),'utf8'));
const E=read('data/entries.json');
let DX={};try{DX=read('data/dex.json')}catch(e){console.warn('no dex.json')}
const leads={},bodies={};
try{
  const ix=read('data/wiki/index.json'),shards={};
  for(const [id,si] of Object.entries(ix.map)){
    const f=ix.shards[si];
    if(!(f in shards)){try{shards[f]=read('data/wiki/'+f)}catch(e){shards[f]=null;console.warn('shard missing: '+f)}}
    const a=shards[f]&&shards[f][id];if(!a||!a.s)continue;
    const lead=a.s.find(x=>x[0]==='');if(lead&&lead[2])leads[id]=lead[2];
    bodies[id]=Hook.sections(a.s.filter(x=>x[0]!==''));
  }
}catch(e){console.warn('no wiki index, building without articles')}
const out={};let none=0,bad=0;
for(const e of E){
  const d=DX[e.i]||{},lead=leads[e.i]||'';
  const body=bodies[e.i]||[];
  const hook=Hook.pick(e,d,lead,body);
  if(!hook){none++;continue}
  const sources=[e.sum,...(e.facts||[]),d.flav,...(d.notes||[]),lead,...body].filter(Boolean);
  if(!Hook.verify(hook,sources)){bad++;console.warn('dropped (not a substring of its source): '+e.i+' '+hook);continue}
  out[e.i]=hook;
}
fs.writeFileSync(path.join(root,'data/hooks.json'),JSON.stringify(out,null,0).replace(/","/g,'",\n"'));
const lens=Object.values(out).map(h=>h.length);
console.log(`hooks: ${lens.length} of ${E.length} entries, ${none} with no usable text, ${bad} dropped by the substring check`);
console.log(`over 180 chars (fallback first sentences): ${lens.filter(n=>n>180).length}; wiki leads read: ${Object.keys(leads).length}`);
