// Ankhway "ask the article": answer a plain question from the species' own Wikipedia text.
// Pure and offline: askArticle(question, sections) -> {hits:[{heading,text,score,words}], reason}
// sections = [[heading, level, text], ...] as stored in data/wiki shards. Only cutting, never rewording.
(function(root){
'use strict';

const SKIP=/^(references|external links|see also|further reading|notes|bibliography|citations|sources|footnotes|literature|gallery)\b/i;

const STOP=new Set(('a an the and or but if then than so as at by for from in into of on onto off out over to up down with without about '+
  'is are was were be been being am do does did doing done have has had having get gets got can could will would shall should may might must '+
  'i me my mine you your yours we us our ours he him his she her hers it its they them their theirs this that these those there here '+
  'what which who whom whose why when how whats hows whos '+
  'not no yes any some all each every very much many more most also too just really usually typically often ever never '+
  'tell know thing things kind type sort like please info information fact facts about anything something someone '+
  'animal animals creature creatures species plant plants bird birds one ones lot lots make made go goes going '+
  'eg ie etc vs other another such own same quite even still well way'
).split(/\s+/));

// synonym groups (raw forms; stemmed at load)
const GROUPS=[
  'eat food diet feed prey hunt graze browse forage consume meal hungry',
  'dangerous danger attack aggressive kill venom poison bite sting safe harm threat deadly',
  'big size large tall height long length heavy weight mass small tiny',
  'where live habitat range found distribution home country native area',
  'breed baby babies young mate mating egg nest calf pup chick offspring reproduce birth pregnant gestation',
  'sound call noise song voice roar sing',
  'sleep night nocturnal active day',
  'old age lifespan longevity years',
  'predator enemy hunted threatened',
  'look colour color appearance fur feather skin coat mane horn tusk',
  'social group herd flock pack solitary behaviour behavior',
  'migrate migration move',
  'extinct endangered conservation population rare status',
  'fast speed run quick swift sprint'
];
// extra inflections and near forms folded into the same groups (index-aligned with GROUPS)
const EXTRA=[
  'ate eaten eats feeding diet herbivorous carnivorous omnivorous insectivorous foraging grazing browsing',
  'venomous poisonous toxic toxicity fatal aggression aggressively killed attacks bites stings harmful',
  'weigh weighs wingspan larger largest smaller sized lengths',
  'occur occurs inhabit inhabits region regions widespread distributed resident countries',
  'clutch incubation incubate hatch hatchling juvenile juveniles breeding mated eggs nests calves pups chicks',
  'vocal vocalisation vocalization vocalisations vocalizations sounds calls',
  'nocturnal diurnal',
  'lifespans aged',
  'predation predators enemies',
  'colouration coloration plumage coloured colored',
  'groups herds flocks packs',
  'migrates migratory',
  'iucn vulnerable threatened',
  'faster fastest speeds running'
];

// intents: detected on the raw question before expansion
const INTENTS={
  age:{head:/lifespan|life ?history|longevity|life ?cycle|reproduction and lifespan/i,num:/years?|yrs|months?/},
  size:{head:/description|size|appearance|morphology|characteristics/i,num:/mm|cm|m|km|kg|g|t|tonnes?|tons?|ft|feet|in|inch(?:es)?|lbs?|pounds?|metres?|meters?|centimetres?|centimeters?|millimetres?|millimeters?|kilograms?|grams?|short tons?/},
  eat:{head:/diet|feeding|food|ecology|behaviou?r|foraging|hunting|nutrition/i},
  danger:{head:/behaviou?r|defen[cs]e|venom|toxicity|poison|interaction with humans|humans|attacks|bite|treatment/i},
  where:{head:/distribution|habitat|range/i},
  breed:{head:/reproduction|breeding|life ?cycle|life ?history|mating|nesting|courtship/i},
  sound:{head:/vocali[sz]ation|communication|call|voice|song/i},
  look:{head:/description|appearance|morphology|plumage/i},
  status:{head:/conservation|status|threats/i},
  social:{head:/social|behaviou?r/i},
  use:{head:/uses|economic|human|medicin|cultivation|food|culture/i},
  pred:{head:/predat|ecology|threats|mortality|enemies/i},
  speed:{head:/locomotion|movement|speed|flight|behaviou?r|description/i,num:/km\/h|kph|mph|m\/s|kilometres? per hour|kilometers? per hour/},
  count:{num:/./}
};

function stem(w){
  if(/^us(e|es|ed|ing)$/.test(w))return 'use';
  if(w.length<4)return w;
  if(/ies$/.test(w)&&w.length>4)return w.slice(0,-3)+'y';
  if(/(ss|us|is|ous)$/.test(w)){/* keep */}
  else if(/sses$/.test(w))w=w.slice(0,-2);
  else if(/[^s]s$/.test(w))w=w.slice(0,-1);
  if(/ing$/.test(w)&&w.length>5)w=undouble(w.slice(0,-3));
  else if(/ed$/.test(w)&&w.length>4&&!/eed$/.test(w))w=undouble(w.slice(0,-2));
  // fold a final e so live/lives/lived/living and use/used/uses meet
  if(w.length>3&&/[^e]e$/.test(w))w=w.slice(0,-1);
  return w;
}
function undouble(w){return /([bdfgmnprt])\1$/.test(w)?w.slice(0,-1):w}
const WORD=/[a-z0-9]+(?:['’][a-z]+)?/g;
function words(s){return (String(s||'').toLowerCase().match(WORD)||[]).map(w=>w.replace(/['’]s$/,'').replace(/['’]/g,''))}

const S_WHERE=stem('where'),S_LIVE=stem('live');
const GSTEMS=GROUPS.map((g,i)=>Array.from(new Set((g+' '+EXTRA[i]).split(' ').map(stem))));
const SYN=new Map();      // stem -> Set of group indexes
const SYNRAW=new Map();   // raw or stem -> stem (for fuzzy matching)
GROUPS.forEach((g,i)=>(g+' '+EXTRA[i]).split(' ').forEach(r=>{const s=stem(r);if(!SYN.has(s))SYN.set(s,new Set());SYN.get(s).add(i);SYNRAW.set(r,s);SYNRAW.set(s,s)}));

// optimal string alignment distance <= 1 (insert, delete, substitute, transpose)
function within1(a,b){
  if(a===b)return true;
  const la=a.length,lb=b.length;if(Math.abs(la-lb)>1)return false;
  let i=0;while(i<la&&i<lb&&a[i]===b[i])i++;
  if(la===lb){
    if(a.slice(i+1)===b.slice(i+1))return true;
    return a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2);
  }
  return la>lb?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
}

// sentence split with offsets (no lookbehind: Safari 16)
const ABBR=/^(?:[A-Za-z]|Dr|Mr|Mrs|St|Mt|vs|cf|ca|c|e\.g|i\.e|spp?|subsp|ssp|var|approx|est|No|Fig|incl|[A-Z]\.[A-Z])$/;
function sentences(t){
  const out=[],re=/[.!?]["”’')\]]*\s+(?=["“(]?[A-Z0-9])/g;let s=0,m;
  while((m=re.exec(t))){
    const w=(t.slice(s,m.index).match(/([^\s(]+)$/)||[])[1]||'';
    if(t[m.index]==='.'&&ABBR.test(w))continue;
    out.push([s,m.index+m[0].replace(/\s+$/,'').length]);s=m.index+m[0].length;
  }
  if(s<t.length)out.push([s,t.replace(/\s+$/,'').length]);
  return out.filter(r=>r[1]>r[0]);
}

// per-article index, cached on the sections array
const CACHE=typeof WeakMap!=='undefined'?new WeakMap():null;
function build(sections){
  if(CACHE&&CACHE.has(sections))return CACHE.get(sections);
  const paras=[],df=new Map(),vocab=new Set();let total=0;
  const stack=[];let skipLevel=0;
  for(const sec of sections){
    if(!Array.isArray(sec))continue;
    const h=String(sec[0]||''),lvl=+sec[1]||1,txt=String(sec[2]||'');
    if(skipLevel&&lvl>skipLevel)continue;
    skipLevel=0;
    if(SKIP.test(h.trim())){skipLevel=lvl;continue}
    while(stack.length&&stack[stack.length-1][1]>=lvl)stack.pop();
    stack.push([h,lvl]);
    const heads=stack.map(x=>x[0]).filter(Boolean);
    const htoks=new Set(words(heads.join(' ')).map(stem));
    let first=true;
    for(const raw of txt.split(/\n+/)){
      const p=raw.trim();if(p.length<20)continue;
      const toks=words(p).map(stem),tf=new Map();
      for(const t of toks){tf.set(t,(tf.get(t)||0)+1);vocab.add(t)}
      for(const t of tf.keys())df.set(t,(df.get(t)||0)+1);
      total+=toks.length;
      paras.push({heading:h,heads:heads.join(' / '),htoks,text:p,tf,len:toks.length,first});first=false;
    }
  }
  const idx={paras,df,vocab,avg:paras.length?total/paras.length:1,vlist:Array.from(vocab)};
  if(CACHE)CACHE.set(sections,idx);
  return idx;
}

function detect(q){
  const it=new Set();
  const age=/\bhow\s+(long|old)\b[^?]*\b(live|lives|living|life|survive|get)\b|\blife\s*span|\blifespan|\blongevity|\bhow\s+old\b|\bage\b|\blive\s+(for\s+)?(long|to)\b/.test(q);
  if(age)it.add('age');
  if(!age&&/\bhow\s+(big|large|tall|heavy|long|small|wide|high|much\s+(does|do)\s+\w+\s+weigh)\b|\bsize\b|\bweigh|\bheight\b|\blength\b|\bwingspan\b|\btall\b|\bbig\b/.test(q))it.add('size');
  if(/\bus(e|es|ed|eful|ing)\b|\bgood\s+for\b/.test(q))it.add('use');
  if(/\bhow\s+many\b|\bnumber\s+of\b|\bpopulation\b/.test(q))it.add('count');
  return it;
}

function askArticle(question,sections){
  const none=reason=>({hits:[],reason});
  const q=String(question||'').toLowerCase().replace(/\s+/g,' ').trim();
  const intents=detect(q);
  let raw=words(q).filter(w=>!STOP.has(w)&&!/^\d+$/.test(w)&&w.length>1);
  if(intents.has('age'))raw=raw.filter(w=>!/^(long|live|lives|living|life|old|get|survive)$/.test(w)).concat(['lifespan']);
  if(!raw.length&&!intents.size)return none('empty');
  if(!Array.isArray(sections)||!sections.length)return none('no-article');
  const ix=build(sections);
  if(!ix.paras.length)return none('no-article');

  // resolve what was typed: stem -> weight (exact, fuzzy or prefix forms)
  const user=new Map(),groups=new Set();let unknown=0,known=0;
  const addU=(t,w)=>{if((user.get(t)||0)<w)user.set(t,w)};
  for(const w of raw){
    let s=stem(w),ok=SYN.has(s)||ix.vocab.has(s),wt=1;
    if(!ok&&SYNRAW.has(w)){s=SYNRAW.get(w);ok=true}
    if(!ok&&w.length>=5){
      for(const k of SYNRAW.keys())if(k.length>=5&&within1(w,k)){s=SYNRAW.get(k);ok=true;wt=.9;break}
      if(!ok)for(const v of ix.vlist)if(v.length>=5&&(within1(s,v)||within1(w,v))){s=v;ok=true;wt=.9;break}
    }
    let pre=false;
    // prefix extension within the article (venom -> venomous)
    if(s.length>=5&&!SYN.has(s))for(const v of ix.vlist)if(v.length>s.length&&v.startsWith(s)){addU(v,.75*wt);pre=true}
    if(!ok&&!pre){unknown+=w.length>3?1:.5;continue}
    known++;
    // "where" only signals intent (in prose it is mostly a conjunction); "live" is weak on its own
    if(ok&&s!==S_WHERE)addU(s,s===S_LIVE?.6*wt:wt);
    if(SYN.has(s))SYN.get(s).forEach(g=>groups.add(g));
  }
  // most of what was asked is not in the article nor in any synonym group: do not guess
  if(!intents.size&&unknown>=known)return none('no-match');
  // intent -> implied groups and heading intents
  const hint=new Set(intents);
  const G2I=['eat','danger','size','where','breed','sound',null,'age','pred','look','social',null,'status','speed'];
  if(intents.has('size'))groups.add(2);
  if(intents.has('age')){groups.add(7);groups.delete(2);groups.delete(3)}
  groups.forEach(g=>{if(G2I[g])hint.add(G2I[g])});
  if(intents.has('age'))hint.delete('size');
  // each synonym group acts as one pseudo-term, so a paragraph full of loosely related words cannot pile up
  const N=ix.paras.length,k1=1.2,b=.5;
  const idfOf=d=>d?Math.log(1+(N-d+.5)/(d+.5)):0;
  const terms=new Map(user);
  const glist=[],gkey=new Map();
  groups.forEach(g=>{
    // for a lifespan question "lived to 62 years" is exactly the sentence wanted
    const all=g===7&&intents.has('age')?GSTEMS[g].concat([S_LIVE]):GSTEMS[g];
    const mem=all.filter(s=>!(intents.has('age')&&s==='long')&&ix.vocab.has(s));
    if(!mem.length)return;
    mem.forEach(s=>{if(!terms.has(s))terms.set(s,.55);if(!user.has(s))gkey.set(s,'g'+g)});
    glist.push(mem.map(m=>[m,idfOf(ix.df.get(m)||0)]));
  });
  const ulist=Array.from(user).map(([t,w])=>[t,w,idfOf(ix.df.get(t)||0)]).filter(x=>x[2]>0);
  if(!ulist.length&&!glist.length)return none('no-match');
  const numRe=[];
  hint.forEach(i=>{if(INTENTS[i]&&INTENTS[i].num&&i!=='count')numRe.push(INTENTS[i].num.source)});
  const NUM=numRe.length?new RegExp('\\d[\\d,.]*(?:\\s?[–-]\\s?\\d[\\d,.]*)?\\s?(?:'+numRe.join('|')+')\\b','g'):(intents.has('count')?/\b\d[\d,.]*\b/g:null);

  const scored=[];
  for(const p of ix.paras){
    const norm=k1*(1-b+b*p.len/ix.avg);let s=0;
    for(const [t,w,f] of ulist){const tf=p.tf.get(t);if(tf)s+=w*f*tf*(k1+1)/(tf+norm)}
    for(const mem of glist){
      let mx=0,sum=0;
      for(const [m,f] of mem){const tf=p.tf.get(m);if(!tf)continue;const v=f*tf*(k1+1)/(tf+norm);sum+=v;if(v>mx)mx=v}
      s+=.55*(mx+.35*(sum-mx));
    }
    if(s<=0)continue;
    let bonus=0;
    hint.forEach(i=>{const I=INTENTS[i];if(I&&I.head&&I.head.test(p.heads))bonus=Math.max(bonus,p.first?4.5:4)});
    for(const t of user.keys())if(p.htoks.has(t)){bonus+=1.2;break}
    if(NUM){const n=(p.text.match(NUM)||[]).length;if(n)bonus+=Math.min(2.4,.8*n)}
    // a heading or number bonus only counts when the text itself matched something real
    scored.push({p,score:s+(s>=.8?bonus:0)});
  }
  if(!scored.length)return none('no-match');
  scored.sort((x,y)=>y.score-x.score);
  const best=scored[0];
  // a stub article (one to three paragraphs) has no useful word statistics: any real match in it is the answer
  const thr=N<=3?.1:THRESHOLD;
  if(best.score<thr)return none('no-match');
  const out=[best];
  const second=scored.find(x=>x!==best&&x.score>=Math.max(thr,best.score*.55));
  if(second)out.push(second);
  return {hits:out.map(x=>hit(x,terms,gkey,NUM)),reason:'ok'};
}
const THRESHOLD=3;

const MAXLEN=420;
function hit(x,terms,gkey,NUM){
  const p=x.p,txt=p.text;let text=txt;
  if(txt.length>MAXLEN){
    const ss=sentences(txt);
    // sentence value: distinct matched terms, a synonym group counted mostly once, plus wanted numbers
    const sc=ss.map(([a,b])=>{
      const piece=txt.slice(a,b),seen=new Set(),gs=new Map();let v=0;
      for(const w of words(piece)){
        const s=stem(w);if(!terms.has(s)||seen.has(s))continue;seen.add(s);
        const k=gkey.get(s);
        if(k){const n=gs.get(k)||0;v+=terms.get(s)*(n?.3:1);gs.set(k,n+1)}else v+=terms.get(s);
      }
      if(NUM&&v>0){NUM.lastIndex=0;v+=Math.min(1,.5*(piece.match(NUM)||[]).length)}
      return v;
    });
    // keep the best (up to 3) sentences in their original order; adjacent ones stay one cut, gaps get an ellipsis
    const bias=sc.map((v,i)=>v*(1-.03*Math.min(i,10)));
    const order=ss.map((_,i)=>i).sort((i,j)=>bias[j]-bias[i]||i-j);
    const pick=[order[0]];let len=ss[order[0]][1]-ss[order[0]][0];
    for(const i of order.slice(1)){
      if(pick.length>=3||bias[i]<=0||bias[i]<.45*bias[order[0]])break;
      const l=ss[i][1]-ss[i][0];if(len+l>MAXLEN*1.6)continue;
      pick.push(i);len+=l;
    }
    pick.sort((i,j)=>i-j);
    const runs=[];
    for(const i of pick){const r=runs[runs.length-1];if(r&&r[1]===i-1)r[1]=i;else runs.push([i,i])}
    text=runs.map(r=>txt.slice(ss[r[0]][0],ss[r[1]][1])).join(' … ');
  }
  const ws=[],seen=new Set();
  for(const w of (text.toLowerCase().match(WORD)||[])){
    const base=w.replace(/['’]s$/,'').replace(/['’]/g,'');
    if(seen.has(base))continue;
    if(terms.has(stem(base))){seen.add(base);ws.push(base)}
  }
  return {heading:p.heading,text,score:Math.round(x.score*100)/100,words:ws};
}

const api={askArticle};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else{root.askArticle=askArticle;root.Ask=api}
})(typeof self!=='undefined'?self:this);
