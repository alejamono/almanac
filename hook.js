// Ankhway hook picker (UX-SPEC section 6). Shared by tools/build-hooks.js (node) and the app (fallback).
// A hook is one existing sentence. Only cutting is allowed: never a new word.
(function(root){
'use strict';
const MIN=40,MAX=180,FALLBACK_MAX=220;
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
const UNITS='(?:kg|g|mg|t|m|cm|mm|tonnes?|tons?|metres?|meters?|centimetres?|centimeters?|millimetres?|kilograms?|grams?)';
const NUM=new RegExp('\\d[\\d.,]*(?:\\s?[–-]\\s?\\d[\\d.,]*)?\\s?(?:'+UNITS+'|km|km\\/h|mph|L|l|ml|litres?|liters?|kilometres?|kilometers?|years?|months?|weeks?|days?|hours?|minutes?|seconds?|%|per ?cent|percent|times|eggs?|young|cubs?|pups?|calves|individuals|species|teeth|million|billion|thousand)\\b|\\b(?:up to|over|more than|as many as|as much as|at least|nearly|almost|about|around|some)\\s+(?:\\d|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|a hundred|a thousand)|\\b(?:hundreds|thousands|millions) of\\b');
// records: the one thing that rescues a measurement sentence
const REC=/\b(?:largest|biggest|fastest|tallest|heaviest|smallest|longest|oldest|deadliest|rarest|loudest|strongest|highest|slowest|deepest|farthest|furthest|record|world's)\b/i;
const SIZEREC=/\b(?:largest|biggest|tallest|heaviest|smallest|longest|record|world's)\b/i;
const ONLY=/\b(?:only|sole|unique|unlike any|no other|one of the few|rarely|never)\b/i;
const ABLE=/\b(?:can|able to|capable of|known to|been (?:seen|observed|recorded|known))\b/i;
const SPEED=/\bkm\/h\b|\bspeeds?\b|\bsprint|\bgallop|\boutrun|\bleap|\bjump/i;
const BEHAV=/\b(?:kill|spit|swallow|mimic|pronk|stott|bury|buri|steal|stole|sleep|slept|dive|diving|fake|faking|feign|play|ambush|stalk|chase|charg|hunt|fight|fought|drag|hoist|carry|carri|climb|dig|burrow|roar|laugh|whoop|sing|song|call|drum|danc|display|groom|huddl|sunbath|bask|wallow|swim|scaveng|cach|hoard|store|trick|deceiv|lure|spray|scent|mark|teach|taught|learn|cooperat|guard|sentinel|sentry|babysit|defend|mob|attack|bite|sting|crush|crack|smash|tool|roll|somersault|tumbl|migrat)[a-z]*\b/i;
const DIET=/\b(?:eats?|eating|ate|feeds? on|preys? on|prey|diet|drinks?|drinking|swallow|bones?|carrion|dung|venom|poison|toxic|immune|scorpions?|snakes?|termites?|honey)[a-z]*\b/i;
const SOCIAL=/\b(?:monogam|polygam|mates? for life|pair bond|pairs?|clans?|packs?|prides?|herds?|harems?|troops?|mobs?|colon(?:y|ies)|matriarch|dominant|dominance|helpers?|siblings?|family|families|raise|rear|cubs?|pups?|calves|chicks?|young|offspring|bachelor|coalitions?|cooperative|communal|social)[a-z]*\b/i;
const LORE=/\bname (?:comes|derives|is derived|originates|means|refers)|\bnamed (?:after|for)\b|\bknown as\b|\bcalled\b|\bmeans\b|\bmeaning\b|\bfolklore\b|\blegend|\bmyth|\bbelie(?:f|ve)|\bsuperstiti|\bsacred\b|\bomen\b|\bproverb|\bnational (?:bird|animal|flower|tree|symbol)\b|\bancient\b|\btradition/i;
// dry: sizes, status, habitat, taxonomy
const MEAS=/\b(?:lengths?|long|heights?|tall|weighs?|weigh(?:ing|ed|ts?)|mass|measur(?:es?|ing|ed)|wingspans?|shoulder|head-and-body|head and body|body size|tail|averag(?:es?|ing|ed)|ranges? (?:from|between))\b/i;
const MUNIT=new RegExp('\\d\\s?'+UNITS+'\\b');
const STATUS=/\bpopulations?\b|\bIUCN\b|\bRed List\b|\blisted as\b|\bLeast Concern\b|\bendangered\b|\bthreatened\b|\bvulnerable\b|\bconservation\b|\bdeclin|\bprotected\b|\bextinct|\bCITES\b|\bpoach|\bhabitat loss\b|\bcommon and widespread\b|\bwidespread\b/i;
const TAX=/\bdescribed by\b|\bsubspecies\b|\bgenus\b|\bIUCN\b|\bclassified\b|\bsynonym|\btaxonom|\bbinomial\b|\bspecies of\b|\bmember of the\b|\bbelongs to\b|\bclade\b|\bphylogen/i;
const LIVES=/\bnative to\b|\bfound (?:in|throughout|across|from)\b|\binhabits?\b|\boccurs?\b|\bendemic to\b|\bhabitats?\b|\bprefers?\b|\bfavou?rs?\b|\bdistribut|\branges? (?:across|from|through|over)\b|\bwidespread\b|\b(?:savannah?s?|woodlands?|grasslands?|scrublands?|forests?|wetlands?|bushveld|shrublands?) (?:and|or|,)/i;
const DANG=/^(?:(?:It|They) also|This|These|However|Also|Both|Such|Those|Other|Others|Another|Like|Unlike|In addition|Additionally|Furthermore|Moreover|Similarly|Thus|Therefore|Here|There|Then|Instead|Nevertheless|For example|For instance|As a result|In contrast|Conversely|Hence|Yet|But|And|Or|So|He|She|His|Her|The former|The latter|One|Some|Most|Many|Several|In \d{4}|As of|According to|A study|Studies|Research)\b/;
const STRONG=/\bmonogam|\bmates? for life\b|\bmatriarch|\bbabysit|\bsentinel|\bsentry\b|\bhelp(?:ers?)? (?:to )?(?:raise|rear)|\bpronk|\bstott|\btrickster\b|\blaugh|\bimmune\b|\bvenom|\btools?\b/i;
const ADMIN=/\beradicat|\bhunting areas?\b|\bcaptiv|\bzoos?\b|\blivestock\b|\bfarmers?\b|\bpests?\b|\btrade\b|\bstrychnine\b|\bculls?|\bmanagement\b|\bnational parks?\b|\breserves?\b|\bspermatozoa|\boestrus|\bestrus|\bgestat|\bweaned\b|\bsexual(?:ly)? matur|\btestes\b|\bparasit|\bdiseases?\b|\bhairs?\b|\bpelage\b|\bskull\b|\bdental\b/i;
const isMeasure=t=>MUNIT.test(t)&&MEAS.test(t);
function score(t){
  let s=0;
  const rec=REC.test(t);
  if(rec)s+=4;
  if(ONLY.test(t))s+=2;if(ABLE.test(t))s+=2;if(SPEED.test(t))s+=3;
  if(BEHAV.test(t))s+=2;if(DIET.test(t))s+=2;if(SOCIAL.test(t))s+=2;if(LORE.test(t))s+=2;
  if(STRONG.test(t))s+=3;
  if(NUM.test(t))s+=1;
  if(isMeasure(t)&&!SIZEREC.test(t)&&!/km\/h/.test(t))s-=8;
  if(STATUS.test(t))s-=4;if(LIVES.test(t))s-=3;if(TAX.test(t))s-=3;
  if(ADMIN.test(t))s-=3;
  if(t.length>140)s-=1;if(/[;:]/.test(t))s-=1;
  if(/\b(?:19|20)\d\d\b/.test(t))s-=2; // dated study/admin sentences
  if(/\b(?:et al|study|studies|researchers?|recorded in|reported)\b/i.test(t))s-=1;
  return s;
}
// wiki headings never mined for hooks (their sub-sections are skipped too). Etymology is fine.
const SKIP=/taxonom|classif|phylogen|evolution|systematic|subspecies|subgenera|nomenclature|\bspecies\b|\braces\b|formerly placed|fossil|genetic|hybrid|gallery|see also|references|notes|footnotes|external links|further reading|bibliography|sources|citations|literature/i;
// secs: wiki sections [[heading,level,text],...] -> texts worth mining (lead first)
function sections(secs){
  const out=[];let cut=0;
  for(const x of secs||[]){
    const h=x[0]||'',lv=x[1]||1;
    if(cut&&lv>cut)continue;cut=0;
    if(h&&SKIP.test(h)&&!/^etymology$/i.test(h.trim())){cut=lv;continue}
    if(x[2])out.push(x[2]);
  }
  return out;
}
// e: entries.json row {sum,facts}; d: dex.json row {notes,flav}; lead: wiki lead text (optional); body: other wiki section texts (optional)
function pick(e,d,lead,body){
  e=e||{};d=d||{};
  const sum=split(e.sum),flav=split(d.flav),ld=split(lead),c=[];
  (e.facts||[]).forEach(f=>c.push(...split(f)));
  (d.notes||[]).forEach(f=>c.push(...split(f)));
  c.push(...sum.slice(1),...flav,...ld.slice(1));
  const nb=c.length;
  (body||[]).forEach(b=>String(b||'').split(/[\n\r]+/).forEach(p=>c.push(...split(p))));
  let best='',bs=0,k=-1;const seen=new Set();
  for(const raw of c){
    k++;
    if(seen.has(raw))continue;seen.add(raw);
    if(!okShape(raw)||DANG.test(raw))continue; // a dangling opener needs the sentence before it: never a hook
    const t=trim(raw);if(!t||t.length<MIN||t.length>MAX)continue;
    let s=score(t);if(s>0&&k<nb)s+=2;if(s>bs){bs=s;best=t} // ties keep the earlier (preferred) source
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
const api={pick,split,trim,score,strip,verify,sections};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.Hook=api;
})(typeof self!=='undefined'?self:this);
