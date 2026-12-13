// Ankhdex hook picker (UX-SPEC section 6). Shared by tools/build-hooks.js (node) and the app (fallback).
// A hook is one existing sentence. Only cutting is allowed: never a new word.
(function(root){
'use strict';
const MIN=40,MAX=150,FALLBACK_MAX=220;
// bracketed unit conversions, e.g. "(330 lb)", "(10.0–11.0 ft)", "(5.7–7.6 short tons)"
const UNIT=/\s?\((?=[^()]*\d)[^()]*(?:\d\s?(?:lbs?|ft|in(?!\s+[a-z])|mi|mph|oz|yd|sq\s?mi|acres?|short tons?|long tons?|st|cu\s?ft|fl\s?oz|US gal|imp gal)\b|°F)[^()]*\)/g;
const strip=t=>String(t||'').replace(UNIT,'');
const ABBR=/^(?:[A-Za-z]|Dr|Mr|Mrs|St|Mt|vs|cf|ca|e\.g|i\.e|spp?|subsp|ssp|var|approx|est|No|Fig|incl|[A-Z]\.[A-Z])$/;
function split(text){
  const t=String(text||''),out=[],re=/[.!?]["”’')\]]*\s+(?=["“(]?[A-Z0-9])/g;let s=0,m;
  while((m=re.exec(t))){
    const w=(t.slice(s,m.index).match(/([^\s(]+)$/)||[])[1]||'';
    if(t[m.index]==='.'&&ABBR.test(w))continue;
    out.push(t.slice(s,m.index+m[0].replace(/\s+$/,'').length));s=m.index+m[0].length;
  }
  if(s<t.length)out.push(t.slice(s));
  return out.map(x=>x.trim()).filter(Boolean);
}
const balanced=t=>{let n=0;for(const ch of t){if(ch==='(')n++;else if(ch===')'&&--n<0)return false}return n===0&&(t.match(/["“”]/g)||[]).length%2===0};
const VERBISH=/\b(?:is|are|was|were|has|have|had|can|may|will|do|does|did|[a-z]{3,}(?:s|ed))\b/;
const full=t=>balanced(t)&&VERBISH.test(t)&&!/\b(?:the|a|an|of|to|in|on|at|by|for|from|as|or|and|its|their|which|that)$/i.test(t);
const okShape=t=>/^["“]?[A-Z0-9]/.test(t)&&/[.!?]["”]?$/.test(t)&&!/[\n\r=]/.test(t)&&balanced(t);
// cut only: drop unit conversions, then cut at a semicolon or ", with" / ", and" when what is left is a full sentence
function trim(s,max){
  max=max||MAX;const t=strip(s).trim();
  if(t.length<=max)return t;
  const cuts=[];let i=t.indexOf(';');if(i>0)cuts.push(i);
  const re=/, (?:with|and)\b/g;let m;
  while((m=re.exec(t))){if(/,[^,]{1,30}$/.test(t.slice(0,m.index)))continue;cuts.push(m.index)} // skip "x, y, and z" lists
  cuts.sort((a,b)=>b-a);
  for(const c of cuts){const left=t.slice(0,c).trim();if(left.length>=MIN&&left.length<max&&full(left))return left+'.'}
  return null;
}
const NUM=/\d[\d.,]*(?:\s?[–-]\s?\d[\d.,]*)?\s?(?:kg|g|t|mg|m|cm|mm|km|km\/h|mph|L|l|ml|litres?|liters?|tonnes?|tons?|metres?|meters?|kilometres?|kilometers?|kilograms?|grams?|years?|months?|weeks?|days?|hours?|minutes?|seconds?|%|per ?cent|percent|times|eggs?|young|cubs?|pups?|calves|individuals|species|teeth|million|billion|thousand)\b|\b(?:up to|over|more than|as many as|as much as|at least|nearly|almost|about|around|some)\s+(?:\d|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|a hundred|a thousand)|\b(?:hundreds|thousands|millions) of\b/;
const SUP=/\b(?:largest|biggest|fastest|tallest|heaviest|smallest|only|sole|longest|most|oldest|deadliest|rarest|loudest|strongest|highest|record)\b/i;
const VERB=/\b(?:kill|spit|sprint|swallow|mimic|pronk|bury|buri|steal|stole|sleep|slept|dive|diving|fake|faking|venom|poison)[a-z]*\b/i;
const NAME=/\bname (?:comes|derives|is derived|originates)|\bnamed (?:after|for)\b|\bknown as\b|\bcalled\b/i;
const TAX=/\bdescribed by\b|\bsubspecies\b|\bgenus\b|\bfamily\b|\bIUCN\b|\bclassified\b|\bsynonym|\blisted as\b|\bRed List\b|\btaxonom/i;
const LIVES=/\bnative to\b|\bfound in\b|\binhabits?\b|\boccurs in\b|\bendemic to\b/i;
const DANG=/^(?:This|These|However|Also|Both|Such|Those|Other|Others|Another|Like|Unlike|In addition|Additionally|Furthermore|Moreover)\b/;
function score(t){
  let s=0;
  if(NUM.test(t))s+=3;if(SUP.test(t))s+=3;if(VERB.test(t))s+=2;if(NAME.test(t))s+=1;
  if(TAX.test(t))s-=3;if(LIVES.test(t)&&!/\d/.test(t))s-=2;
  return s;
}
// e: entries.json row {sum,facts}; d: dex.json row {notes,flav}; lead: wiki lead section text (optional)
function pick(e,d,lead){
  e=e||{};d=d||{};
  const sum=split(e.sum),flav=split(d.flav),ld=split(lead),c=[];
  (e.facts||[]).forEach(f=>c.push(...split(f)));
  (d.notes||[]).forEach(f=>c.push(...split(f)));
  c.push(...sum.slice(1),...flav,...ld.slice(1));
  let best='',bs=0;const seen=new Set();
  for(const raw of c){
    if(seen.has(raw))continue;seen.add(raw);
    if(!okShape(raw)||DANG.test(raw))continue; // a dangling opener needs the sentence before it: never a hook
    const t=trim(raw);if(!t||t.length<MIN||t.length>MAX)continue;
    const s=score(t);if(s>bs){bs=s;best=t} // ties keep the earlier (preferred) source
  }
  if(best)return best;
  for(const first of [sum[0],flav[0],ld[0]]){
    if(!first||/[\n\r]/.test(first))continue;
    const t=trim(first,FALLBACK_MAX);if(t)return t;
  }
  return '';
}
// true when hook is an exact substring of one source text once the allowed trims are applied
function verify(hook,sources){
  const h=hook.replace(/\.$/,'');
  return sources.some(s=>{const t=strip(s);return t.includes(hook)||t.includes(h)});
}
const api={pick,split,trim,score,strip,verify};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.Hook=api;
})(typeof self!=='undefined'?self:this);
