'use strict';
const $=s=>document.querySelector(s), view=$('#view'), statusEl=$('#status');
let E=[], byId={}, DX={}, HK={}, model=null, modelP=null, caughtMap={}, tab='spot';
const cfg=()=>JSON.parse(localStorage.getItem('almanac-cfg')||'{"model":"l14"}');
const setCfg=o=>localStorage.setItem('almanac-cfg',JSON.stringify({...cfg(),...o}));
const MODELS={l14:{label:'Standard (306 MB, most accurate)',size:306,D:768},b16:{label:'Light (87 MB, fallback if Standard crashes)',size:87,D:512}};
const say=m=>statusEl.textContent=m;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// ---------- storage (IndexedDB) ----------
const db=new Promise((res,rej)=>{const r=indexedDB.open('almanac',1);r.onupgradeneeded=()=>r.result.createObjectStore('caught',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const tx=async(mode,fn)=>{const d=await db;return new Promise((res,rej)=>{const t=d.transaction('caught',mode);const out=fn(t.objectStore('caught'));t.oncomplete=()=>res(out&&out.result);t.onerror=()=>rej(t.error)})};
async function loadCaught(){const all=await tx('readonly',s=>s.getAll());caughtMap={};(all||[]).forEach(c=>caughtMap[c.id]=c);$('#count').textContent=Object.keys(caughtMap).length+' caught'}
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
// One shared load: started at boot so the first Spot is fast, kept in memory after that.
function loadModel(onp){
  const name=cfg().model;
  if(modelP&&modelP.name===name)return modelP;
  model=null;
  const p=(async()=>{
    ort.env.wasm.wasmPaths=new URL('ort/',location.href).href;ort.env.wasm.numThreads=1;
    const [T,I]=await Promise.all([f32(`model/${name}_text.bin`),f32(`model/${name}_refs.bin`).catch(()=>null)]);
    const D=MODELS[name].D,N=E.length,C=new Float32Array(N*D),Tn=new Float32Array(N*D),hasI=new Uint8Array(N);
    for(let i=0;i<N;i++){let a=0,nn=0;for(let k=0;k<D;k++){const t=T[i*D+k],v=t+(I?2*I[i*D+k]:0);Tn[i*D+k]=t;C[i*D+k]=v;a+=t*t;nn+=v*v;if(I&&I[i*D+k])hasI[i]=1}
      a=Math.sqrt(a)||1;nn=Math.sqrt(nn)||1;for(let k=0;k<D;k++){Tn[i*D+k]/=a;C[i*D+k]/=nn}}
    const buf=await fetchModelBuf(name,onp);
    const sess=await ort.InferenceSession.create(buf,{executionProviders:['wasm'],graphOptimizationLevel:'basic'});
    const m={name,sess,C,Tn,hasI,D};if(modelP===p)model=m;return m;
  })();
  p.name=name;modelP=p;p.catch(()=>{if(modelP===p)modelP=null});
  return p;
}
function warm(){say('waking lens…');return loadModel().then(()=>say('lens ready'),()=>say('no lens'))}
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

// ---------- ui (field journal, v4 filming build) ----------
const TYPES={Mammalia:['Mammal','#a35d36'],Aves:['Bird','#3f6a88'],Reptilia:['Reptile','#66752a'],Amphibia:['Frog','#00876d'],Plantae:['Plant','#2f5d3a'],Insecta:['Insect','#a0760a'],Arachnida:['Spider','#814f7f']};
const CAM='<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.6"/></svg>';
const CONF=0.6; // top guess at or above this share of the score goes straight to the reveal
const dx=e=>DX[e.i]||{};
const num=e=>'No. '+String(dx(e).n||E.indexOf(e)+1).padStart(4,'0');
const tag=e=>{const t=TYPES[e.g]||[e.g,'#555'];return '<span class="tag" style="background:'+t[1]+'">'+esc(t[0])+'</span>'};
const fmtDate=ts=>new Date(ts).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const busy=on=>document.body.classList.toggle('busy',!!on);
const thumbSrc=e=>e.t?'data/thumbs/'+e.i+'.jpg':'';
const thumb=e=>e.t?'<img loading="lazy" src="'+thumbSrc(e)+'" alt="">':'<div class="ph"></div>';
const hookFor=e=>{if(e.i in HK)return HK[e.i];try{return Hook.pick(e,dx(e))}catch(_){return ''}}; // hooks.json first, same rules in the app when it is missing
const HIGH=/Vulnerable|Endangered|Critically|Extinct/;
let cur=null, seq=0, back=null;
const spread=(l,r,cls,rid)=>{view.className='spread '+(cls||'');view.innerHTML=r==null?'<section class="page"'+(rid?' id="'+rid+'"':'')+'>'+l+'</section>':'<section class="page l">'+l+'</section><section class="page r"'+(rid?' id="'+rid+'"':'')+'>'+r+'</section>'};
const navOn=()=>document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));
function row(e){const c=caughtMap[e.i]?' <span class="ck">✓ caught</span>':'';return '<div class="row" data-open="'+e.i+'">'+thumb(e)+'<div class="t"><div class="n">'+esc(e.c)+c+'</div><div class="s">'+esc(e.s)+'</div></div>'+tag(e)+'</div>'}
function bindOpen(root){root.querySelectorAll('[data-open]').forEach(el=>el.onclick=()=>{back=null;openEntry(+el.dataset.open)})}
const stampHTML=(c,slam)=>'<div class="stamp'+(slam?' slam':'')+'">CAUGHT<small>'+fmtDate(c.ts).toUpperCase()+'</small></div>';
function plateHTML(img,c,cap){
  return img?'<figure class="plate tape"><img src="'+img+'" alt="">'+(c?stampHTML(c):'')+(cap?'<figcaption>'+esc(cap)+'</figcaption>':'')+'</figure>'
    :'<figure class="plate tape empty"><div class="noplate">No photo yet.<br>Catch one and yours goes here.</div>'+(c?stampHTML(c):'')+'</figure>';
}
// shrink text until it fits (long names, long hooks)
function fit(el,min,over,keep){if(!el)return;if(!keep)el.style.fontSize='';let px=parseFloat(getComputedStyle(el).fontSize);while(px>min&&over(el,px)){px-=2;el.style.fontSize=px+'px'}}
function fitReveal(){
  const page=view.querySelector('.page.r, .page');if(!page)return;
  fit($('#rname'),40,(el,px)=>el.scrollHeight>px*2.25||el.scrollWidth>el.clientWidth+1);
  fit($('#hook'),22,(el,px)=>el.scrollHeight>px*1.22*6.15||page.scrollHeight>page.clientHeight+1);
  fit($('#rname'),30,()=>page.scrollHeight>page.clientHeight+1,true);
}
// catch toggles: second tap un-catches, no dialog
function bindCatch(id,photo){
  const paint=slam=>{const c=caughtMap[id],b=$('#catch'),pl=view.querySelector('.plate');if(!b)return;b.textContent=c?'Caught ✓':'Catch it';b.classList.toggle('ok',!!c);
    if(pl){const old=pl.querySelector('.stamp');old&&old.remove();if(c)pl.insertAdjacentHTML('beforeend',stampHTML(c,slam))}};
  $('#catch').onclick=async()=>{if(caughtMap[id])await unCatch(id);else await markCaught(id,photo);paint(true)};
}

// ---------- camera ----------
let stream=null, camP=null;
function startCam(){
  if(stream&&stream.active)return Promise.resolve(stream);
  if(camP)return camP;
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return Promise.reject(new Error('no camera'));
  camP=navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}}})
    .then(s=>{stream=s;camP=null;return s},e=>{camP=null;stream=null;throw e});
  return camP;
}
function stopCam(){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCam();else if($('#cam'))attachCam()});
function attachCam(){
  startCam().then(s=>{const v=$('#cam');if(!v)return;v.srcObject=s;v.play().catch(()=>{});const f=$('.finder');f&&f.classList.add('live')},
    ()=>{const f=$('.finder');f&&f.classList.add('off')});
}
const fileEl=$('#file');
function pickFile(capture){if(capture)fileEl.setAttribute('capture','environment');else fileEl.removeAttribute('capture');fileEl.click()}
fileEl.onchange=async ev=>{
  const f=ev.target.files[0];if(!f)return;
  const url=URL.createObjectURL(f),img=new Image();img.src=url;
  try{await img.decode()}catch(_){say('photo unreadable');return}finally{ev.target.value=''}
  await identify(img);URL.revokeObjectURL(url);
};

