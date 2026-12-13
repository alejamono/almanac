'use strict';
// Ankhway v5: offline safari species identifier. Design v3, top bar "Cream plate".
// Photos never leave memory: nothing about a photo is written to localStorage, IndexedDB or Cache Storage, and nothing is uploaded.
const VERSION='v5', SHELL_CACHE='ankhdex-shell-v5', DATA_CACHE='almanac-v1'; // cache names are internal keys, never shown
const $=s=>document.querySelector(s), view=$('#view'), overlay=$('#overlay'), shell=$('#shell'), statusEl=$('#status');
let E=[], byId={}, DX={}, HK={}, CARDS=null, model=null, modelP=null;
const MODELS={l14:{label:'Standard lens (306 MB, most accurate)',size:306,D:768},b16:{label:'Light lens (87 MB, use if Standard crashes)',size:87,D:512}};
const cfg=()=>{try{const c=JSON.parse(localStorage.getItem('almanac-cfg')||'{}');return {model:MODELS[c.model]?c.model:'l14'}}catch(_){return {model:'l14'}}};
const setCfg=o=>{try{localStorage.setItem('almanac-cfg',JSON.stringify({...cfg(),...o}))}catch(_){}};
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const PERF=window.__perf={warmMs:null,spots:[]};

// ---------- start-up migration: the old collection feature is gone ----------
(function migrate(){
  const old=new RegExp('cau'+'ght|cat'+'ch','i');
  try{const rm=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&old.test(k))rm.push(k)}rm.forEach(k=>localStorage.removeItem(k));
    if(localStorage.getItem('almanac-cfg'))setCfg({})}catch(_){} // keeps only the lens choice
  try{indexedDB.deleteDatabase('almanac')}catch(_){} // old store held photos; nothing is stored now
})();

// ---------- fit the handheld to the screen ----------
let K=1;
function layout(){
  const st=$('#stage'),vw=st.clientWidth||innerWidth,vh=st.clientHeight||innerHeight,port=vh>vw*1.05;
  const W=port?900:1366,minH=port?1100:880;
  K=Math.min(vw/W,vh/minH);
  const H=vh/K;
  shell.style.width=W+'px';shell.style.height=H+'px';
  shell.style.transform='translate('+Math.max(0,(vw-W*K)/2)+'px,0) scale('+K+')';
  shell.classList.toggle('port',port);shell.classList.toggle('land',!port);shell.classList.toggle('short',!port&&H<985);
  document.documentElement.style.setProperty('--tap',(Math.ceil(44/K)+1)+'px');
  refit();
}
function refit(){if($('#info'))fitReveal();if($('#ename'))fitEntry()}
addEventListener('resize',layout);addEventListener('orientationchange',()=>setTimeout(layout,250));
document.addEventListener('focusout',()=>setTimeout(()=>scrollTo(0,0),50)); // iOS leaves the page shifted after the keyboard closes
// shrink text until it fits
function fit(el,min,over,step){if(!el)return;el.style.fontSize='';let px=parseFloat(getComputedStyle(el).fontSize);while(px>min&&over(el,px)){px-=step||2;el.style.fontSize=px+'px'}}

// ---------- lens status (LED on the shell) ----------
const LENSTXT={idle:'LENS ASLEEP',warming:'WAKING LENS…',ready:'LENS READY',fail:'LENS FAILED',unpacked:'LENS NOT PACKED'};
let lensState='idle';
function setLens(s){lensState=s;document.body.dataset.lens=s==='unpacked'?'idle':s;statusEl.textContent=s;const el=$('#lenstxt');if(el)el.textContent=LENSTXT[s]}

