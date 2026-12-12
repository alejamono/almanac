'use strict';
const $=s=>document.querySelector(s), view=$('#view'), statusEl=$('#status');
const GROUPS={Mammalia:'Mammals',Aves:'Birds',Reptilia:'Reptiles',Amphibia:'Frogs',Plantae:'Plants',Insecta:'Insects',Arachnida:'Spiders'};
let E=[], byId={}, model=null, caughtMap={}, tab='spot';
const cfg=()=>JSON.parse(localStorage.getItem('almanac-cfg')||'{"model":"l14","big":false}');
const setCfg=o=>localStorage.setItem('almanac-cfg',JSON.stringify({...cfg(),...o}));
const MODELS={l14:{label:'Standard (306 MB, most accurate)',size:306,D:768},b16:{label:'Light (87 MB, fallback if Standard crashes)',size:87,D:512}};
const say=m=>statusEl.textContent=m;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// ---------- storage (IndexedDB) ----------
const db=new Promise((res,rej)=>{const r=indexedDB.open('almanac',1);r.onupgradeneeded=()=>r.result.createObjectStore('caught',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const tx=async(mode,fn)=>{const d=await db;return new Promise((res,rej)=>{const t=d.transaction('caught',mode);const out=fn(t.objectStore('caught'));t.oncomplete=()=>res(out&&out.result);t.onerror=()=>rej(t.error)})};
async function loadCaught(){const all=await tx('readonly',s=>s.getAll());caughtMap={};(all||[]).forEach(c=>caughtMap[c.id]=c);$('#count').textContent=Object.keys(caughtMap).length+' of '+E.length+' caught'}
async function markCaught(id,photo){const rec={id,ts:Date.now(),photo:photo||(caughtMap[id]&&caughtMap[id].photo)||null};await tx('readwrite',s=>s.put(rec));await loadCaught()}
async function unCatch(id){await tx('readwrite',s=>s.delete(id));await loadCaught()}

// ---------- model ----------
let MAN=null;
async function manifest(){return MAN||(MAN=await (await fetch('model/manifest.json')).json())}
async function fetchModelBuf(name,onp){
  const parts=(await manifest())[name],total=parts.reduce((a,x)=>a+x.size,0),out=new Uint8Array(total);let n=0;
  for(const pt of parts){
    const r=await fetch('model/'+pt.f);if(!r.ok)throw new Error('missing '+pt.f);
    if(!r.body){const b=new Uint8Array(await r.arrayBuffer());out.set(b,n);n+=b.length;onp&&onp(n/total);continue}
    const rd=r.body.getReader();for(;;){const {done,value}=await rd.read();if(done)break;out.set(value,n);n+=value.length;onp&&onp(n/total)}
  }
  return out;
}
const f32=async u=>new Float32Array((await (await fetch(u)).arrayBuffer()));
async function loadModel(onp){
  const name=cfg().model; if(model&&model.name===name)return model;
  model=null;
  ort.env.wasm.wasmPaths=new URL('ort/',location.href).href;ort.env.wasm.numThreads=1;
  const [T,I]=await Promise.all([f32(`model/${name}_text.bin`),f32(`model/${name}_refs.bin`).catch(()=>null)]);
  const D=MODELS[name].D,N=E.length,C=new Float32Array(N*D),Tn=new Float32Array(N*D),hasI=new Uint8Array(N);
  for(let i=0;i<N;i++){let a=0,nn=0;for(let k=0;k<D;k++){const t=T[i*D+k],v=t+(I?2*I[i*D+k]:0);Tn[i*D+k]=t;C[i*D+k]=v;a+=t*t;nn+=v*v;if(I&&I[i*D+k])hasI[i]=1}
    a=Math.sqrt(a)||1;nn=Math.sqrt(nn)||1;for(let k=0;k<D;k++){Tn[i*D+k]/=a;C[i*D+k]/=nn}}
  const buf=await fetchModelBuf(name,onp);
  const sess=await ort.InferenceSession.create(buf,{executionProviders:['wasm'],graphOptimizationLevel:'basic'});
  model={name,sess,C,Tn,hasI,D};return model;
}
function crop(img,zoom,cx,cy,size){
  const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');x.imageSmoothingQuality='high';
  const s=Math.min(img.width,img.height)/zoom;
  let sx=cx*img.width-s/2,sy=cy*img.height-s/2;sx=Math.max(0,Math.min(img.width-s,sx));sy=Math.max(0,Math.min(img.height-s,sy));
  x.drawImage(img,sx,sy,s,s,0,0,size,size);return c;
}
async function classify(img,zoom,cx,cy){
  const m=await loadModel(),s=224,c=crop(img,zoom,cx,cy,s),d=c.getContext('2d').getImageData(0,0,s,s).data;
  const f=new Float32Array(3*s*s),mean=[0.48145466,0.4578275,0.40821073],std=[0.26862954,0.26130258,0.27577711];
  for(let i=0;i<s*s;i++)for(let k=0;k<3;k++)f[k*s*s+i]=(d[i*4+k]/255-mean[k])/std[k];
  const o=await m.sess.run({pixels:new ort.Tensor('float32',f,[1,3,s,s])}),e=o.emb.data,{C,Tn,hasI,D}=m,N=E.length,sc=new Float32Array(N);
  const dot=(M,i)=>{let t=0;for(let k=0;k<D;k++)t+=e[k]*M[i*D+k];return t};
  let best=0;for(let i=0;i<N;i++){sc[i]=dot(Tn,i);if(sc[i]>sc[best])best=i}
  // Reference photos exist for mammals only, so use them only to re-rank among mammals when the text match says "mammal".
  if(E[best].g==='Mammalia'&&hasI[best]){for(let i=0;i<N;i++)sc[i]=(E[i].g==='Mammalia'&&hasI[i])?dot(C,i):-9}
  const idx=[...sc.keys()].sort((a,b)=>sc[b]-sc[a]).slice(0,5),mx=sc[idx[0]];
  let z=0;for(let i=0;i<N;i++)if(sc[i]>-5)z+=Math.exp((sc[i]-mx)*100);
  return idx.map(i=>({i,p:Math.exp((sc[i]-mx)*100)/z}));
}

// ---------- ui ----------
const TYPES={Mammalia:['Mammal','#a35d36'],Aves:['Bird','#4a6f8a'],Reptilia:['Reptile','#6b7a2f'],Amphibia:['Frog','#00876d'],Plantae:['Plant','#2f5d3a'],Insecta:['Insect','#b8860b'],Arachnida:['Spider','#814f7f']};
const HABS=[['Savanna',/savann?ah?/i],['Desert',/desert|\barid\b|\bdunes?\b/i],['Woodland',/woodland|forest|bushveld|mopane/i],['Grassland',/grassland|plains?\b/i],['Wetland',/wetland|river|swamp|lake|floodplain|delta|marsh|pans?\b/i],['Rocky ground',/rock(y|s)|mountain|cliff|kopje|escarpment/i],['Scrub',/scrub|shrub|thicket/i],['Coast',/\bcoastal\b|beach|ocean|\bsea\b/i]];
const num=e=>'No. '+String(E.indexOf(e)+1).padStart(4,'0');
const tag=e=>{const t=TYPES[e.g]||[e.g,'#555'];return `<span class="tag" style="background:${t[1]}">${t[0]}</span>`};
const habitat=e=>{const txt=[e.sum||'',...(e.facts||[])].join(' ');const chips=HABS.filter(h=>h[1].test(txt)).slice(0,4).map(h=>h[0]);
  const sent=[...(e.facts||[])].join(' ').split(/(?<=\.)\s+/).find(s=>/habitat|inhabit|\bfound in|\boccurs|\blives\b|\bnative to|savann|desert|woodland|wetland|grassland|rocky/i.test(s))||'';
  return {chips,sent}};
const busy=on=>document.body.classList.toggle('busy',!!on);
const thumb=e=>e.t?`<img loading="lazy" src="data/thumbs/${e.i}.jpg" alt="">`:`<div class="ph"></div>`;
function row(e,extra){const c=caughtMap[e.i]?' <span class="ck">✓ caught</span>':'';return `<div class="row" data-open="${e.i}">${thumb(e)}<div class="t"><div class="num">${num(e)}</div><div class="n">${esc(e.c)}${c}</div><div class="s">${esc(e.s)}</div><div style="margin-top:6px">${tag(e)}</div></div>${extra||''}</div>`}
function bindOpen(root){root.querySelectorAll('[data-open]').forEach(el=>el.onclick=()=>openEntry(+el.dataset.open,el._photo))}
function openEntry(id,photo){
  const e=byId[id],c=caughtMap[id],big=cfg().big,h=habitat(e);
  const facts=(e.facts||[]).map(f=>`<li>${esc(f)}</li>`).join('');
  view.innerHTML=`<div class="entry ${big?'bigtxt':''}"><button class="alt back" id="back">← Back</button>
  <div class="dexno">${num(e)}</div><h1>${esc(e.c)}</h1><div class="sci">${esc(e.s)}</div><div>${tag(e)}</div>
  <div class="cols ${e.t?'has':''}" style="margin-top:16px">
   ${e.t?`<div class="frame"><img class="hero" src="data/thumbs/${e.i}.jpg" alt=""></div>`:''}
   <div>
    <button class="big ${c?'ok':''}" id="catch" style="margin-top:0">${c?'✓ Caught — tap to undo':'Mark as caught'}</button>
    <div class="hab"><b>Habitat</b>${h.chips.map(x=>`<span class="chip">${x}</span>`).join('')}${h.sent?`<div>${esc(h.sent)}</div>`:(h.chips.length?'':'<div class="hint">Not recorded yet — ask your guide.</div>')}</div>
    <p class="sum">${esc(e.sum||'No entry written yet for this one.')}</p>
   </div></div>
  ${facts?`<h2>Field notes</h2><ul>${facts}</ul>`:''}
  <p class="hint">Source: Wikipedia${e.src?' — '+esc(e.src):''}. Check anything surprising with your guide before reading it out.</p>
  <button class="alt" id="bigtxt">${big?'Normal text':'Bigger text for filming'}</button></div>`;
  $('#back').onclick=()=>show(tab);
  $('#catch').onclick=async()=>{if(caughtMap[id])await unCatch(id);else await markCaught(id,photo);openEntry(id,photo)};
  $('#bigtxt').onclick=()=>{setCfg({big:!big});openEntry(id,photo)};
  view.scrollTo(0,0);
}
function show(t){
  tab=t;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));
  ({spot:viewSpot,search:viewSearch,caught:viewCaught,setup:viewSetup})[t]();view.scrollTo(0,0);
}
let cur=null;
function viewSpot(){
  view.innerHTML=`<label class="big">📷 &nbsp;Spot something<input id="file" type="file" accept="image/*" hidden></label>
  <div id="work">${cur?'':`<div class="empty"><img src="brand/reishi.png" alt=""><p>Slow down. Look closely.<br>The bush will tell you who’s there.</p></div>`}</div>
  <p class="hint">Take a photo, or choose one AirDropped from the iPhone or the big camera. For a distant animal, zoom in and tap on it before identifying.</p>`;
  $('#file').onchange=async ev=>{const f=ev.target.files[0];if(!f)return;const url=URL.createObjectURL(f),img=new Image();img.src=url;await img.decode();cur={img,zoom:1,cx:.5,cy:.5};drawPrev()};
  if(cur)drawPrev();
}
function drawPrev(){
  const w=$('#work');w.innerHTML=`<div class="prev"><canvas id="cv"></canvas></div>
  <input id="zoom" type="range" min="1" max="6" step="0.1" value="${cur.zoom}" style="width:100%">
  <button class="big" id="go">Identify</button><div id="res"></div>`;
  const cv=$('#cv'),paint=()=>{cv.width=cv.height=640;const x=cv.getContext('2d');x.drawImage(crop(cur.img,cur.zoom,cur.cx,cur.cy,640),0,0)};paint();
  $('#zoom').oninput=ev=>{cur.zoom=+ev.target.value;paint()};
  const pick=ev=>{const r=cv.getBoundingClientRect(),t=ev.touches?ev.touches[0]:ev,s=Math.min(cur.img.width,cur.img.height)/cur.zoom;
    const px=(t.clientX-r.left)/r.width,py=(t.clientY-r.top)/r.height;
    const sx=Math.max(0,Math.min(cur.img.width-s,cur.cx*cur.img.width-s/2)),sy=Math.max(0,Math.min(cur.img.height-s,cur.cy*cur.img.height-s/2));
    cur.cx=(sx+px*s)/cur.img.width;cur.cy=(sy+py*s)/cur.img.height;paint()};
  cv.onclick=pick;
  $('#go').onclick=async()=>{
    const res=$('#res');res.innerHTML='<div class="bar"><i id="pb"></i></div><div class="hint" id="pt">Waking the lens…</div>';busy(1);
    try{
      await loadModel(p=>{$('#pb').style.width=Math.round(p*100)+'%';$('#pt').textContent='Waking the lens… '+Math.round(p*100)+'%'});
      const t0=performance.now(),top=await classify(cur.img,cur.zoom,cur.cx,cur.cy);
      const small=crop(cur.img,cur.zoom,cur.cx,cur.cy,320).toDataURL('image/jpeg',.7);
      res.innerHTML=`<h2>Top guesses <span class="hint">(${Math.round(performance.now()-t0)} ms) — tap the right one</span></h2>`+top.map(g=>row(byId[E[g.i].i],`<div class="p">${Math.round(g.p*100)}%</div>`)).join('');
      res.querySelectorAll('[data-open]').forEach(el=>el._photo=small);bindOpen(res);
    }catch(err){res.innerHTML=`<p style="color:#a8321f">Could not run the model: ${esc(err.message||err)}</p><p class="hint">Try Pack → Light model. Find-by-name always works.</p>`}
    busy(0);
  };
}
function viewSearch(){
  view.innerHTML=`<input type="search" id="q" placeholder="Find by name — kudu, pangolin, baobab" autocomplete="off">
  <div style="margin:14px 0 4px" id="chips"></div><div id="list"></div>`;
  let grp='';const chips=$('#chips');
  chips.innerHTML=`<span class="pill on" data-g="">All</span>`+Object.entries(GROUPS).map(([k,v])=>`<span class="pill" data-g="${k}">${v}</span>`).join('');
  const run=()=>{const q=$('#q').value.trim().toLowerCase();let r=E.filter(e=>(!grp||e.g===grp)&&(!q||e.c.toLowerCase().includes(q)||e.s.toLowerCase().includes(q)));
    if(q)r.sort((a,b)=>(b.c.toLowerCase().startsWith(q)-a.c.toLowerCase().startsWith(q))||0);
    $('#list').innerHTML=r.slice(0,60).map(e=>row(e)).join('')+(r.length>60?`<p class="hint">${r.length-60} more — keep typing</p>`:'');bindOpen($('#list'))};
  $('#q').oninput=run;chips.onclick=ev=>{if(ev.target.dataset.g===undefined)return;grp=ev.target.dataset.g;chips.querySelectorAll('.pill').forEach(p=>p.classList.toggle('on',p===ev.target));run()};run();
}
function viewCaught(){
  const ids=Object.keys(caughtMap).sort((a,b)=>caughtMap[b].ts-caughtMap[a].ts);
  const per=Object.entries(GROUPS).map(([k,v])=>{const n=ids.filter(i=>byId[i].g===k).length;return `<span class="pill">${v} ${n}/${E.filter(e=>e.g===k).length}</span>`}).join('');
  view.innerHTML=`<h2>${ids.length} of ${E.length} caught</h2><div class="meter"><i style="width:${Math.max(ids.length?1:0,100*ids.length/E.length)}%"></i></div>${per}<div class="grid" id="g" style="margin-top:12px"></div>
  <p><button class="alt" id="exp">Copy list</button></p>`;
  $('#g').innerHTML=ids.map(i=>{const c=caughtMap[i],e=byId[i];return `<div class="c" data-open="${i}">${c.photo?`<img src="${c.photo}">`:e.t?`<img src="data/thumbs/${i}.jpg">`:''}<div><small>${num(e).toUpperCase()}</small>${esc(e.c)}</div></div>`}).join('')||`<div class="empty" style="grid-column:1/-1"><img src="brand/royal-sun.png" alt=""><p>Nothing caught yet.<br>Your first sighting goes here.</p></div>`;bindOpen($('#g'));
  $('#exp').onclick=()=>{const t=ids.map(i=>byId[i].c+' ('+byId[i].s+') '+new Date(caughtMap[i].ts).toLocaleString()).join('\n');navigator.clipboard&&navigator.clipboard.writeText(t);say('copied')};
}
function viewSetup(){
  const c=cfg();
  view.innerHTML=`<h2>Pack for the bush</h2>
  <p class="hint">Do this once on wifi, then test in aeroplane mode before you leave.</p>
  <p><b>Lens model</b></p>${Object.entries(MODELS).map(([k,v])=>`<div class="row" data-m="${k}"><div class="t"><div class="n">${c.model===k?'● ':'○ '}${v.label}</div></div></div>`).join('')}
  <button class="big" id="dl">Download everything for offline</button><div class="bar"><i id="dlb"></i></div><div class="hint" id="dlt"></div>
  <p><button class="alt" id="chk">Check offline readiness</button> <button class="alt" id="tst">Test the model on this device</button></p><pre id="rep" class="hint"></pre>`;
  view.querySelectorAll('[data-m]').forEach(el=>el.onclick=()=>{setCfg({model:el.dataset.m});model=null;viewSetup()});
  $('#dl').onclick=downloadAll;$('#chk').onclick=checkReady;
  $('#tst').onclick=async()=>{const r=$('#rep');r.textContent='Loading model…';busy(1);try{const t0=performance.now();model=null;await loadModel(p=>r.textContent='Loading model… '+Math.round(p*100)+'%');const t1=performance.now();
    const c=document.createElement('canvas');c.width=c.height=224;const x=c.getContext('2d');x.fillStyle='#888';x.fillRect(0,0,224,224);const im=new Image();im.src=c.toDataURL();await im.decode();
    await classify(im,1,.5,.5);const t2=performance.now();await classify(im,1,.5,.5);const t3=performance.now();
    r.textContent=`OK. Model ${cfg().model} loaded in ${Math.round(t1-t0)} ms. First photo ${Math.round(t2-t1)} ms, next ${Math.round(t3-t2)} ms. Online: ${navigator.onLine}`}catch(err){r.textContent='FAILED: '+(err.message||err)}busy(0)};
}
const FILES=()=>{const m=cfg().model;return ['./','index.html','style.css','app.js','manifest.webmanifest','icon-180.png','icon-512.png','fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/reishi.png','brand/royal-sun.png','ort/ort.wasm.min.js','ort/ort-wasm-simd-threaded.wasm','ort/ort-wasm-simd-threaded.mjs','data/entries.json','model/manifest.json',`model/${m}_text.bin`,`model/${m}_refs.bin`,...E.filter(e=>e.t).map(e=>`data/thumbs/${e.i}.jpg`),...(MAN?MAN[m].map(x=>'model/'+x.f):[])]};
async function downloadAll(){
  await manifest();busy(1);
  const cache=await caches.open('almanac-v1'),fs=FILES();let n=0;
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();
  for(const f of fs){ if(!(await cache.match(f))){const r=await fetch(f);if(!r.ok)throw new Error(f);await cache.put(f,r)} n++;$('#dlb').style.width=Math.round(100*n/fs.length)+'%';$('#dlt').textContent=`${n}/${fs.length} files`}
  $('#dlt').textContent='Done. Everything is saved on this device.';busy(0);checkReady();
}
async function checkReady(){
  await manifest();
  const cache=await caches.open('almanac-v1'),fs=FILES(),miss=[];for(const f of fs)if(!(await cache.match(f)))miss.push(f);
  const est=navigator.storage&&navigator.storage.estimate?await navigator.storage.estimate():{};
  const pers=navigator.storage&&navigator.storage.persisted?await navigator.storage.persisted():'unknown';
  $('#rep').textContent=(miss.length?`MISSING ${miss.length} files, e.g. ${miss.slice(0,3).join(', ')}`:'All files saved for offline.')+`\nStorage used ${Math.round((est.usage||0)/1e6)} MB of ${Math.round((est.quota||0)/1e6)} MB. Persistent: ${pers}. Online now: ${navigator.onLine}`;
}

// ---------- boot ----------
(async()=>{
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.dataset.tab));
  try{E=await (await fetch('data/entries.json')).json();E.forEach(e=>byId[e.i]=e);await loadCaught();say(navigator.onLine?'online':'offline');show('spot')}
  catch(err){say('error');view.textContent='Could not load data: '+err}
  addEventListener('online',()=>say('online'));addEventListener('offline',()=>say('offline'));
})();