// ---------- A. Spot ----------
function viewSpot(){
  cur=null;back=null;
  spread('<div class="finder tape"><video id="cam" playsinline muted autoplay></video><div class="camoff">Camera is off.<br>Spot it takes a photo instead.</div></div>',
    '<button class="spotbtn" id="spot">'+CAM+'Spot it</button><button class="link" id="photos">From Photos</button>','spot');
  const v=$('#cam');v.muted=true;v.setAttribute('playsinline','');
  attachCam();
  $('#spot').onclick=()=>{const v=$('#cam');if(stream&&stream.active&&v&&v.videoWidth)identify(v);else pickFile(true)};
  $('#photos').onclick=()=>pickFile(false);
}
// One tap: freeze the frame, think, then reveal or ask "Which one?"
async function identify(src){
  tab='spot';navOn();const my=++seq;
  const w=src.videoWidth||src.naturalWidth||src.width,h=src.videoHeight||src.naturalHeight||src.height;
  const k=Math.min(1,1280/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
  const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(src,0,0,c.width,c.height);
  const k2=Math.min(1,720/c.width),sm=document.createElement('canvas');sm.width=Math.round(c.width*k2);sm.height=Math.round(c.height*k2);sm.getContext('2d').drawImage(c,0,0,sm.width,sm.height);
  cur={img:c,photo:sm.toDataURL('image/jpeg',.78),top:null,id:null};
  spread(plateHTML(cur.photo),'<div class="think" id="think">'+(model?'Who’s there…':'Waking the lens…')+'</div>','thinking');
  busy(1);await new Promise(r=>setTimeout(r,40)); // let the frozen photo paint before the lens takes the main thread
  try{
    await loadModel();if(my!==seq)return;
    const t=$('#think');if(t)t.textContent='Who’s there…';await new Promise(r=>setTimeout(r,20));
    const top=await classify(c,1,.5,.5);if(my!==seq)return;
    cur.top=top.map(g=>({id:E[g.i].i,p:g.p}));say('lens ready');
    if(cur.top[0].p>=CONF)reveal(cur.top[0].id,true);else which(cur.top.slice(0,3));
  }catch(err){
    if(my!==seq)return;console.error(err);say('no lens');
    spread(plateHTML(cur.photo),'<div class="think">Lens would not load.<br>Open Pack.</div><div class="links"><button class="link" id="again">'+CAM+'Spot another</button></div>','thinking');
    $('#again').onclick=()=>show('spot');
  }finally{busy(0)}
}

// ---------- B. Reveal ----------
function reveal(id,anim){
  const e=byId[id],c=caughtMap[id],hk=hookFor(e);
  if(!cur)cur={photo:null,top:null};cur.id=id;
  const alts=(cur.top||[]).filter(g=>g.id!==id).slice(0,3);
  spread(plateHTML(cur.photo||thumbSrc(e),c),
    '<h1 id="rname">'+esc(e.c)+'</h1><div class="sci">'+esc(e.s)+' '+tag(e)+'</div>'+
    (hk?'<div class="hookbox"><b>Did you know</b><p id="hook">'+esc(hk)+'</p></div>':'')+'<div class="grow"></div>'+
    '<div class="btns"><button class="big" id="catch">'+(c?'Caught ✓':'Catch it')+'</button><button class="alt" id="more">More facts</button></div>'+
    '<div class="links">'+(alts.length?'<button class="link" id="notthis">Not this?</button>':'<span></span>')+'<button class="link" id="again">'+CAM+'Spot another</button></div>',
    'reveal'+(anim?' anim':''),'reveal');
  $('#catch').classList.toggle('ok',!!c);
  fitReveal();
  bindCatch(id,cur.photo);
  $('#more').onclick=()=>{back=()=>reveal(id,false);openEntry(id,cur&&cur.photo)};
  $('#again').onclick=()=>show('spot');
  if(alts.length)$('#notthis').onclick=()=>which(alts,()=>reveal(id,false));
}
// ---------- unsure: top 3, big cards, no percentages ----------
function which(list,onBack){
  spread('<h1 class="wq">Which one?</h1><div class="choices">'+list.map(g=>{const e=byId[g.id];return '<button class="choice" data-id="'+e.i+'">'+thumb(e)+'<span class="cn">'+esc(e.c)+'</span>'+tag(e)+'</button>'}).join('')+'</div>'+
    '<div class="links">'+(onBack?'<button class="link" id="wback">← Back</button>':'<span></span>')+'<button class="link" id="none">None of these</button></div>',null,'which one','which');
  view.querySelectorAll('.choice').forEach(b=>b.onclick=()=>reveal(+b.dataset.id,true));
  $('#none').onclick=()=>{show('search');const q=$('#q');q&&q.focus()};
  if(onBack)$('#wback').onclick=onBack;
}

// ---------- C. Entry ----------
let WIX=null;const SHARDS={};
const wikiIndex=()=>WIX||(WIX=fetch('data/wiki/index.json').then(r=>{if(!r.ok)throw new Error('no index');return r.json()}).catch(e=>{WIX=null;throw e}));
async function article(id){
  const ix=await wikiIndex(),si=ix.map[id];if(si==null)return null;
  const f=ix.shards[si];
  if(!SHARDS[f])SHARDS[f]=fetch('data/wiki/'+f).then(r=>{if(!r.ok)throw new Error('no shard');return r.json()}).catch(e=>{delete SHARDS[f];throw e});
  return (await SHARDS[f])[id]||null;
}
const SKIP=/^(references|external links|see also|further reading|notes|bibliography|citations|sources|footnotes|literature)$/i;
async function showArticle(id){
  const el=$('#article');if(!el)return;
  let a;try{a=await article(id)}catch(_){const x=$('#article');if(x&&+x.dataset.id===id)x.innerHTML='<p class="hint">Article not packed. Open Pack on wifi.</p>';return}
  const box=$('#article');if(!box||+box.dataset.id!==id)return;
  const secs=a&&a.s?a.s.filter(s=>!SKIP.test(s[0])):[];
  if(!secs.length){box.innerHTML='<p class="hint">No article saved for this one.</p>';return}
  const paras=t=>String(t||'').split(/\n+/).filter(p=>p.trim()).map(p=>'<p>'+esc(p)+'</p>').join('');
  box.innerHTML=secs.map(s=>{
    const lvl=Math.min(Math.max(s[1]||2,2),4);
    if(s[0]==='')return '<details open><summary>'+esc(a.t||'Overview')+'</summary>'+paras(s[2])+'</details>';
    if(!String(s[2]||'').trim())return '<div class="grp l'+lvl+'">'+esc(s[0])+'</div>';
    return '<details class="l'+lvl+'"><summary>'+esc(s[0])+'</summary>'+paras(s[2])+'</details>';
  }).join('')+'<p class="src">Text from Wikipedia, CC BY-SA'+(a.t?' · '+esc(a.t):'')+'</p>';
}
function openEntry(id,photo){
  id=+id;const e=byId[id];if(!e)return;
  seq++;
  const d=dx(e),c=caughtMap[id],hk=hookFor(e);
  const img=(c&&c.photo)||photo||thumbSrc(e);
  const rows=[];
  if(d.size)rows.push(['Size',esc(d.size)]);
  if(d.wt)rows.push(['Weight',esc(d.wt)]);
  if(d.diet||d.dietTxt)rows.push(['Diet',esc([d.diet,d.dietTxt].filter(Boolean).join(', '))]);
  const hab=[].concat(d.hab||[]).filter(Boolean);
  if(hab.length)rows.push(['Habitat',esc(hab.join(', '))]);
  if(d.range)rows.push(['Range',esc(d.range)]);
  if(d.status)rows.push(['Status',esc(d.status)]);
  const src=(d.notes&&d.notes.length)?d.notes:(e.facts||[]);
  const notes=src.filter(f=>f&&f!==hk).slice(0,5).map(f=>'<li>'+esc(f)+'</li>').join('');
  const lede=!notes?(d.flav||e.sum||''):'';
  const left='<button class="alt back" id="back">← Back</button>'+plateHTML(img,c)+'<h1 id="ename">'+esc(e.c)+'</h1><div class="sci">'+esc(e.s)+'</div>'+
    '<div class="badges">'+tag(e)+(d.status?'<span class="chip st '+(HIGH.test(d.status)?'hi':'')+'">'+esc(d.status)+'</span>':'')+'</div>'+
    '<div class="grow"></div><button class="big '+(c?'ok':'')+'" id="catch">'+(c?'Caught ✓':'Catch it')+'</button>';
  const right=(hk?'<div class="hookbox"><b>Did you know</b><p id="hook">'+esc(hk)+'</p></div>':'')+
    (notes?'<h3>Field notes</h3><ul class="notes">'+notes+'</ul>':'')+
    (lede&&lede!==hk?'<p class="lede">'+esc(lede)+'</p>':'')+
    (rows.length?'<h3>Field data</h3><dl class="stats">'+rows.map(r=>'<dt>'+r[0]+'</dt><dd>'+r[1]+'</dd>').join('')+'</dl>':'')+
    '<h3>Full article</h3><div id="article" data-id="'+id+'"><p class="hint">Opening the article…</p></div>';
  spread(left,right,'entry');
  fit($('#ename'),26,(el,px)=>el.scrollHeight>px*2.25||el.scrollWidth>el.clientWidth+1);
  const pl=view.querySelector('.page.l');fit($('#ename'),22,()=>pl.scrollHeight>pl.clientHeight+1,true);
  const b=back;$('#back').onclick=()=>{if(b)b();else show(tab)};
  bindCatch(id,photo);
  showArticle(id);
}
function show(t){
  tab=t;seq++;navOn();
  ({spot:viewSpot,search:viewSearch,caught:viewCaught,setup:viewSetup})[t]();
}

// ---------- Find ----------
function viewSearch(){
  back=null;
  spread('<h1>Find</h1><input type="search" id="q" placeholder="kudu, pangolin, baobab…" autocomplete="off" autocorrect="off" spellcheck="false"><p class="hint" id="cnt"></p>',
   '<div id="list" class="scroll"></div>','find');
  const run=()=>{const q=$('#q').value.trim().toLowerCase();let r=E.filter(e=>!q||e.c.toLowerCase().includes(q)||e.s.toLowerCase().includes(q));
    if(q)r.sort((a,b)=>(b.c.toLowerCase().startsWith(q)-a.c.toLowerCase().startsWith(q))||0);
    $('#cnt').textContent=r.length+' of '+E.length+' species';
    $('#list').innerHTML=r.slice(0,60).map(e=>row(e)).join('')+(r.length>60?'<p class="hint">'+(r.length-60)+' more, keep typing</p>':'');$('#list').scrollTop=0;bindOpen($('#list'))};
  $('#q').oninput=run;run();
}
// ---------- Caught ----------
function viewCaught(){
  back=null;
  const ids=Object.keys(caughtMap).sort((a,b)=>caughtMap[b].ts-caughtMap[a].ts);
  spread('<h1 class="bign">'+ids.length+' caught</h1><p><button class="alt" id="exp">Copy list</button></p>',
   '<div class="grid scroll" id="g"></div>','caughtv');
  $('#g').innerHTML=ids.map(i=>{const c=caughtMap[i],e=byId[i];if(!e)return '';return '<div class="c" data-open="'+i+'">'+(c.photo?'<img src="'+c.photo+'" alt="">':e.t?'<img src="data/thumbs/'+i+'.jpg" alt="">':'')+'<div><small>'+num(e).toUpperCase()+' · '+fmtDate(c.ts).toUpperCase()+'</small>'+esc(e.c)+'</div></div>'}).join('')||'<div class="empty"><p>Nothing caught yet.</p></div>';
  bindOpen($('#g'));
  $('#exp').onclick=()=>{const t=ids.filter(i=>byId[i]).map(i=>byId[i].c+' ('+byId[i].s+') '+new Date(caughtMap[i].ts).toLocaleString('en-GB')).join('\n');navigator.clipboard&&navigator.clipboard.writeText(t);$('#exp').textContent='Copied ✓'};
}
// ---------- Pack ----------
function viewSetup(){
  back=null;const c=cfg();
  spread('<h1>Pack</h1><button class="big" id="dl">Download everything for offline</button><div class="bar"><i id="dlb"></i></div><div class="hint" id="dlt"></div>'+
   '<div id="rep" class="ready">Checking…</div><p class="hint">Do this once on wifi. Turn brightness to full outdoors.</p>',
   '<details class="fold"><summary>Trouble?</summary>'+
   '<h3>Lens</h3>'+Object.entries(MODELS).map(([k,v])=>'<div class="opt '+(c.model===k?'on':'')+'" data-m="'+k+'"><i></i>'+v.label+'</div>').join('')+
   '<p><button class="alt" id="tst">Test the lens</button></p><pre id="trep"></pre><pre id="stor"></pre></details>','pack');
  view.querySelectorAll('[data-m]').forEach(el=>el.onclick=()=>{setCfg({model:el.dataset.m});modelP=null;model=null;viewSetup();view.querySelector('.fold').open=true;warm()});
  $('#dl').onclick=downloadAll;$('#rep').onclick=()=>{if($('#rep').classList.contains('miss'))downloadAll()};
  $('#tst').onclick=async()=>{const r=$('#trep');r.textContent='Loading lens…';busy(1);try{const t0=performance.now();modelP=null;model=null;await loadModel(p=>r.textContent='Loading lens… '+Math.round(p*100)+'%');const t1=performance.now();
    const cv=document.createElement('canvas');cv.width=cv.height=224;const x=cv.getContext('2d');x.fillStyle='#888';x.fillRect(0,0,224,224);
    await classify(cv,1,.5,.5);const t2=performance.now();await classify(cv,1,.5,.5);const t3=performance.now();say('lens ready');
    r.textContent='OK. Model '+cfg().model+' loaded in '+Math.round(t1-t0)+' ms. First photo '+Math.round(t2-t1)+' ms, next '+Math.round(t3-t2)+' ms. Online: '+navigator.onLine}catch(err){r.textContent='FAILED: '+(err.message||err)}busy(0)};
  checkReady();
}
async function FILES(){
  const m=cfg().model;await manifest().catch(()=>null);
  let shards=[];try{shards=(await wikiIndex()).shards.map(f=>'data/wiki/'+f)}catch(_){}
  return ['./','index.html','style.css','app.js','hook.js','manifest.webmanifest','icon-180.png','icon-512.png','fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/Ankhway_02_black.svg','ort/ort.wasm.min.js','ort/ort-wasm-simd-threaded.wasm','ort/ort-wasm-simd-threaded.mjs','data/entries.json','data/dex.json','data/hooks.json','data/wiki/index.json',...shards,'model/manifest.json',`model/${m}_text.bin`,`model/${m}_refs.bin`,...(MAN?MAN[m].map(x=>'model/'+x.f):[]),...E.filter(e=>e.t).map(e=>`data/thumbs/${e.i}.jpg`)];
}
const SMALL=/data\/(hooks|dex|entries)\.json$|data\/wiki\/index\.json$/; // small data is always refreshed by a download
let dling=false;
async function downloadAll(){
  if(dling)return;dling=true;busy(1);
  const T=m=>{const el=$('#dlt');if(el)el.textContent=m},B=p=>{const el=$('#dlb');if(el)el.style.width=p+'%'};
  try{
    WIX=null; // read the shard list fresh: shards may have been added
    const cache=await caches.open('almanac-v1'),fs=await FILES();let n=0,i=0;
    if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();
    const one=async f=>{if(SMALL.test(f)||!(await caches.match(f))){const r=await fetch(f,SMALL.test(f)?{cache:'no-cache'}:undefined);if(!r.ok)throw new Error(f);await cache.put(f,r)}n++;B(Math.round(100*n/fs.length));T(`${n}/${fs.length} files`)};
    await Promise.all([0,1,2,3].map(async()=>{while(i<fs.length)await one(fs[i++])}));
    T('Done. Everything is saved on this device.');
  }catch(err){T('Download stopped at '+(err.message||err)+'. Tap again on wifi.')}
  dling=false;busy(0);checkReady();
}
async function checkReady(){
  const fs=await FILES(),miss=[];for(const f of fs)if(!(await caches.match(f)))miss.push(f);
  const est=navigator.storage&&navigator.storage.estimate?await navigator.storage.estimate():{};
  const pers=navigator.storage&&navigator.storage.persisted?await navigator.storage.persisted():'unknown';
  const mb=Math.round((est.usage||0)/1e6),r=$('#rep');if(!r)return;
  r.classList.toggle('miss',!!miss.length);
  r.textContent=miss.length?`Missing ${miss.length} files, tap to finish`:`Ready for the bush ✓ (${mb} MB saved). All files saved for offline.`;
  const s=$('#stor');if(s)s.textContent=(miss.length?`MISSING ${miss.length} files, e.g. ${miss.slice(0,3).join(', ')}\n`:'')+`Storage used ${mb} MB of ${Math.round((est.quota||0)/1e6)} MB. Persistent: ${pers}. Online now: ${navigator.onLine}`;
}

// ---------- boot ----------
(async()=>{
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.dataset.tab));
  try{
    const j=(u,fb)=>fetch(u).then(r=>{if(!r.ok)throw new Error(u);return r.json()}).catch(e=>{if(fb)return fb;throw e});
    const [a,b,h]=await Promise.all([j('data/entries.json'),j('data/dex.json',{}),j('data/hooks.json',{})]);
    E=a;DX=b;HK=h;E.forEach(e=>byId[e.i]=e);await loadCaught();show('spot');
    warm(); // load the lens in the background so the first Spot is quick
  }catch(err){say('error');view.textContent='Could not load data: '+err}
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{if($('#reveal'))fitReveal()});
  addEventListener('resize',()=>{if($('#reveal'))fitReveal()});
})();