// ---------- model ----------
let MAN=null;
async function manifest(){return MAN||(MAN=await (await fetch('model/manifest.json')).json())}
async function evict(f){try{const c=await caches.open(DATA_CACHE);await c.delete(f)}catch(_){}}
async function fetchModelBuf(name,onp){
  const parts=(await manifest())[name],total=parts.reduce((a,x)=>a+x.size,0),out=new Uint8Array(total);let n=0;
  for(const pt of parts){
    const r=await fetch('model/'+pt.f);if(!r.ok)throw new Error('missing '+pt.f);
    const start=n;
    if(!r.body){const b=new Uint8Array(await r.arrayBuffer());if(b.length!==pt.size){await evict('model/'+pt.f);throw new Error('damaged '+pt.f)}out.set(b,n);n+=b.length;onp&&onp(n/total);continue}
    const rd=r.body.getReader();for(;;){const {done,value}=await rd.read();if(done)break;if(n+value.length>start+pt.size){await evict('model/'+pt.f);throw new Error('damaged '+pt.f)}out.set(value,n);n+=value.length;onp&&onp(n/total)}
    if(n-start!==pt.size){await evict('model/'+pt.f);throw new Error('damaged '+pt.f)} // a cut-off file is dropped so Pack fetches it again
  }
  return out;
}
const f32=async u=>{const r=await fetch(u);if(!r.ok)throw new Error('missing '+u);return new Float32Array(await r.arrayBuffer())};
let loadProg=null; // listeners for the load percentage
// One shared load: started at boot so the first Spot is fast, kept in memory after that.
function loadModel(){
  const name=cfg().model;
  if(modelP&&modelP.name===name)return modelP;
  model=null;
  const p=(async()=>{
    if(typeof ort==='undefined')throw new Error('runtime missing');
    ort.env.wasm.wasmPaths=new URL('ort/',location.href).href;ort.env.wasm.numThreads=1;
    const [T,I]=await Promise.all([f32(`model/${name}_text.bin`),f32(`model/${name}_refs.bin`).catch(()=>null)]);
    const D=MODELS[name].D,N=E.length;
    if(T.length!==N*D)throw new Error('lens tables do not match the species list');
    const C=new Float32Array(N*D),Tn=new Float32Array(N*D),hasI=new Uint8Array(N);
    for(let i=0;i<N;i++){let a=0,nn=0;for(let k=0;k<D;k++){const t=T[i*D+k],v=t+(I?2*I[i*D+k]:0);Tn[i*D+k]=t;C[i*D+k]=v;a+=t*t;nn+=v*v;if(I&&I[i*D+k])hasI[i]=1}
      a=Math.sqrt(a)||1;nn=Math.sqrt(nn)||1;for(let k=0;k<D;k++){Tn[i*D+k]/=a;C[i*D+k]/=nn}}
    const buf=await fetchModelBuf(name,f=>loadProg&&loadProg(f));
    const sess=await ort.InferenceSession.create(buf,{executionProviders:['wasm'],graphOptimizationLevel:'basic'});
    const m={name,sess,C,Tn,hasI,D};if(modelP===p)model=m;return m;
  })();
  p.name=name;modelP=p;p.catch(()=>{if(modelP===p)modelP=null});
  return p;
}
function warm(){
  const t0=performance.now();setLens('warming');
  return loadModel().then(async m=>{
    // one dry run so the first real photo is not the slow one
    try{const cv=document.createElement('canvas');cv.width=cv.height=224;const x=cv.getContext('2d');x.fillStyle='#888';x.fillRect(0,0,224,224);if(!m.warmed){m.warmed=true;await classify(cv,1,.5,.5)}}catch(_){}
    if(PERF.warmMs==null)PERF.warmMs=Math.round(performance.now()-t0);
    setLens('ready');paintBanner();
  },err=>{console.error(err);setLens('fail');paintBanner()});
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

// ---------- shared ui bits ----------
const TYPES={Mammalia:'Mammal',Aves:'Bird',Reptilia:'Reptile',Amphibia:'Frog',Plantae:'Plant',Insecta:'Insect',Arachnida:'Spider'};
const ICON={
  Mammalia:'<svg viewBox="0 0 24 24"><circle cx="5" cy="10" r="2.6"/><circle cx="10" cy="5.5" r="2.6"/><circle cx="15.5" cy="6" r="2.6"/><circle cx="19.5" cy="11" r="2.6"/><path d="M12 11c-3.6 0-6.500 4-6.500 7 0 2 1.600 3 3.200 3 1.300 0 2.200-.6 3.300-.6s2 .6 3.300.6c1.600 0 3.200-1 3.200-3 0-3-2.900-7-6.500-7z"/></svg>',
  Aves:'<svg viewBox="0 0 24 24"><path d="M2 13c5 0 7-3 9-6 1.500-2.300 4-3.500 6.500-2.500L22 6l-3.500 1.600C18.500 14 14 19 7 19H3l4-3.500C4.500 15.300 3 14.300 2 13z"/></svg>',
  Plantae:'<svg viewBox="0 0 24 24"><path d="M20 3C10 3 4 8 4 15c0 1.300.3 2.500.8 3.500L3 21l1.500 1 1.700-2.300C7.300 20.500 8.600 21 10 21c7 0 10-8 10-18zM7.500 17.500C9 13 12 9.500 16 7c-3 3-5.500 6.500-7 11z"/></svg>'
};
const MIC={
  cam:'<svg viewBox="0 0 40 34"><path d="M4 9h7l3-5h12l3 5h7v21H4z"/><circle cx="20" cy="19" r="7"/></svg>',
  find:'<svg viewBox="0 0 36 36"><circle cx="15" cy="15" r="10"/><path d="M23 23l9 9"/></svg>',
  pack:'<svg viewBox="0 0 36 36"><path d="M18 4v18M10 15l8 8 8-8M5 30h26"/></svg>',
  data:'<svg viewBox="0 0 36 36"><path d="M6 8h24M6 18h24M6 28h24"/></svg>',
  ask:'<svg viewBox="0 0 36 36"><path d="M12 13a6 6 0 1 1 9 5c-2 1.300-3 2.500-3 5M18 30v.5"/></svg>',
  art:'<svg viewBox="0 0 36 36"><path d="M8 4h20v28H8zM13 11h10M13 17h10M13 23h6"/></svg>'
};
const CONF=0.6; // top guess at or above this share of the score goes straight to the reveal
const dx=e=>DX[e.i]||{};
const num=e=>'No. '+String(dx(e).n||E.indexOf(e)+1).padStart(4,'0');
const typeBadge=(e,cls)=>'<span class="badge g-'+esc(e.g)+' '+(cls||'')+'">'+(ICON[e.g]||'')+esc(TYPES[e.g]||e.g)+'</span>';
const STCLS=[[/critically/i,'s-cr'],[/endangered/i,'s-en'],[/vulnerable/i,'s-vu'],[/near threatened/i,'s-nt'],[/least concern/i,'s-lc']];
const stBadge=(st,cls)=>{if(!st)return '';const m=STCLS.find(x=>x[0].test(st)),c=m?m[1]:'s-dd';return '<span class="badge st '+c+' '+(cls||'')+'">'+(/s-(cr|en|vu)/.test(c)?'▲ ':'')+esc(st)+'</span>'};
const thumbSrc=e=>e.t?'data/thumbs/'+e.i+'.jpg':'';
const photoBox=(src,lazy)=>src?'<div class="photo"><img '+(lazy?'loading="lazy" ':'')+'src="'+src+'" alt="" onerror="this.parentNode.classList.add(\'none\');this.remove()"></div>':'<div class="photo none"></div>';
const hookFor=e=>{if(e.i in HK)return HK[e.i];try{return Hook.pick(e,dx(e))}catch(_){return ''}}; // hooks.json first, same rules in the app when it is missing
const cardsFor=id=>{const c=CARDS&&CARDS[id];return Array.isArray(c)?c.filter(x=>typeof x==='string'&&x.trim()):[]};
const UNITS=[[/\bcentimet(?:er|re)s?\b/g,'cm'],[/\bmillimet(?:er|re)s?\b/g,'mm'],[/\bkilomet(?:er|re)s?\b/g,'km'],[/\bmet(?:er|re)s?\b/g,'m'],[/\bkilograms?\b/g,'kg'],[/\bgrams?\b/g,'g'],[/\btonnes?\b/g,'t']];
const units=s=>UNITS.reduce((t,[a,b])=>t.replace(a,b),String(s||''));
const sizeSplit=s=>{const t=units(s),m=t.match(/^(.*?\d\s*(?:mm|cm|m|km|kg|g|t))\s+([a-z][a-z \-]+)$/i);return m?[m[1],m[2]]:[t,'']};
const dietLine=d=>[d.diet,d.dietTxt].filter(Boolean).join(': ');

let cur=null;            // the photo being worked on: {img,photo,top,id,say}. Memory only.
let openId=null, openFrom='reveal'; // the animal that is open (menu shows Field data / Ask / Article)
let seq=0;
let here={name:'spot',render:()=>viewSpot()}, ret={find:null,pack:null}; // where we are, and where Back from Find or Pack returns to
const findSt={q:'',scroll:0};
function paint(name,html,place){
  closeOverlay();
  view.dataset.screen=name;view.innerHTML=html;
  document.body.classList.toggle('home',name==='spot');document.body.classList.toggle('scan',name==='identifying');
  if(place)here=place;
}

// ---------- camera ----------
let stream=null, camP=null, camErr=false;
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
  startCam().then(s=>{camErr=false;const v=$('#cam');if(!v)return;v.srcObject=s;v.play().catch(()=>{});const f=$('#finder');if(f){f.classList.remove('off');f.classList.add('live')}const t=$('#vtag');if(t)t.textContent='LIVE CAMERA'},
    ()=>{camErr=true;const f=$('#finder');if(f)f.classList.add('off');const t=$('#vtag');if(t)t.textContent='CAMERA OFF'});
}
const fileEl=$('#file');
function pickFile(capture){if(capture)fileEl.setAttribute('capture','environment');else fileEl.removeAttribute('capture');fileEl.click()}
fileEl.onchange=async ev=>{
  const f=ev.target.files[0];if(!f)return;
  const url=URL.createObjectURL(f),img=new Image();img.src=url;
  try{await img.decode()}catch(_){URL.revokeObjectURL(url);ev.target.value='';toast('That photo could not be read. Try another one.');return}
  ev.target.value='';
  try{await identify(img)}finally{URL.revokeObjectURL(url)}
};
function toast(msg){const el=$('#spotmsg');if(el){el.textContent=msg;el.hidden=false}}

