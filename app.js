'use strict';
const $=s=>document.querySelector(s), view=$('#view'), statusEl=$('#status');
const GROUPS={Mammalia:'Mammals',Aves:'Birds',Reptilia:'Reptiles',Amphibia:'Frogs',Plantae:'Plants',Insecta:'Insects',Arachnida:'Spiders'};
let E=[], byId={}, DX={}, model=null, caughtMap={}, tab='spot';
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

// ---------- ui (field journal) ----------
const TYPES={Mammalia:['Mammal','#a35d36'],Aves:['Bird','#3f6a88'],Reptilia:['Reptile','#66752a'],Amphibia:['Frog','#00876d'],Plantae:['Plant','#2f5d3a'],Insecta:['Insect','#a0760a'],Arachnida:['Spider','#814f7f']};
const CAM='<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.6"/></svg>';
const dx=e=>DX[e.i]||{};
const num=e=>'No. '+String(dx(e).n||E.indexOf(e)+1).padStart(4,'0');
const tag=e=>{const t=TYPES[e.g]||[e.g,'#555'];return '<span class="tag" style="background:'+t[1]+'">'+t[0]+'</span>'};
const sing=k=>k.replace(/([a-rt-z])s$/,'$1');
const fmtDate=ts=>new Date(ts).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const fmtTime=ts=>new Date(ts).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
const busy=on=>document.body.classList.toggle('busy',!!on);
const thumb=e=>e.t?'<img loading="lazy" src="data/thumbs/'+e.i+'.jpg" alt="">':'<div class="ph"></div>';
function row(e,extra){const c=caughtMap[e.i]?' <span class="ck">✓ caught</span>':'',k=dx(e).kind;return '<div class="row" data-open="'+e.i+'">'+thumb(e)+'<div class="t"><div class="num">'+num(e).toUpperCase()+'</div><div class="n">'+esc(e.c)+c+'</div><div class="s">'+esc(e.s)+'</div><div style="margin-top:5px">'+tag(e)+(k?'<span class="hint">'+esc(sing(k))+'</span>':'')+'</div></div>'+(extra||'')+'</div>'}
function bindOpen(root){root.querySelectorAll('[data-open]').forEach(el=>el.onclick=()=>openEntry(+el.dataset.open,el._photo))}
const spread=(l,r,cls)=>{view.className='spread '+(cls||'');view.innerHTML='<section class="page l">'+l+'</section><section class="page r">'+r+'</section>'};
const HIGH=/Vulnerable|Endangered|Critically|Extinct/;
function openEntry(id,photo){
  const e=byId[id],d=dx(e),c=caughtMap[id],big=cfg().big;
  const img=(c&&c.photo)||photo||(e.t?'data/thumbs/'+e.i+'.jpg':'');
  const kind=d.kind?sing(d.kind):'';
  const stamp=c?'<div class="stamp">CAUGHT<small>'+fmtDate(c.ts).toUpperCase()+'</small></div>':'';
  const plate=img?'<figure class="plate tape"><img src="'+img+'" alt="">'+stamp+'<figcaption>'+esc(e.c)+((c&&c.photo)?' — your sighting':'')+'</figcaption></figure>'
    :'<figure class="plate tape empty"><div class="noplate">No specimen plate yet.<br>Catch one and your photo goes here.</div>'+stamp+'</figure>';
  const rows=[];
  if(d.size)rows.push(['Size',esc(d.size)]);
  if(d.wt)rows.push(['Weight',esc(d.wt)]);
  if(d.hab&&d.hab.length)rows.push(['Habitat',d.hab.map(h=>'<span class="chip">'+h+'</span>').join('')]);
  if(d.diet||d.dietTxt)rows.push(['Diet',(d.diet?'<span class="chip diet">'+esc(d.diet)+'</span>':'')+(d.dietTxt?'<small>'+esc(d.dietTxt)+'</small>':'')]);
  if(d.status)rows.push(['Status','<span class="chip st '+(HIGH.test(d.status)?'hi':'')+'">'+esc(d.status)+'</span><small>IUCN</small>']);
  if(d.range)rows.push(['Range',esc(d.range)]);
  if(c)rows.push(['Caught',fmtDate(c.ts)+', '+fmtTime(c.ts)]);
  const notes=(d.notes||[]).map(f=>'<li>'+esc(f)+'</li>').join('');
  const left='<button class="alt back" id="back">← Back</button><div class="dexno">'+num(e).toUpperCase()+'</div><h1>'+esc(e.c)+'</h1><div class="sci">'+esc(e.s)+'</div>'+
    (kind||d.fam?'<div class="cat">'+(kind?'The <b>'+esc(kind)+'</b> '+(TYPES[e.g]||[''])[0].toLowerCase():'')+(d.fam?(kind?' · ':'')+'family '+esc(d.fam):'')+'</div>':'')+
    '<div class="badges">'+tag(e)+(d.status?'<span class="chip st '+(HIGH.test(d.status)?'hi':'')+'">'+esc(d.status)+'</span>':'')+'</div>'+plate;
  const right='<h3>Field data</h3>'+(rows.length?'<dl class="stats">'+rows.map(r=>'<dt>'+r[0]+'</dt><dd>'+r[1]+'</dd>').join('')+'</dl>':'<p class="hint">No measurements written down for this one yet. Ask your guide.</p>')+
    '<div class="flav">'+esc(d.flav||e.sum||'No entry written yet for this one.')+'</div>'+
    (notes?'<h3>Field notes</h3><ul class="notes">'+notes+'</ul>':'')+
    '<button class="big '+(c?'ok':'')+'" id="catch">'+(c?'✓ Caught '+fmtDate(c.ts)+' — tap to undo':'Mark as caught')+'</button>'+
    '<p class="hint">Source: Wikipedia'+(e.src?' — '+esc(e.src):'')+'. Check anything surprising with your guide before reading it out.</p>'+
    '<button class="alt" id="bigtxt">'+(big?'Normal text':'Bigger text for filming')+'</button>';
  spread(left,right,'entry '+(big?'bigtxt':''));
  $('#back').onclick=()=>show(tab);
  $('#catch').onclick=async()=>{if(caughtMap[id])await unCatch(id);else await markCaught(id,photo);openEntry(id,photo)};
  $('#bigtxt').onclick=()=>{setCfg({big:!big});openEntry(id,photo)};
}
function show(t){
  tab=t;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));
  ({spot:viewSpot,search:viewSearch,caught:viewCaught,setup:viewSetup})[t]();
}
let cur=null;
function viewSpot(){
  const l='<div class="dexno">FIELD JOURNAL · SPOT</div><h1>Spot</h1><p class="lede">Identify animals and plants from a photo.</p>'+
   '<div id="work"></div><p class="hint">Take a photo, or choose one AirDropped from the iPhone or the big camera. For a distant animal, zoom in and tap on it before identifying.</p>';
  const r='<h3>Top guesses</h3><div id="res"><div class="empty"><img class="sketch" src="brand/reishi.png" alt=""><p>Slow down. Look closely.<br>The bush will tell you who’s there.</p></div></div>';
  spread(l,r);
  if(cur)drawPrev();else{$('#work').innerHTML='<label class="cam">'+CAM+'Spot something<input id="file" type="file" accept="image/*" hidden></label>';bindFile()}
}
function bindFile(){$('#file').onchange=async ev=>{const f=ev.target.files[0];if(!f)return;const url=URL.createObjectURL(f),img=new Image();img.src=url;await img.decode();cur={img,zoom:1,cx:.5,cy:.5};drawPrev()}}
function drawPrev(){
  const w=$('#work');w.innerHTML='<div class="prev tape"><canvas id="cv"></canvas></div><input id="zoom" type="range" min="1" max="6" step="0.1" value="'+cur.zoom+'">'+
   '<div style="display:flex;gap:10px;align-items:center;margin-top:12px"><button class="big" id="go" style="margin:0;flex:1">Identify</button><label class="cam small">'+CAM+'New photo<input id="file" type="file" accept="image/*" hidden></label></div>';
  bindFile();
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
      res.innerHTML='<p class="hint">Tap the right one ('+Math.round(performance.now()-t0)+' ms)</p>'+top.map(g=>row(byId[E[g.i].i],'<div class="p">'+Math.round(g.p*100)+'%</div>')).join('');
      res.querySelectorAll('[data-open]').forEach(el=>el._photo=small);bindOpen(res);
    }catch(err){res.innerHTML='<p style="color:#a8321f">Could not run the model: '+esc(err.message||err)+'</p><p class="hint">Try Pack → Light model. Find-by-name always works.</p>'}
    busy(0);
  };
}
function viewSearch(){
  spread('<div class="dexno">FIELD JOURNAL · FIND</div><h1>Find</h1><p class="lede">Look anything up by name, common or Latin.</p><input type="search" id="q" placeholder="kudu, pangolin, baobab…" autocomplete="off"><div style="margin:18px 0 4px" id="chips"></div><p class="hint" id="cnt"></p>',
   '<h3>Index</h3><div id="list"></div>');
  let grp='';const chips=$('#chips');
  chips.innerHTML='<span class="pill on" data-g="">All</span>'+Object.entries(GROUPS).map(([k,v])=>'<span class="pill" data-g="'+k+'">'+v+'</span>').join('');
  const run=()=>{const q=$('#q').value.trim().toLowerCase();let r=E.filter(e=>(!grp||e.g===grp)&&(!q||e.c.toLowerCase().includes(q)||e.s.toLowerCase().includes(q)));
    if(q)r.sort((a,b)=>(b.c.toLowerCase().startsWith(q)-a.c.toLowerCase().startsWith(q))||0);
    $('#cnt').textContent=r.length+' of '+E.length+' species';
    $('#list').innerHTML=r.slice(0,60).map(e=>row(e)).join('')+(r.length>60?'<p class="hint">'+(r.length-60)+' more — keep typing</p>':'');bindOpen($('#list'))};
  $('#q').oninput=run;chips.onclick=ev=>{if(ev.target.dataset.g===undefined)return;grp=ev.target.dataset.g;chips.querySelectorAll('.pill').forEach(p=>p.classList.toggle('on',p===ev.target));run()};run();
}
function viewCaught(){
  const ids=Object.keys(caughtMap).sort((a,b)=>caughtMap[b].ts-caughtMap[a].ts);
  const per=Object.entries(GROUPS).map(([k,v])=>{const n=ids.filter(i=>byId[i].g===k).length;return '<span class="pill">'+v+' '+n+'/'+E.filter(e=>e.g===k).length+'</span>'}).join('');
  spread('<div class="dexno">FIELD JOURNAL · CAUGHT</div><h1>'+ids.length+' <span style="font-weight:300;font-style:italic">of</span> '+E.length+'</h1><p class="lede">species caught on this trip.</p><div class="meter"><i style="width:'+Math.max(ids.length?1:0,100*ids.length/E.length)+'%"></i></div>'+per+
   '<p style="margin-top:14px"><button class="alt" id="exp">Copy list</button></p>'+(ids.length?'':'<img class="sketch" src="brand/royal-sun.png" alt="">'),
   '<h3>Specimens</h3><div class="grid" id="g"></div>');
  $('#g').innerHTML=ids.map(i=>{const c=caughtMap[i],e=byId[i];return '<div class="c" data-open="'+i+'">'+(c.photo?'<img src="'+c.photo+'">':e.t?'<img src="data/thumbs/'+i+'.jpg">':'')+'<div><small>'+num(e).toUpperCase()+' · '+fmtDate(c.ts).toUpperCase()+'</small>'+esc(e.c)+'</div></div>'}).join('')||'<div class="empty" style="grid-column:1/-1"><p>Nothing caught yet.<br>Your first sighting goes here.</p></div>';bindOpen($('#g'));
  $('#exp').onclick=()=>{const t=ids.map(i=>byId[i].c+' ('+byId[i].s+') '+new Date(caughtMap[i].ts).toLocaleString()).join('\n');navigator.clipboard&&navigator.clipboard.writeText(t);say('copied')};
}
function viewSetup(){
  const c=cfg();
  spread('<div class="dexno">FIELD JOURNAL · PACK</div><h1>Pack for the bush</h1><p class="lede">Do this once on wifi, then test in aeroplane mode before you leave.</p>'+
   '<h3>Lens model</h3>'+Object.entries(MODELS).map(([k,v])=>'<div class="opt '+(c.model===k?'on':'')+'" data-m="'+k+'"><i></i>'+v.label+'</div>').join('')+
   '<button class="big" id="dl">Download everything for offline</button><div class="bar"><i id="dlb"></i></div><div class="hint" id="dlt"></div>',
   '<h3>Checks</h3><p><button class="alt" id="chk">Check offline readiness</button> <button class="alt" id="tst">Test the model on this device</button></p><pre id="rep"></pre>'+
   '<h3>Before you go</h3><ol class="steps"><li>Download everything above on wifi.</li><li>Check offline readiness says all files saved.</li><li>Test the model, then switch on aeroplane mode and spot something.</li></ol>');
  view.querySelectorAll('[data-m]').forEach(el=>el.onclick=()=>{setCfg({model:el.dataset.m});model=null;viewSetup()});
  $('#dl').onclick=downloadAll;$('#chk').onclick=checkReady;
  $('#tst').onclick=async()=>{const r=$('#rep');r.textContent='Loading model…';busy(1);try{const t0=performance.now();model=null;await loadModel(p=>r.textContent='Loading model… '+Math.round(p*100)+'%');const t1=performance.now();
    const c=document.createElement('canvas');c.width=c.height=224;const x=c.getContext('2d');x.fillStyle='#888';x.fillRect(0,0,224,224);const im=new Image();im.src=c.toDataURL();await im.decode();
    await classify(im,1,.5,.5);const t2=performance.now();await classify(im,1,.5,.5);const t3=performance.now();
    r.textContent='OK. Model '+cfg().model+' loaded in '+Math.round(t1-t0)+' ms. First photo '+Math.round(t2-t1)+' ms, next '+Math.round(t3-t2)+' ms. Online: '+navigator.onLine}catch(err){r.textContent='FAILED: '+(err.message||err)}busy(0)};
}
const FILES=()=>{const m=cfg().model;return ['./','index.html','style.css','app.js','manifest.webmanifest','icon-180.png','icon-512.png','fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/reishi.png','brand/royal-sun.png','ort/ort.wasm.min.js','ort/ort-wasm-simd-threaded.wasm','ort/ort-wasm-simd-threaded.mjs','data/entries.json','data/dex.json','brand/Ankhway_02_black.svg','model/manifest.json',`model/${m}_text.bin`,`model/${m}_refs.bin`,...E.filter(e=>e.t).map(e=>`data/thumbs/${e.i}.jpg`),...(MAN?MAN[m].map(x=>'model/'+x.f):[])]};
async function downloadAll(){
  await manifest();busy(1);
  const cache=await caches.open('almanac-v1'),fs=FILES();let n=0;
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();
  for(const f of fs){ if(!(await caches.match(f))){const r=await fetch(f);if(!r.ok)throw new Error(f);await cache.put(f,r)} n++;$('#dlb').style.width=Math.round(100*n/fs.length)+'%';$('#dlt').textContent=`${n}/${fs.length} files`}
  $('#dlt').textContent='Done. Everything is saved on this device.';busy(0);checkReady();
}
async function checkReady(){
  await manifest();
  const fs=FILES(),miss=[];for(const f of fs)if(!(await caches.match(f)))miss.push(f);
  const est=navigator.storage&&navigator.storage.estimate?await navigator.storage.estimate():{};
  const pers=navigator.storage&&navigator.storage.persisted?await navigator.storage.persisted():'unknown';
  $('#rep').textContent=(miss.length?`MISSING ${miss.length} files, e.g. ${miss.slice(0,3).join(', ')}`:'All files saved for offline.')+`\nStorage used ${Math.round((est.usage||0)/1e6)} MB of ${Math.round((est.quota||0)/1e6)} MB. Persistent: ${pers}. Online now: ${navigator.onLine}`;
}

// ---------- boot ----------
(async()=>{
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.dataset.tab));
  try{const [a,b]=await Promise.all([fetch('data/entries.json').then(r=>r.json()),fetch('data/dex.json').then(r=>r.json()).catch(()=>({}))]);E=a;DX=b;E.forEach(e=>byId[e.i]=e);await loadCaught();say(navigator.onLine?'online':'offline');show('spot')}
  catch(err){say('error');view.textContent='Could not load data: '+err}
  addEventListener('online',()=>say('online'));addEventListener('offline',()=>say('offline'));
})();