// ---------- 01 Spot ----------
let packState=null; // last readiness check
function bannerText(){
  if(lensState==='fail')return ['The lens would not load. Open Pack to check the download.','Open Pack'];
  if(packState&&packState.missing>0)return [navigator.onLine===false?'No signal, and the offline pack is not finished. Open Pack when you are on wifi.':'Not packed for offline yet. Open Pack on wifi before you leave.','Open Pack'];
  return null;
}
function paintBanner(){const b=$('#banner');if(!b)return;const t=bannerText();b.hidden=!t;if(t){b.querySelector('p').textContent=t[0]}}
function viewSpot(){
  seq++;cur=null;openId=null;ret={find:null,pack:null};
  paint('spot','<div class="banner" id="banner" hidden><p></p><button class="btn" id="bpack">Open Pack</button></div>'+
    '<div class="cam"><div class="view" id="finder"><video id="cam" playsinline muted autoplay></video><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><div class="ret"></div>'+
    '<div class="vtag"><i></i><span id="vtag">LIVE CAMERA</span></div>'+
    '<div class="camoff"><div>The camera is off or not allowed.<br>Take or choose a photo instead.</div><button class="btn pri" id="choose">Choose a photo</button></div></div>'+
    '<div class="side"><div class="ready"><i></i><span id="lenstxt">'+LENSTXT[lensState]+'</span></div><button class="spot" id="spot">SPOT<br>IT</button>'+
    '<div class="col"><button class="link" id="photos">From Photos</button><div class="sub" id="spotmsg" hidden></div>'+
    '<div class="mini"><button class="btn" id="tofind">⌕ Find</button><button class="btn" id="topack">▤ Pack</button></div></div></div></div>',
    {name:'spot',render:()=>viewSpot()});
  const v=$('#cam');v.muted=true;v.setAttribute('playsinline','');
  if(camErr)$('#finder').classList.add('off');
  attachCam();paintBanner();
  $('#spot').onclick=()=>{const v=$('#cam');if(stream&&stream.active&&v&&v.videoWidth)identify(v);else pickFile(true)};
  $('#choose').onclick=()=>pickFile(true);
  $('#photos').onclick=()=>pickFile(false);
  $('#tofind').onclick=()=>goSide('find');$('#topack').onclick=()=>goSide('pack');$('#bpack').onclick=()=>goSide('pack');
}
// ---------- 02 Identifying. One tap: freeze the frame, think, then reveal or ask "Which one?" ----------
async function identify(src){
  const my=++seq,t0=performance.now();
  const w=src.videoWidth||src.naturalWidth||src.width,h=src.videoHeight||src.naturalHeight||src.height;
  const k=Math.min(1,1280/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
  const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(src,0,0,c.width,c.height);
  const k2=Math.min(1,900/c.width),sm=document.createElement('canvas');sm.width=Math.round(c.width*k2);sm.height=Math.round(c.height*k2);sm.getContext('2d').drawImage(c,0,0,sm.width,sm.height);
  cur={img:c,photo:sm.toDataURL('image/jpeg',.8),top:null,id:null,say:null}; // kept in memory only, gone on the next spot
  openId=null;ret={find:null,pack:null};
  const frozen=(side)=>'<div class="cam"><div class="view frozen"><img src="'+cur.photo+'" alt="">'+side[0]+'<i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><div class="ret"></div><div class="vtag"><i></i>'+side[1]+'</div></div><div class="side think">'+side[2]+'</div></div>';
  paint('identifying',frozen(['<div class="scanwrap"><div class="scanline"></div></div>','PHOTO FROZEN · SCANNING','<div class="bigorb"></div><div class="who">Who’s<br>there…</div><div class="sub" id="think">'+(model?'Working on the iPad.<br>No signal needed.':'Waking the lens…')+'</div>']),
    {name:'spot',render:()=>viewSpot()});
  await new Promise(r=>setTimeout(r,50)); // let the frozen photo paint before the lens takes the main thread
  loadProg=f=>{const t=$('#think');if(t&&my===seq&&!model)t.textContent='Waking the lens… '+Math.round(f*100)+'%'};
  try{
    if(!model&&lensState!=='warming')setLens('warming');
    await loadModel();if(my!==seq)return;
    const t=$('#think');if(t)t.innerHTML='Working on the iPad.<br>No signal needed.';await new Promise(r=>setTimeout(r,20));
    const top=await classify(c,1,.5,.5);if(my!==seq)return;
    cur.top=top.map(g=>({id:E[g.i].i,p:g.p}));setLens('ready');
    const sure=cur.top[0].p>=CONF;
    PERF.spots.push({ms:Math.round(performance.now()-t0),top:cur.top[0].id,p:Math.round(cur.top[0].p*100)/100,sure});
    if(sure)reveal(cur.top[0].id,true);else which(cur.top.slice(0,3),null);
  }catch(err){
    if(my!==seq)return;console.error(err);setLens('fail');
    paint('lensfail',frozen(['','PHOTO FROZEN','<div class="failmsg" id="failmsg">The lens would not load. Open Pack to check the download.</div><button class="btn pri" id="fpack">Open Pack</button><button class="btn" id="ffind">Find by name</button><button class="btn" id="fagain">Try again</button>']),
      {name:'spot',render:()=>viewSpot()});
    $('#fpack').onclick=()=>goSide('pack');$('#ffind').onclick=()=>goSide('find');$('#fagain').onclick=()=>viewSpot();
  }finally{loadProg=null}
}

// ---------- 03/04 Reveal ----------
function revealRows(e){
  const d=dx(e),r=[];
  if(d.size){const [v,n]=sizeSplit(d.size);r.push('<div class="row"><b>SIZE</b><span class="v">'+esc(v)+(n?'<small>'+esc(n)+'</small>':'')+'</span></div>')}
  if(d.wt)r.push('<div class="row"><b>WT</b><span class="v">'+esc(units(d.wt))+'</span></div>');
  const hab=[].concat(d.hab||[]).filter(Boolean).slice(0,3);
  if(hab.length)r.push('<div class="row"><b>AREA</b><span class="chips">'+hab.map(h=>'<span class="chip">'+esc(h)+'</span>').join('')+'</span></div>');
  const diet=dietLine(d);
  if(diet)r.push('<div class="row txt"><b>DIET</b><span class="v">'+esc(diet)+'</span></div>');
  if(r.length<3&&d.range)r.push('<div class="row txt"><b>RANGE</b><span class="v">'+esc(d.range)+'</span></div>');
  if(r.length<3&&d.kind)r.push('<div class="row txt"><b>KIND</b><span class="v">'+esc(d.kind)+'</span></div>');
  return r.join('');
}
function sayHTML(e){
  const L=cardsFor(e.i),s=cur.say||(cur.say={i:0,all:false});
  if(L.length){
    if(s.i>=L.length)s.i=0;
    const multi=L.length>1;
    return '<div class="box say '+(s.all?'':'one')+'" id="say" data-kind="cards" data-n="'+L.length+'"><div class="sayhead"><span class="lbl">Say this</span>'+
      '<span class="dots" id="dots">'+(s.all?L.length+(multi?' lines':' line'):L.map((_,i)=>'<i class="'+(i===s.i?'on':'')+'"></i>').join('')+' '+(s.i+1)+'/'+L.length)+'</span>'+
      (multi?'<button class="toggle" id="saytoggle">'+(s.all?'▣ One at a time':'≡ All lines')+'</button>':'')+'</div>'+
      (s.all?'<ol class="all scroll" id="alllines">'+L.map((l,i)=>'<li><b>'+(i+1)+'</b><span>'+esc(l)+'</span></li>').join('')+'</ol>'
        :'<p class="cue" id="cue">'+esc(L[s.i])+'</p>'+(multi?'<button class="next" id="saynext" aria-label="Next line"></button>':''))+'</div>';
  }
  const hk=hookFor(e);
  if(hk)return '<div class="box say" id="say" data-kind="hook"><div class="sayhead"><span class="lbl">Did you know</span><span class="dots attr">Text from Wikipedia, CC BY-SA</span></div><p class="cue" id="cue">'+esc(hk)+'</p></div>';
  return '<div class="say" id="say" data-kind="none"></div>';
}
function bindSay(e){
  const box=$('#say');if(!box||box.dataset.kind!=='cards')return;
  const L=cardsFor(e.i),s=cur.say,redo=()=>{box.outerHTML=sayHTML(e);bindSay(e);fitSay()};
  const tg=$('#saytoggle');if(tg)tg.onclick=ev=>{ev.stopPropagation();s.all=!s.all;redo()};
  if(!s.all&&L.length>1)box.onclick=()=>{s.i=(s.i+1)%L.length;redo()};
}
function fitSay(){
  const cue=$('#cue');if(cue)fit(cue,20,el=>el.scrollHeight>el.clientHeight+1);
  const all=$('#alllines');if(all)fit(all,15,el=>el.scrollHeight>el.clientHeight+1,1);
}
function fitReveal(){
  const info=$('#info');if(!info)return;
  const port=shell.classList.contains('port'),name=$('#rname');
  info.classList.remove('tight');
  fit(name,26,(el,px)=>el.scrollHeight>px*1.08*2+2||el.scrollWidth>el.clientWidth+1);
  if(!port){
    const over=()=>info.scrollHeight>info.clientHeight+1;
    if(over())info.classList.add('tight');
    if(over()){let px=parseFloat(getComputedStyle(name).fontSize);while(px>24&&over()){px-=2;name.style.fontSize=px+'px'}}
    const rows=[...info.querySelectorAll('.row')];rows.forEach(r=>r.hidden=false);
    while(over()&&rows.length)rows.pop().hidden=true; // last resort: drop the lowest data row rather than clip it
  }
  fitSay();
}
function reveal(id,anim){
  const e=byId[id];if(!e||!cur)return viewSpot();
  seq++;if(cur.id!==id)cur.say=null;cur.id=id;openId=id;openFrom='reveal';
  const d=dx(e);
  paint('reveal','<div class="upper"><div class="pcol">'+photoBox(cur.photo||thumbSrc(e))+'<div class="no">'+num(e)+'</div></div>'+
    '<div class="info" id="info"><h1 id="rname">'+esc(e.c)+'</h1><div class="latin">'+esc(e.s)+'</div><div class="badges">'+typeBadge(e)+stBadge(d.status)+'</div>'+revealRows(e)+'</div></div>'+
    sayHTML(e)+
    '<div class="btns"><button class="btn" id="more">More facts</button><button class="btn" id="notthis">Not this?</button><button class="btn pri" id="again">Spot another</button></div>',
    {name:'reveal',render:()=>reveal(id,false)});
  view.dataset.id=id;
  bindSay(e);fitReveal();
  $('#more').onclick=()=>openEntry(id,{tab:'data',from:'reveal'});
  $('#again').onclick=()=>viewSpot();
  $('#notthis').onclick=()=>{const alts=(cur.top||[]).filter(g=>g.id!==id).slice(0,3);if(alts.length)which(alts,()=>reveal(id,false));else goSide('find')};
}
// ---------- 08 Which one? top 3, big cards, no percentages ----------
function which(list,onBack){
  seq++;
  paint('which','<div class="which"><div class="q">Which one?</div><div class="sub" style="font-size:22px">'+(onBack?'Tap the closest match.':'Not sure on this one. Tap the closest match.')+'</div>'+
    '<div class="cards">'+list.map(g=>{const e=byId[g.id];return '<button class="card" data-id="'+e.i+'">'+photoBox(thumbSrc(e))+'<h2>'+esc(e.c)+'</h2><div class="latin">'+esc(e.s)+'</div><div>'+typeBadge(e,'sm')+'</div></button>'}).join('')+'</div>'+
    '<div class="wlinks">'+(onBack?'<button class="link" id="wback">◀ Back</button>':'')+'<button class="link" id="none">None of these</button></div></div>',
    {name:'which',render:()=>which(list,onBack)});
  view.querySelectorAll('.card').forEach(b=>{b.onclick=()=>reveal(+b.dataset.id,true);fit(b.querySelector('h2'),16,(el,px)=>el.scrollHeight>px*1.1*2+2||el.scrollWidth>el.clientWidth+1)});
  $('#none').onclick=()=>goSide('find',true);
  if(onBack)$('#wback').onclick=onBack;
}

// ---------- wiki articles ----------
let WIX=null;const SHARDS={};
const wikiIndex=()=>WIX||(WIX=fetch('data/wiki/index.json').then(r=>{if(!r.ok)throw new Error('no index');return r.json()}).catch(e=>{WIX=null;throw e}));
async function article(id){
  const ix=await wikiIndex(),si=ix.map[id];if(si==null)return null;
  const f=ix.shards[si];
  if(!SHARDS[f])SHARDS[f]=fetch('data/wiki/'+f).then(r=>{if(!r.ok)throw new Error('no shard');return r.json()}).catch(e=>{delete SHARDS[f];throw e});
  return (await SHARDS[f])[id]||null;
}
const SKIPSEC=/^(references|external links|see also|further reading|notes|bibliography|citations|sources|footnotes|literature|gallery)$/i;
const wikiAttr=a=>'Text from Wikipedia, CC BY-SA'+(a&&a.t?' – '+esc(a.t):'');

// ---------- 05/06/07 Entry: Field data, Ask, Article ----------
const TABS=[['data','Field data'],['ask','Ask'],['art','Article']];
let entryTab='data';
function fitEntry(){fit($('#ename'),17,(el,px)=>el.scrollHeight>px*1.1*3+2||el.scrollWidth>el.clientWidth+1,1)}
function entryBack(){if(openFrom==='find')viewFind();else if(cur&&cur.id)reveal(cur.id,false);else viewSpot()}
function openEntry(id,o){
  id=+id;const e=byId[id];if(!e)return;
  o=o||{};seq++;
  if(o.from)openFrom=o.from;
  openId=id;entryTab=o.tab||'data';
  const d=dx(e),mine=cur&&cur.id===id&&cur.photo;
  paint('entry','<div class="strip"><button class="btn" id="back">◀ Back</button>'+TABS.map(t=>'<button class="btn tab '+(t[0]===entryTab?'on':'')+'" data-tab="'+t[0]+'">'+t[1]+'</button>').join('')+'<span class="r">'+num(e)+'</span></div>'+
    '<div class="entry"><div class="left">'+photoBox(mine||thumbSrc(e))+'<h2 id="ename">'+esc(e.c)+'</h2><div class="latin">'+esc(e.s)+'</div><div class="badges">'+typeBadge(e)+stBadge(d.status)+'</div>'+
    '<div class="back2">◀ Back returns to '+(openFrom==='find'?'Find':'the reveal')+'.<br>New animal: Camera button, top right.</div></div>'+
    '<div class="box page scroll" id="page"></div></div>',
    {name:'entry',render:()=>openEntry(id,{tab:entryTab})});
  view.dataset.id=id;view.dataset.tab=entryTab;
  fitEntry();
  $('#back').onclick=entryBack;
  view.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{if(b.dataset.tab!==entryTab)openEntry(id,{tab:b.dataset.tab})});
  ({data:tabData,ask:tabAsk,art:tabArticle})[entryTab](e);
}
function tabData(e){
  const d=dx(e),L=cardsFor(e.i),hk=hookFor(e),pg=$('#page');
  const src=(d.notes&&d.notes.length)?d.notes:(e.facts||[]).map(f=>{try{return Hook.strip(f)}catch(_){return f}});
  const notes=src.filter(f=>f&&f!==hk).slice(0,5);
  const lede=!notes.length?(d.flav||e.sum||''):'';
  const rows=[];
  if(d.size)rows.push(['SIZE',units(d.size)]);
  if(d.wt)rows.push(['WT',units(d.wt)]);
  const hab=[].concat(d.hab||[]).filter(Boolean);
  if(hab.length)rows.push(['AREA',hab.join(' · ')]);
  if(d.range)rows.push(['RANGE',d.range]);
  if(d.diet)rows.push(['DIET',d.diet]);
  if(d.status)rows.push(['STATUS',d.status]);
  if(d.kind)rows.push(['KIND',d.kind]);
  if(d.fam)rows.push(['FAMILY',d.fam]);
  const wide=d.dietTxt?'<div class="w"><b>EATS</b><span>'+esc(d.dietTxt)+'</span></div>':'';
  const fromWiki=hk||notes.length||lede;
  pg.innerHTML=(L.length?'<h3>Say this</h3><ol class="lines" id="elines">'+L.map((l,i)=>'<li><b>'+(i+1)+'</b><span>'+esc(l)+'</span></li>').join('')+'</ol>'
      :hk?'<h3>Did you know</h3><p class="hookline" id="ehook">'+esc(hk)+'</p>':'')+
    (notes.length?'<h3>Field notes</h3><ul class="notes">'+notes.map(n=>'<li>'+esc(n)+'</li>').join('')+'</ul>':'')+
    (lede&&lede!==hk?'<h3>Field notes</h3><p class="lede">'+esc(lede)+'</p>':'')+
    (rows.length||wide?'<h3>Field data</h3><div class="fd">'+rows.map(r=>'<div><b>'+r[0]+'</b><span>'+esc(r[1])+'</span></div>').join('')+wide+'</div>':'')+
    (!L.length&&!fromWiki&&!rows.length&&!wide?'<p class="note">No notes saved for this one yet. Try the Article tab.</p>':'')+
    (fromWiki?'<p class="attr">Notes are text from Wikipedia, CC BY-SA.</p>':'');
}
const ASKCHIPS=['What does it eat?','Is it dangerous?','How big?','Where does it live?','Babies?','How long does it live?'];
function markWords(text,words){
  let h=esc(text);
  const ws=(words||[]).filter(w=>w&&w.length>1).sort((a,b)=>b.length-a.length).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  if(!ws.length)return h;
  return h.replace(new RegExp('(^|[^A-Za-z0-9&;])('+ws.join('|')+')(?![A-Za-z0-9])','gi'),'$1<mark>$2</mark>');
}
function tabAsk(e){
  const pg=$('#page'),id=e.i;
  pg.innerHTML='<h3>Ask this animal</h3><div class="askin"><label class="field"><input id="askq" type="search" placeholder="type a question" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label><button class="btn pri" id="askgo">Ask</button></div>'+
    '<div class="qchips">'+ASKCHIPS.map(c=>'<button>'+c+'</button>').join('')+'</div><div id="askout"><p class="note" id="askwait">Opening the article…</p></div>';
  let art=null,state='wait';
  const out=$('#askout');
  const run=q=>{
    if($('#page')!==pg)return;
    pg.querySelectorAll('.qchips button').forEach(b=>b.classList.toggle('on',b.textContent===q));
    if(state==='wait'){out.innerHTML='<p class="note">Opening the article…</p>';pending=q;return}
    if(state==='missing'){out.innerHTML='<div class="fallback" id="asknone"><p>Article not packed. Open Pack on wifi.</p><button class="btn" id="askpack">Open Pack</button></div>';$('#askpack').onclick=()=>goSide('pack');return}
    if(state==='none'){out.innerHTML='<div class="fallback" id="asknone"><p>No article saved for this one, so there is nothing to ask. The Field data tab has what we know.</p></div>';return}
    if(!String(q||'').trim()){out.innerHTML='';return}
    const t0=performance.now(),r=askArticle(q,art.s),ms=performance.now()-t0;
    out.dataset.ms=ms.toFixed(2);
    if(!r.hits.length){
      out.innerHTML='<div class="fallback" id="asknone"><p>Not in the article – try another word</p><button class="btn" id="askart">Open the article</button></div><p class="attr">'+wikiAttr(art)+'</p>';
      $('#askart').onclick=()=>openEntry(id,{tab:'art'});return;
    }
    out.innerHTML=r.hits.map(h=>'<div class="ans"><div class="h"><b>'+esc(h.heading||'Introduction')+'</b><span>from the article, word for word</span></div><p>'+markWords(h.text,h.words)+'</p><div class="attr">'+wikiAttr(art)+'</div></div>').join('<div style="height:10px"></div>');
    pg.scrollTop=0;
  };
  let pending=null;
  const go=()=>{const q=$('#askq').value;run(q);$('#askq').blur()};
  $('#askgo').onclick=go;
  $('#askq').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();go()}};
  pg.querySelectorAll('.qchips button').forEach(b=>b.onclick=()=>{$('#askq').value=b.textContent;run(b.textContent)});
  article(id).then(a=>{
    if(!a||!a.s||!a.s.length){state='none'}else{art=a;state='ok'}
  },()=>{state='missing'}).then(()=>{
    if($('#page')!==pg)return;
    if(state==='ok'){if(pending!=null)run(pending);else out.innerHTML=''}else run(pending||'');
  });
}
async function tabArticle(e){
  const pg=$('#page'),id=e.i;pg.classList.add('art');
  pg.innerHTML='<p class="note">Opening the article…</p>';
  let a;
  try{a=await article(id)}catch(_){
    if($('#page')!==pg)return;
    pg.innerHTML='<div class="fallback" id="artmissing"><p>Article not packed. Open Pack on wifi.</p><button class="btn" id="artpack">Open Pack</button></div><p class="note">The Field data tab still works.</p>';
    $('#artpack').onclick=()=>goSide('pack');return;
  }
  if($('#page')!==pg)return;
  const secs=a&&a.s?a.s.filter(s=>!SKIPSEC.test(String(s[0]||'').trim())):[];
  if(!secs.length){pg.innerHTML='<p class="note" id="artnone">No article saved for this one. The Field data tab has what we know.</p>';return}
  const paras=t=>String(t||'').split(/\n+/).filter(p=>p.trim()).map(p=>'<p>'+esc(p)+'</p>').join('');
  pg.innerHTML='<h4>'+esc(a.t||e.c)+'</h4>'+secs.map((s,i)=>{
    const lvl=Math.min(Math.max(s[1]||2,2),4),lc=lvl>2?' l'+lvl:'',open=i===0&&s[0]==='';
    if(!String(s[2]||'').trim())return '<div class="sec grp'+lc+'" style="min-height:36px">'+esc(s[0])+'</div>';
    return '<button class="sec'+lc+(open?' open':'')+'" aria-expanded="'+open+'"><i>'+(open?'▾':'▸')+'</i>'+esc(s[0]||'Introduction')+'</button><div class="body'+lc+'"'+(open?'':' hidden')+'>'+paras(s[2])+'</div>';
  }).join('')+'<p class="attr" id="artattr" style="margin-top:8px">'+wikiAttr(a)+'. Tap a heading to open it.</p>';
  pg.querySelectorAll('button.sec').forEach(b=>b.onclick=()=>{
    const body=b.nextElementSibling,open=body.hidden;body.hidden=!open;b.classList.toggle('open',open);b.setAttribute('aria-expanded',open);b.querySelector('i').textContent=open?'▾':'▸';
    if(open&&b.offsetTop<pg.scrollTop)pg.scrollTop=b.offsetTop-8;
  });
}

// ---------- side screens (Find, Pack) and the way back ----------
const SIDE={find:1,pack:1};
function goSide(name,focus){
  closeOverlay();
  if(here.name!==name){
    const returning=SIDE[here.name]&&ret[here.name]&&ret[here.name].name===name; // going back the way we came: keep the older way out
    const child=name==='find'&&here.name==='entry'&&openFrom==='find';           // an entry opened from Find is not where Find came from
    if(!returning&&!child)ret[name]=here;
  }
  if(name==='find')viewFind(focus);else viewPack();
}
function sideBack(name){const p=ret[name];ret[name]=null;if(p&&p.name!==name)p.render();else viewSpot()}

// ---------- 09 Find ----------
const norm=s=>String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
let FINDIX=null;
function viewFind(focus){
  seq++;
  if(!FINDIX)FINDIX=E.map(e=>[norm(e.c),norm(e.s),e]);
  paint('find','<div class="strip"><button class="btn" id="back">◀ Back</button><span class="ttl">FIND</span><span class="r note" id="cnt"></span></div>'+
    '<div class="askin findin"><label class="field">⌕<input type="search" id="q" placeholder="kudu, roller, baobab…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label><button class="btn" id="clear">✕ Clear</button></div>'+
    '<div class="results scroll" id="list"></div>',
    {name:'find',render:()=>viewFind()});
  const q=$('#q'),list=$('#list');
  const run=keep=>{
    const s=norm(q.value.trim());findSt.q=q.value;
    let r=FINDIX;
    if(s){r=FINDIX.filter(x=>x[0].includes(s)||x[1].includes(s));
      const rank=x=>x[0].startsWith(s)?0:(' '+x[0]).includes(' '+s)?1:x[0].includes(s)?2:3;
      r=r.map((x,i)=>[rank(x),i,x]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(x=>x[2])}
    $('#cnt').textContent=(s?r.length+' found in ':'')+E.length.toLocaleString('en-GB')+' species';
    const MAX=80;
    list.innerHTML=r.length?r.slice(0,MAX).map(x=>{const e=x[2];return '<button class="res" data-id="'+e.i+'">'+photoBox(thumbSrc(e),true)+'<div class="t"><h2>'+esc(e.c)+'</h2><div class="latin">'+esc(e.s)+'</div>'+typeBadge(e,'sm')+'</div><span class="n">'+num(e)+'</span></button>'}).join('')+
      (r.length>MAX?'<p class="note more">'+(r.length-MAX)+' more. Keep typing to narrow it down.</p>':'')
      :'<p class="note more" id="nores">Nothing matches “'+esc(q.value.trim())+'”. Try part of the name, or the Latin name.</p>';
    if(!keep){list.scrollTop=0;findSt.scroll=0}
    list.querySelectorAll('.res').forEach(b=>b.onclick=()=>{findSt.scroll=list.scrollTop;openEntry(+b.dataset.id,{tab:'data',from:'find'})});
  };
  q.value=findSt.q;run(true);list.scrollTop=findSt.scroll;
  q.oninput=()=>run(false);
  q.onkeydown=ev=>{if(ev.key==='Enter')q.blur()};
  list.onscroll=()=>{findSt.scroll=list.scrollTop};
  $('#clear').onclick=()=>{q.value='';run(false);q.focus()};
  $('#back').onclick=()=>sideBack('find');
  if(focus)q.focus();
}

// ---------- 10 Pack: everything for offline ----------
const APPFILES=['./','index.html','style.css','app.js','ask.js','hook.js','manifest.webmanifest','favicon.png','icon-180.png','icon-192.png','icon-512.png','icon-512-maskable.png','fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/Ankhway_02_white.svg'];
const ORTFILES=['ort/ort.wasm.min.js','ort/ort-wasm-simd-threaded.wasm','ort/ort-wasm-simd-threaded.mjs'];
const SMALL=/data\/(hooks|dex|entries|cards)\.json$|data\/wiki\/index\.json$|model\/manifest\.json$/; // small data is refreshed by every download
const inShell=f=>APPFILES.includes(f)||SMALL.test(f);
const pathOf=f=>new URL(f,location.href).pathname;
async function packGroups(){
  const m=cfg().model;let man=null,shards=null;
  try{man=await manifest()}catch(_){}
  try{shards=(await wikiIndex()).shards}catch(_){}
  const nArt=WIX&&shards?Object.keys((await WIX).map).length:0;
  return [
    {k:'lens',name:'Lens model',sub:'Names what the camera sees',files:[...ORTFILES,'model/manifest.json',`model/${m}_text.bin`,`model/${m}_refs.bin`,...(man&&man[m]?man[m].map(x=>'model/'+x.f):[`model/${m}_int8.onnx.p0`])]},
    {k:'data',name:'Species data',sub:E.length.toLocaleString('en-GB')+' species: size, weight, area, diet, status',files:['data/entries.json','data/dex.json','data/hooks.json']},
    {k:'wiki',name:(nArt?nArt.toLocaleString('en-GB')+' ':'')+'Wikipedia articles',sub:'For Ask and the full article',files:['data/wiki/index.json',...(shards?shards.map(f=>'data/wiki/'+f):['data/wiki/000.json'])]},
    {k:'cards',name:'Presenter lines',sub:'The Say-this cue lines',files:['data/cards.json']},
    {k:'photos',name:'Photos',sub:'Reference pictures for Find and Which one?',files:E.filter(e=>e.t).map(e=>`data/thumbs/${e.i}.jpg`)},
    {k:'app',name:'App, fonts and icons',sub:'So it opens with no signal',files:APPFILES}
  ];
}
function estSize(f){
  const m=f.match(/^model\/(.+)$/);
  if(m){if(MAN)for(const k in MAN){const p=MAN[k].find(x=>x.f===m[1]);if(p)return p.size}
    const b=m[1].match(/^(\w+)_(text|refs)\.bin$/);if(b&&MODELS[b[1]])return E.length*MODELS[b[1]].D*4;return 300}
  if(/\.wasm$/.test(f))return 11.25e6;if(/^ort\//.test(f))return 4e4;
  if(/^data\/thumbs\//.test(f))return 23600;if(/^data\/wiki\/\d/.test(f))return 6.6e5;
  if(/cards\.json$/.test(f))return 6e5;if(/dex\.json$/.test(f))return 7.4e5;if(/entries\.json$/.test(f))return 1e6;if(/hooks\.json$/.test(f))return 2e5;
  return 2e4;
}
async function cachedPaths(){
  const s=new Set();
  if(!('caches' in window))return s;
  for(const n of [SHELL_CACHE,DATA_CACHE]){if(!(await caches.has(n)))continue;const c=await caches.open(n);for(const r of await c.keys())s.add(new URL(r.url).pathname)}
  return s;
}
const mb=b=>b>=1e9?(b/1e9).toFixed(1)+' GB':Math.round(b/1e6)+' MB';
let dling=false, pendingReload=false, lastStore={};
async function checkReady(){
  const groups=await packGroups(),have=await cachedPaths();
  let missing=0,missBytes=0,total=0,totalBytes=0;
  for(const g of groups){g.missing=g.files.filter(f=>!have.has(pathOf(f)));missing+=g.missing.length;total+=g.files.length;
    g.files.forEach(f=>totalBytes+=estSize(f));g.missing.forEach(f=>missBytes+=estSize(f))}
  let est={},pers=null;
  try{if(navigator.storage&&navigator.storage.estimate)est=await navigator.storage.estimate()}catch(_){}
  try{if(navigator.storage&&navigator.storage.persisted)pers=await navigator.storage.persisted()}catch(_){}
  lastStore={usage:est.usage||0,quota:est.quota||0,persisted:pers};
  packState={groups,missing,missBytes,total,totalBytes,have:have.size};
  paintPack();paintBanner();
  return packState;
}
function paintPack(){
  const s=packState,rep=$('#rep');if(!rep||!s)return;
  const bad=s.groups.filter(g=>g.missing.length);
  $('#inside').innerHTML='<div class="lbl" style="margin-bottom:2px">What’s inside</div>'+s.groups.map(g=>'<div class="it '+(g.missing.length?'miss':'')+'" data-g="'+g.k+'"><div>'+esc(g.name)+'<small>'+esc(g.sub)+'</small></div><i>'+(g.missing.length?(g.missing.length===g.files.length&&g.files.length>1?'not yet':g.missing.length+' missing'):'✓')+'</i></div>').join('');
  if(!dling){
    rep.classList.toggle('miss',!!bad.length);
    rep.dataset.state=bad.length?'missing':'ready';
    rep.innerHTML=bad.length?'Not ready yet: '+s.missing.toLocaleString('en-GB')+' file'+(s.missing===1?'':'s')+' missing<small>Missing from: '+bad.map(g=>esc(g.name)+' ('+g.missing.length+')').join(', ')+'. About '+mb(s.missBytes)+' to go.</small>'
      :'Ready for the bush ✓<small>(about '+mb(lastStore.usage||s.totalBytes)+' saved)</small>';
    const partial=bad.length&&s.missing<s.total-APPFILES.length-6;
    $('#dl').innerHTML=partial?'Finish download':'Download everything<br>for offline';
    $('#dlb').style.width=Math.round(100*(1-s.missBytes/s.totalBytes))+'%';
    // free-space warning before a download is started
    const free=lastStore.quota?lastStore.quota-lastStore.usage:null,w=$('#dlt');
    if(bad.length&&free!=null&&free<s.missBytes+3e7&&!w.dataset.keep){w.className='dlt warn';w.id='dlt';w.textContent='Storage looks too small: about '+mb(free)+' free, and the download still needs about '+mb(s.missBytes)+'. Free some space on the iPad first (delete videos or unused apps), then tap Finish download.'}
  }
}
function viewPack(){
  seq++;
  paint('pack','<div class="strip"><button class="btn" id="back">◀ Back</button><span class="ttl">PACK</span><span class="r note">Everything works with no signal · <span id="ver">'+VERSION+'</span></span></div>'+
    '<div class="pack"><div class="l scroll"><button class="btn pri dl" id="dl">Download everything<br>for offline</button><div class="bar"><i id="dlb"></i></div>'+
    '<div class="okline" id="rep" data-state="checking">Checking…</div><div class="dlt" id="dlt"></div>'+
    '<div class="tip"><b>TIP</b> Do this once on wifi, with the iPad plugged in. Turn the screen brightness right up before filming in the sun.</div>'+
    '<button class="fold" id="trouble"><i>▸</i>Trouble?<span>tap to open</span></button></div>'+
    '<div class="box inside" id="inside"><div class="lbl">What’s inside</div><p class="note" style="margin-top:14px">Checking…</p></div></div>',
    {name:'pack',render:()=>viewPack()});
  $('#back').onclick=()=>sideBack('pack');
  $('#dl').onclick=downloadAll;
  $('#trouble').onclick=openTrouble;
  if(dling)paintProgress();
  if(packState)paintPack();
  checkReady();
}
let prog={done:0,total:1,left:0,note:''};
function paintProgress(){
  const rep=$('#rep');if(!rep||!dling)return;
  rep.classList.remove('miss');rep.dataset.state='downloading';
  rep.innerHTML='Downloading… '+Math.round(prog.done/1e6)+' of about '+Math.round(prog.total/1e6)+' MB<small>'+prog.left.toLocaleString('en-GB')+' file'+(prog.left===1?'':'s')+' to go. '+esc(prog.note)+'</small>';
  $('#dlb').style.width=Math.min(100,Math.round(100*prog.done/prog.total))+'%';
  $('#dl').innerHTML='Downloading…';
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const isQuota=e=>e&&(e.name==='QuotaExceededError'||e.code===22||/quota|storage.*full|not enough space/i.test(String(e.message||e)));
let wake=null;
async function holdAwake(){try{if('wakeLock' in navigator){wake=await navigator.wakeLock.request('screen');return true}}catch(_){}return false}
document.addEventListener('visibilitychange',()=>{if(dling&&!document.hidden)holdAwake()});
async function downloadAll(){
  if(dling)return;
  const say=(m,warn)=>{const el=$('#dlt');if(el){el.textContent=m;el.className='dlt'+(warn?' warn':'');if(warn)el.dataset.keep='1';else delete el.dataset.keep}};
  if(!('caches' in window)){say('This browser cannot save files for offline. Open the app in Safari and add it to the Home Screen.',true);return}
  dling=true;
  let quota=false,failed=[],okCount=0;
  try{
    try{if(navigator.storage&&navigator.storage.persist)await navigator.storage.persist()}catch(_){}
    const awake=await holdAwake();
    prog.note=awake?'The screen will stay on.':'Keep the screen on and this app open until it finishes.';
    say('');
    WIX=null;MAN=null; // read the lists fresh: files may have been added
    const groups=await packGroups(),have=await cachedPaths();
    const all=[...new Set(groups.flatMap(g=>g.files))];
    const todo=all.filter(f=>SMALL.test(f)||!have.has(pathOf(f))); // files already saved are skipped, so an interrupted download resumes
    prog.total=all.reduce((a,f)=>a+estSize(f),0);prog.done=all.filter(f=>!todo.includes(f)).reduce((a,f)=>a+estSize(f),0);prog.left=todo.length;
    paintProgress();
    const shellC=await caches.open(SHELL_CACHE),dataC=await caches.open(DATA_CACHE);
    let streak=0,stop=false,i=0;
    const one=async f=>{
      const had=have.has(pathOf(f));let lastErr=null;
      for(let t=0;t<3&&!stop;t++){
        try{
          const r=await fetch(f,{cache:SMALL.test(f)?'no-cache':'default'});
          if(!r.ok)throw new Error('HTTP '+r.status);
          const blob=await r.blob(); // the whole file must arrive before it is saved
          const want=/^model\/.*\.p\d+$/.test(f)?estSize(f):0;
          if(want&&blob.size!==want)throw new Error('incomplete');
          const key=f==='./'?'./':f;
          await (inShell(f)?shellC:dataC).put(key,new Response(blob,{status:200,headers:{'Content-Type':r.headers.get('Content-Type')||blob.type||'application/octet-stream','Content-Length':String(blob.size)}}));
          if(!had)prog.done+=estSize(f);
          streak=0;okCount++;return true;
        }catch(err){
          lastErr=err;
          if(isQuota(err)){quota=true;stop=true;return false}
          if(t<2)await sleep([800,2500][t]);
        }
      }
      if(stop)return false;
      if(!had||!SMALL.test(f)){failed.push(f);if(++streak>=8)stop=true} // eight in a row: the connection is gone, stop and say so
      return false;
    };
    await Promise.all([0,1,2,3].map(async()=>{while(i<todo.length&&!stop){const f=todo[i++];await one(f);prog.left=Math.max(0,todo.length-i);paintProgress()}}));
    if(i<todo.length)failed.push(...todo.slice(i).filter(f=>!have.has(pathOf(f))));
  }catch(err){if(isQuota(err))quota=true;else failed.push(String(err&&err.message||err))}
  dling=false;
  try{if(wake){await wake.release();wake=null}}catch(_){}
  const st=await checkReady();
  if(quota)say('The iPad ran out of storage space. Free some space (delete videos or unused apps; about '+mb(st.missBytes+5e7)+' is needed), then tap Finish download. What is already saved is kept.',true);
  else if(st.missing)say((navigator.onLine===false?'The connection dropped. ':'The download stopped before the end. ')+st.missing.toLocaleString('en-GB')+' file'+(st.missing===1?' is':'s are')+' still missing. Get back on wifi and tap Finish download: it carries on where it stopped.',true);
  else{say('Done. Everything is saved on this iPad.');if(lensState!=='ready'&&lensState!=='warming')warm();loadCards(true)}
  if(pendingReload&&!st.missing)location.reload();
}
function openTrouble(){
  const c=cfg(),s=packState,free=lastStore.quota?lastStore.quota-lastStore.usage:null;
  const lines=[
    'Version: '+VERSION,
    'Storage used: '+mb(lastStore.usage||0)+(lastStore.quota?' of '+mb(lastStore.quota)+' allowed ('+mb(free)+' free)':''),
    'Storage protected from clean-up: '+(lastStore.persisted===true?'yes':lastStore.persisted===false?'not yet (add the app to the Home Screen and open it from there)':'unknown'),
    'Online now: '+(navigator.onLine?'yes':'no'),
    'Lens: '+LENSTXT[lensState].toLowerCase()+(PERF.warmMs!=null?' (woke in '+(PERF.warmMs/1000).toFixed(1)+' s)':'')+(PERF.spots.length?', last spot '+(PERF.spots[PERF.spots.length-1].ms/1000).toFixed(1)+' s':''),
    s?(s.missing?'Missing '+s.missing+' files: '+s.groups.filter(g=>g.missing.length).map(g=>g.name+' ('+g.missing.length+')').join(', ')+'\ne.g. '+s.groups.flatMap(g=>g.missing).slice(0,4).join(', '):'All '+s.total.toLocaleString('en-GB')+' files are saved.'):''
  ];
  overlay.innerHTML='<div class="dim" id="dim"></div><div class="menu-p sheet" id="sheet"><div class="mh">TROUBLE?<button id="mclose">✕ Close</button></div><div class="sbody scroll">'+
    '<h3>If something is wrong</h3><p class="note" style="font-size:17px">1. No lens or no article: come back to Pack on wifi and tap the big button. 2. The app froze: close it and open it again. 3. Spots are slow or it crashes: pick the Light lens below, then download again.</p>'+
    '<h3>Lens</h3>'+Object.entries(MODELS).map(([k,v])=>'<button class="opt '+(c.model===k?'on':'')+'" data-m="'+k+'"><i></i>'+v.label+'</button>').join('')+
    '<div class="rowb"><button class="btn" id="tst">Test the lens</button><button class="btn" id="rld">Restart the app</button></div><pre id="trep"></pre>'+
    '<h3>Storage</h3><pre id="stor">'+esc(lines.filter(Boolean).join('\n'))+'</pre></div></div>';
  overlay.classList.add('on');
  $('#dim').onclick=$('#mclose').onclick=closeOverlay;
  $('#rld').onclick=()=>location.reload();
  overlay.querySelectorAll('[data-m]').forEach(el=>el.onclick=async()=>{setCfg({model:el.dataset.m});modelP=null;model=null;setLens('idle');await checkReady();openTrouble();if(packState&&!packState.groups[0].missing.length)warm()});
  $('#tst').onclick=async()=>{const r=$('#trep');r.textContent='Loading the lens…';try{const t0=performance.now();modelP=null;model=null;setLens('warming');loadProg=f=>{r.textContent='Loading the lens… '+Math.round(f*100)+'%'};await loadModel();loadProg=null;const t1=performance.now();
    const cv=document.createElement('canvas');cv.width=cv.height=224;const x=cv.getContext('2d');x.fillStyle='#888';x.fillRect(0,0,224,224);
    await classify(cv,1,.5,.5);const t2=performance.now();await classify(cv,1,.5,.5);const t3=performance.now();setLens('ready');
    r.textContent='OK. Lens '+cfg().model+' loaded in '+Math.round(t1-t0)+' ms. First photo '+Math.round(t2-t1)+' ms, next '+Math.round(t3-t2)+' ms.'}catch(err){loadProg=null;setLens('fail');r.textContent='The lens would not load ('+(err.message||err)+'). Tap the big download button on wifi, then test again.'}};
}

// ---------- 11 Menu ----------
function closeOverlay(){overlay.classList.remove('on');overlay.innerHTML='';document.body.classList.remove('menuopen')}
function toggleMenu(){
  if(document.body.classList.contains('menuopen'))return closeOverlay();
  closeOverlay();
  const e=openId!=null?byId[openId]:null;
  overlay.innerHTML='<div class="dim" id="dim"></div><div class="menu-p" id="menu"><div class="mh">MENU<button id="mclose">✕ Close</button></div>'+
    '<button class="mi pri" data-go="spot">'+MIC.cam+'Spot<small>camera · new animal</small></button>'+
    '<button class="mi" data-go="find">'+MIC.find+'Find<small>look up by name</small></button>'+
    '<button class="mi" data-go="pack">'+MIC.pack+'Pack<small>offline download</small></button>'+
    (e?'<div class="mdiv"><span>This animal · '+esc(e.c)+'</span></div>'+
      '<button class="mi sub" data-go="data">'+MIC.data+'Field data</button><button class="mi sub" data-go="ask">'+MIC.ask+'Ask</button><button class="mi sub" data-go="art">'+MIC.art+'Article</button>':'')+'</div>';
  overlay.classList.add('on');document.body.classList.add('menuopen');
  $('#dim').onclick=$('#mclose').onclick=closeOverlay;
  overlay.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{
    const g=b.dataset.go;closeOverlay();
    if(g==='spot')viewSpot();else if(g==='find'||g==='pack')goSide(g);
    else openEntry(openId,{tab:g});
  });
}
$('#menuBtn').onclick=toggleMenu;
$('#camBtn').onclick=()=>{closeOverlay();viewSpot()}; // always: start again on a new animal

// ---------- presenter lines: loaded in the background, never blocks a reveal ----------
function loadCards(force){
  if(CARDS&&!force)return;
  fetch('data/cards.json').then(r=>{if(!r.ok)throw new Error('cards');return r.json()}).then(j=>{
    if(!j||typeof j!=='object')return;
    const first=!CARDS;CARDS=j;
    // a reveal that is already on screen picks its lines up, unless the presenter is mid-way through them
    if(first&&view.dataset.screen==='reveal'&&cur&&cur.id!=null){const e=byId[cur.id],box=$('#say');if(e&&box&&box.dataset.kind!=='cards'){box.outerHTML=sayHTML(e);bindSay(e);fitSay()}}
    if(first&&view.dataset.screen==='entry'&&entryTab==='data'&&openId!=null)tabData(byId[openId]);
  }).catch(()=>{if(!CARDS)setTimeout(()=>loadCards(),15000)});
}

// ---------- service worker: install, and move to a new version cleanly ----------
function setupSW(){
  if(!('serviceWorker' in navigator))return;
  const had=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!had)return; // first install: nothing to reload
    let last=0;try{last=+sessionStorage.getItem('ankhway-reload')||0}catch(_){}
    if(Date.now()-last<30000)return; // never loop
    try{sessionStorage.setItem('ankhway-reload',String(Date.now()))}catch(_){return}
    if(dling){pendingReload=true;return}
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(reg=>{try{reg.update()}catch(_){}}).catch(()=>{});
}

// ---------- boot ----------
async function boot(){
  layout();
  try{
    const j=(u,fb)=>fetch(u).then(r=>{if(!r.ok)throw new Error(u);return r.json()}).catch(e=>{if(fb)return fb;throw e});
    const [a,b,h]=await Promise.all([j('data/entries.json'),j('data/dex.json',{}),j('data/hooks.json',{})]);
    E=a;DX=b;HK=h;byId={};E.forEach(e=>byId[e.i]=e);
  }catch(err){
    view.dataset.screen='bootfail';
    view.innerHTML='<div class="bootmsg" id="bootfail">The species list could not be opened. Connect to wifi, then try again.<button class="btn pri" id="retry">Try again</button></div>';
    $('#retry').onclick=()=>location.reload();setupSW();return;
  }
  viewSpot();
  setupSW();
  loadCards();
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(refit);
  // check the pack in the background; wake the lens only when it is saved on the iPad (otherwise it would pull 300 MB over the air)
  try{
    const st=await checkReady();
    try{if(navigator.storage&&navigator.storage.persist&&st.have>50)navigator.storage.persist()}catch(_){}
    if(!st.groups[0].missing.length)warm();else setLens('unpacked');
  }catch(_){setLens('unpacked')}
}
// used by the tests and for checking any entry by number from the console; changes nothing by itself
window.__ankhway={version:VERSION,show:id=>{cur={img:null,photo:null,top:[],id:null,say:null};reveal(+id,false)},which:ids=>{cur={img:null,photo:null,top:ids.map(i=>({id:+i,p:.3})),id:null,say:null};which(cur.top.slice(0,3),null)},say:(i,all)=>{if(cur){cur.say={i:i||0,all:!!all};here.render()}},ids:()=>E.map(e=>e.i),perf:PERF};
addEventListener('online',()=>paintBanner());addEventListener('offline',()=>paintBanner());
boot();
