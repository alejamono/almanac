'use strict';
// Ankhway v7: offline safari species identifier. Design v3, top bar "Cream plate".
// Photos never leave memory: nothing about a photo is written to localStorage, IndexedDB or Cache Storage, and nothing is uploaded.
const VERSION='v10', SHELL_CACHE='ankhdex-shell-v10', DATA_CACHE='almanac-v1'; // cache names are internal keys, never shown
const $=s=>document.querySelector(s), view=$('#view'), overlay=$('#overlay'), shell=$('#shell'), statusEl=$('#status');
let E=[], byId={}, DX={}, HK={}, NK={}, CARDS=null, model=null, modelP=null;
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
const LENSTXT={stuck:'LENS ASLEEP',idle:'LENS ASLEEP',warming:'WAKING LENS…',ready:'LENS READY',fail:'LENS FAILED',unpacked:'LENS NOT PACKED'};
let lensState='idle';
function setLens(s){lensState=s;document.body.dataset.lens=s==='unpacked'||s==='stuck'?'idle':s;statusEl.textContent=s;const el=$('#lenstxt');if(el)el.textContent=LENSTXT[s]}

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
// If the iPad kills the page while the lens loads (too little memory), the count below survives. After two such
// starts the lens is no longer woken automatically, so the app still opens and the Light lens can be chosen.
const TRYKEY='ankhway-lens-try';
const lensTries=()=>{try{return +localStorage.getItem(TRYKEY)||0}catch(_){return 0}};
const lensTry=done=>{try{if(done)localStorage.removeItem(TRYKEY);else localStorage.setItem(TRYKEY,String(lensTries()+1))}catch(_){}};
// One shared load: started at boot so the first Spot is fast, kept in memory after that.
function loadModel(){
  const name=cfg().model;
  if(modelP&&modelP.name===name)return modelP;
  model=null;lensTry(false);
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
  p.name=name;modelP=p;p.then(()=>lensTry(true),()=>{lensTry(true);if(modelP===p)modelP=null});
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
  art:'<svg viewBox="0 0 36 36"><path d="M8 4h20v28H8zM13 11h10M13 17h10M13 23h6"/></svg>',
  seen:'<svg viewBox="0 0 36 36"><path d="M2 18c4-7.5 9.5-11 16-11s12 3.5 16 11c-4 7.5-9.5 11-16 11S6 25.5 2 18z"/><circle cx="18" cy="18" r="5.2"/></svg>'
};
const CONF=0.6; // top guess at or above this share of the score goes straight to the reveal
const dx=e=>DX[e.i]||{};
const num=e=>'No. '+String(dx(e).n||E.indexOf(e)+1).padStart(4,'0');
const typeBadge=(e,cls)=>'<span class="badge g-'+esc(e.g)+' '+(cls||'')+'">'+(ICON[e.g]||'')+esc(TYPES[e.g]||e.g)+'</span>';
const STCLS=[[/critically/i,'s-cr'],[/endangered/i,'s-en'],[/vulnerable/i,'s-vu'],[/near threatened/i,'s-nt'],[/least concern/i,'s-lc']];
const stBadge=(st,cls)=>{if(!st)return '';const m=STCLS.find(x=>x[0].test(st)),c=m?m[1]:'s-dd';return '<span class="badge st '+c+' '+(cls||'')+'">'+(/s-(cr|en|vu)/.test(c)?'▲ ':'')+esc(st)+'</span>'};
const thumbSrc=e=>(NK&&NK[e.i]&&NK[e.i].photo)||(e.t?'data/thumbs/'+e.i+'.jpg':''); // a nickname can carry its own photo
const nk=id=>NK&&NK[id]&&NK[id].nick?NK[id]:null; // special animals: nickname, ribbon, photo credit (data/nicknames.json)
let RAR={};
const RGEM={Common:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/></svg>',Uncommon:'<svg viewBox="0 0 24 24"><path d="M12 2.5 21.5 12 12 21.5 2.5 12z"/></svg>',Rare:'<svg viewBox="0 0 24 24"><path d="M6.5 3.5h11L22 9.5 12 21.5 2 9.5z"/></svg>',Epic:'<svg viewBox="0 0 24 24"><path d="M6.5 3.5h11L22 9.5 12 21.5 2 9.5z"/><path d="M2 9.5h20M9 9.5l3-6 3 6-3 12z" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.4"/></svg>',Legendary:'<svg viewBox="0 0 24 24"><path d="M12 1.8l3.1 6.6 7.1.9-5.2 5 1.3 7.1L12 17.9 5.7 21.4 7 14.3l-5.2-5 7.1-.9z"/></svg>',Mythical:'<svg viewBox="0 0 24 24"><path d="M10 2c.9 5.2 2.8 7.1 8 8-5.2.9-7.1 2.8-8 8-.9-5.2-2.8-7.1-8-8 5.200-.9 7.100-2.800 8-8zM19 14c.4 2.300 1.200 3.100 3.500 3.500-2.300.4-3.100 1.200-3.500 3.500-.4-2.300-1.200-3.100-3.500-3.500 2.300-.4 3.100-1.200 3.500-3.500z"/></svg>'};
const rarBadge=(e,cls)=>{const t=RAR[e.i];return t&&RGEM[t]?'<span class="badge rar r-'+t.toLowerCase()+' '+(cls||'')+'" title="Rarity">'+RGEM[t]+esc(t)+'</span>':''};
const ribbon=n=>n?'<span class="ribbon">★ '+esc(n.badge||'Favourite')+'</span>':'';
const realName=(n,e,id)=>n?'<div class="real" id="'+id+'"><small>Real name</small>'+esc(e.c)+'</div>':'';
const photoBox=(src,lazy,cls,extra)=>src?'<div class="photo'+(cls?' '+cls:'')+'"'+(/\bfit\b/.test(cls||'')?' style="--bg:url('+src+')"':'')+'>'+(extra||'')+'<img '+(lazy?'loading="lazy" ':'')+'src="'+src+'" alt="" onerror="this.parentNode.classList.add(\'none\');this.remove()"></div>':'<div class="photo none">'+(extra||'')+'</div>';
const hookFor=e=>{if(e.i in HK)return HK[e.i];try{return Hook.pick(e,dx(e))}catch(_){return ''}}; // hooks.json first, same rules in the app when it is missing
const cardsFor=id=>{const c=CARDS&&CARDS[id];return Array.isArray(c)?c.filter(x=>typeof x==='string'&&x.trim()):[]};
const UNITS=[[/\bcentimet(?:er|re)s?\b/g,'cm'],[/\bmillimet(?:er|re)s?\b/g,'mm'],[/\bkilomet(?:er|re)s?\b/g,'km'],[/\bmet(?:er|re)s?\b/g,'m'],[/\bkilograms?\b/g,'kg'],[/\bgrams?\b/g,'g'],[/\btonnes?\b/g,'t']];
const units=s=>UNITS.reduce((t,[a,b])=>t.replace(a,b),String(s||''));
const sizeSplit=s=>{const t=units(s),m=t.match(/^(.*?\d\s*(?:mm|cm|m|km|kg|g|t))\s+([a-z][a-z \-]+)$/i);return m?[m[1],m[2]]:[t,'']};
const dietLine=d=>[d.diet,d.dietTxt].filter(Boolean).join(': ');

// ---------- Seen: {id: ISO time} under one localStorage key. No photos, nothing leaves the device. ----------
const SEENKEY='ankhway.seen';
const seenAll=()=>{try{const o=JSON.parse(localStorage.getItem(SEENKEY)||'{}');return o&&typeof o==='object'&&!Array.isArray(o)?o:{}}catch(_){return {}}};
const seenAt=id=>{const t=seenAll()[id],d=t?new Date(t):null;return d&&!isNaN(d)?d:null};
const setSeen=(id,on)=>{const o=seenAll();if(on)o[id]=new Date().toISOString();else delete o[id];try{localStorage.setItem(SEENKEY,JSON.stringify(o));return true}catch(_){return false}};
const dShort=d=>d.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
const dLong=d=>d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}).replace(',','');
const EYE='<svg class="eye" viewBox="0 0 36 36"><path d="M2 18c4-7.5 9.500-11 16-11s12 3.500 16 11c-4 7.500-9.500 11-16 11S6 25.500 2 18z"/><circle cx="18" cy="18" r="5.2"/></svg>';
const TICK='<svg class="tick" viewBox="0 0 36 36"><path d="M6 19l8 8L30 9"/></svg>';
let cur=null;            // the photo being worked on: {img,photo,top,id,say}. Memory only.
let openId=null, openFrom='reveal'; // the animal that is open (menu shows Field data / Article)
let seq=0;
let here={name:'spot',render:()=>viewSpot()}, ret={find:null,pack:null,seen:null}; // where we are, and where Back from Find or Pack returns to
const findSt={q:'',scroll:0};
function paint(name,html,place){
  closeOverlay();
  view.dataset.screen=name;view.innerHTML=html;
  document.body.classList.toggle('home',name==='spot');document.body.classList.toggle('scan',name==='identifying');
  if(place)here=place;
}

// ---------- camera ----------
// One camera stream for the whole app session. iPadOS wants permission again every time a Home Screen app
// requests the camera, so the stream is requested once and kept: leaving Spot only drops the <video>, never the tracks.
// It is requested again only if there is no stream or iPadOS has ended it, and only when Spot is on screen.
let stream=null, camP=null, camErr=false;
const CAMKEY='ankhway-cam';
const camDenied=()=>{try{return localStorage.getItem(CAMKEY)==='denied'}catch(_){return false}};
const setDenied=on=>{try{if(on)localStorage.setItem(CAMKEY,'denied');else localStorage.removeItem(CAMKEY)}catch(_){}};
const camLive=()=>!!stream&&stream.getVideoTracks().some(t=>t.readyState==='live');
function camOff(){camErr=true;const f=$('#finder');if(f){f.classList.remove('live');f.classList.add('off')}const t=$('#vtag');if(t)t.textContent='CAMERA OFF'}
function startCam(){
  if(camLive())return Promise.resolve(stream);
  if(camP)return camP;
  if(camDenied())return Promise.reject(new Error('camera refused earlier')); // no new request until "Try the live camera again"
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return Promise.reject(new Error('no camera'));
  stream=null;
  camP=navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}}})
    .then(s=>{stream=s;camP=null;
      s.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>{if(stream===s&&!camLive()){stream=null;if($('#cam'))camOff()}})); // SPOT IT then uses the iPad camera; the next visit to Spot requests it once
      return s},e=>{camP=null;stream=null;if(e&&(e.name==='NotAllowedError'||e.name==='SecurityError'))setDenied(true);throw e});
  return camP;
}
// coming back to the app: carry on with the same stream. Request it again only if it has ended and Spot is showing.
document.addEventListener('visibilitychange',()=>{if(document.hidden||!$('#cam'))return;if(camLive()){const v=$('#cam');if(v.srcObject!==stream)v.srcObject=stream;v.play().catch(()=>{})}else if(!camErr)attachCam()});
function attachCam(){
  startCam().then(s=>{camErr=false;const v=$('#cam');if(!v)return;if(v.srcObject!==s)v.srcObject=s;v.play().catch(()=>{});const f=$('#finder');if(f){f.classList.remove('off');f.classList.add('live')}const t=$('#vtag');if(t)t.textContent='LIVE CAMERA'},
    ()=>camOff());
}
// two hidden inputs: #file opens the photo library, #snap opens the iPad's own camera (no permission question, full-size photo)
const fileEl=$('#file'), snapEl=$('#snap');
function pickFile(capture){(capture&&snapEl?snapEl:fileEl).click()}
if(snapEl)snapEl.onchange=ev=>fileEl.onchange(ev);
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
  if(lensState==='stuck')return ['The lens did not finish waking the last two times. Tap SPOT IT to try again, or open Pack, then Trouble?, and pick the Light lens.','Open Pack'];
  if(packState&&packState.missing>0)return [navigator.onLine===false?'No signal, and the offline pack is not finished. Open Pack when you are on wifi.':'Not packed for offline yet. Open Pack on wifi before you leave.','Open Pack'];
  return null;
}
function paintBanner(){const b=$('#banner');if(!b)return;const t=bannerText();b.hidden=!t;if(t){b.querySelector('p').textContent=t[0]}}
function viewSpot(){
  seq++;cur=null;openId=null;ret={find:null,pack:null,seen:null};
  paint('spot','<div class="banner" id="banner" hidden><p></p><button class="btn" id="bpack">Open Pack</button></div>'+
    '<div class="cam"><div class="view" id="finder"><video id="cam" playsinline muted autoplay></video><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><div class="ret"></div>'+
    '<div class="vtag"><i></i><span id="vtag">LIVE CAMERA</span></div>'+
    '<div class="camoff"><div>The camera is off or not allowed.<br>Use the iPad camera instead: tap below, take the photo, then Use Photo.</div><button class="btn pri" id="choose">iPad camera</button></div></div>'+
    '<div class="side"><div class="ready"><i></i><span id="lenstxt">'+LENSTXT[lensState]+'</span></div><button class="spot" id="spot">SPOT<br>IT</button>'+
    '<div class="col"><button class="btn snapb" id="ipadcam">'+MIC.cam+'iPad camera</button><button class="link" id="photos">From Photos</button><div class="sub" id="spotmsg" hidden></div>'+
    '<div class="mini"><button class="btn" id="tofind">⌕ Find</button><button class="btn" id="topack">▤ Pack</button></div></div></div></div>',
    {name:'spot',render:()=>viewSpot()});
  const v=$('#cam');v.muted=true;v.setAttribute('playsinline','');
  if(camErr)$('#finder').classList.add('off');
  attachCam();paintBanner();
  $('#spot').onclick=()=>{const v=$('#cam');if(camLive()&&v&&v.videoWidth)identify(v);else pickFile(true)};
  $('#choose').onclick=$('#ipadcam').onclick=()=>pickFile(true);
  $('#photos').onclick=()=>pickFile(false);
  $('#tofind').onclick=()=>goSide('find');$('#topack').onclick=()=>goSide('pack');$('#bpack').onclick=()=>goSide('pack');
}
// ---------- 02 Identifying. One tap: freeze the frame, think, then reveal or "Which one?" ----------
async function identify(src){
  const my=++seq,t0=performance.now();
  const w=src.videoWidth||src.naturalWidth||src.width,h=src.videoHeight||src.naturalHeight||src.height;
  const k=Math.min(1,1280/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
  const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(src,0,0,c.width,c.height);
  const k2=Math.min(1,900/c.width),sm=document.createElement('canvas');sm.width=Math.round(c.width*k2);sm.height=Math.round(c.height*k2);sm.getContext('2d').drawImage(c,0,0,sm.width,sm.height);
  cur={img:c,photo:sm.toDataURL('image/jpeg',.8),top:null,id:null,say:null}; // kept in memory only, gone on the next spot
  openId=null;ret={find:null,pack:null,seen:null};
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
  const d=dx(e),n=nk(id);
  paint('reveal','<div class="upper"><div class="pcol">'+photoBox(cur.photo||thumbSrc(e),false,n?(cur.photo?'fav':'fav fit'):'',ribbon(n))+'<div class="no">'+num(e)+(seenAt(id)?'<span class="seenchip" id="rseen">'+TICK+'Seen</span>':'')+'</div></div>'+
    '<div class="info" id="info"><h1 id="rname">'+esc(n?n.nick:e.c)+'</h1>'+realName(n,e,'rreal')+'<div class="latin">'+esc(e.s)+'</div><div class="badges">'+typeBadge(e)+stBadge(d.status)+rarBadge(e)+'</div>'+revealRows(e)+'</div></div>'+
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

// ---------- 05/06 Entry: Field data, Article ----------
const TABS=[['data','Field data'],['art','Article']];
let entryTab='data';
function fitEntry(){fit($('#ename'),17,(el,px)=>el.scrollHeight>px*1.1*3+2||el.scrollWidth>el.clientWidth+1,1)}
function entryBack(){if(openFrom==='seen')viewSeen();else if(openFrom==='find')viewFind();else if(cur&&cur.id)reveal(cur.id,false);else viewSpot()}
function openEntry(id,o){
  id=+id;const e=byId[id];if(!e)return;
  o=o||{};seq++;
  if(o.from)openFrom=o.from;
  openId=id;entryTab=o.tab==='art'?'art':'data';
  const d=dx(e),mine=cur&&cur.id===id&&cur.photo,n=nk(id),sa=seenAt(id);
  const seenB=sa?'<span class="pill on" id="seenbar">'+TICK+'<span class="pt">Seen '+dShort(sa)+'</span></span><button class="link undo" id="unseen">undo</button>':'<button class="btn pill" id="seen">＋ Seen</button>';
  const stamp=sa?'<span class="stamp">'+TICK+'Seen</span>':'';
  paint('entry','<div class="strip estrip"><button class="btn" id="back">◀ Back</button>'+TABS.map(t=>'<button class="btn tab '+(t[0]===entryTab?'on':'')+'" data-tab="'+t[0]+'">'+t[1]+'</button>').join('')+seenB+'<span class="r">'+num(e)+'</span></div>'+
    '<div class="entry"><div class="left">'+photoBox(mine||thumbSrc(e),false,n?'fav':'',ribbon(n)+stamp)+'<h2 id="ename">'+esc(n?n.nick:e.c)+'</h2>'+realName(n,e,'ereal')+'<div class="latin">'+esc(e.s)+'</div><div class="badges">'+typeBadge(e)+stBadge(d.status)+rarBadge(e)+'</div>'+
    (n&&n.credit&&!mine?'<div class="attr credit" id="ecredit">'+esc(n.credit)+'</div>':'')+
    '<div class="back2">◀ Back returns to '+(openFrom==='find'?'Find':openFrom==='seen'?'Seen':'the reveal')+'.<br>New animal: Camera button, top right.</div></div>'+
    '<div class="box page scroll" id="page"></div></div>',
    {name:'entry',render:()=>openEntry(id,{tab:entryTab})});
  view.dataset.id=id;view.dataset.tab=entryTab;
  fitEntry();
  $('#back').onclick=entryBack;
  const mark=on=>{const ok=setSeen(id,on);openEntry(id,{tab:entryTab});if(!ok)seenFull()};
  if($('#seen'))$('#seen').onclick=()=>mark(true);
  if($('#unseen'))$('#unseen').onclick=()=>mark(false);
  view.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{if(b.dataset.tab!==entryTab)openEntry(id,{tab:b.dataset.tab})});
  ({data:tabData,art:tabArticle})[entryTab](e);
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
const SIDE={find:1,pack:1,seen:1};
function goSide(name,focus){
  closeOverlay();
  if(here.name!==name){
    const returning=SIDE[here.name]&&ret[here.name]&&ret[here.name].name===name; // going back the way we came: keep the older way out
    const child=(name==='find'||name==='seen')&&here.name==='entry'&&openFrom===name;           // an entry opened from Find is not where Find came from
    if(!returning&&!child)ret[name]=here;
  }
  if(name==='find')viewFind(focus);else if(name==='seen')viewSeen();else viewPack();
}
function sideBack(name){const p=ret[name];ret[name]=null;if(p&&p.name!==name)p.render();else viewSpot()}

// ---------- 09 Find ----------
const norm=s=>String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
let FINDIX=null;
// ---------- Filters (v10): chip rows on Find and on the Seen list. All in the browser, nothing is fetched. ----------
const mkF=sort=>({rar:new Set,type:new Set,status:new Set,diet:new Set,quick:new Set,seen:'',sort,def:sort,more:false});
const FS={find:mkF('az'),seen:mkF('recent')};
const BIG5=new Set([43694,43350,43348,42405,41963,41964]);
const FSTAT={'Least Concern':'LC','Near Threatened':'NT','Vulnerable':'VU','Endangered':'EN','Critically Endangered':'CR'};
const FSTATN={LC:'Least Concern',NT:'Near Threatened',VU:'Vulnerable',EN:'Endangered',CR:'Critically Endangered'};
const FDIET={Predator:'Carnivore',Carnivore:'Carnivore',Insectivore:'Carnivore',Scavenger:'Carnivore',Herbivore:'Herbivore',Grazer:'Herbivore',Browser:'Herbivore',Granivore:'Herbivore',Frugivore:'Herbivore','Nectar feeder':'Herbivore',Omnivore:'Omnivore'};
const FDIETS=['Carnivore','Herbivore','Omnivore'];
const FGROUPS=[['Mammalia','Mammal'],['Aves','Bird'],['Reptilia','Reptile'],['Amphibia','Amphibian'],['Insecta','Insect'],['Arachnida','Spider'],['Plantae','Plant']];
const FTIERS=['Common','Uncommon','Rare','Epic','Legendary','Mythical'],FRORD={Mythical:0,Legendary:1,Epic:2,Rare:3,Uncommon:4,Common:5};
const FSORTS=[['az','A–Z'],['rar','Rarity'],['recent','Recently seen']];
const FSETS={rar:FTIERS,type:FGROUPS.map(g=>g[0]),status:Object.keys(FSTATN),diet:FDIETS,quick:['big5','fav']};
// remembered for this session only (sessionStorage), Find and Seen apart. Never touches the seen data.
const FKEY='ankhway.filters';
const fSave=()=>{try{const o={};for(const w in FS){const f=FS[w];o[w]={seen:f.seen,sort:f.sort,more:f.more};for(const k in FSETS)o[w][k]=[...f[k]]}sessionStorage.setItem(FKEY,JSON.stringify(o))}catch(_){}};
try{const o=JSON.parse(sessionStorage.getItem(FKEY)||'null');
  if(o&&typeof o==='object')for(const w in FS){const v=o[w],f=FS[w];if(!v||typeof v!=='object')continue;
    for(const k in FSETS)if(Array.isArray(v[k]))v[k].forEach(x=>{if(FSETS[k].includes(x))f[k].add(x)});
    if(w==='find'&&(v.seen==='seen'||v.seen==='not'))f.seen=v.seen;
    if(FSORTS.some(x=>x[0]===v.sort))f.sort=v.sort;
    f.more=!!v.more}
}catch(_){}
const fCount=f=>f.rar.size+f.type.size+f.status.size+f.diet.size+f.quick.size+(f.seen?1:0);
const fPass=(f,e,all)=>{
  if(f.rar.size&&!f.rar.has(RAR[e.i]))return false;
  if(f.type.size&&!f.type.has(e.g))return false;
  if(f.seen&&(f.seen==='seen')!==!!all[e.i])return false;
  if(f.status.size||f.diet.size){const d=dx(e);
    if(f.status.size&&!f.status.has(FSTAT[d.status]))return false;
    if(f.diet.size&&!f.diet.has(FDIET[d.diet]))return false}
  if(f.quick.size&&!((f.quick.has('big5')&&BIG5.has(e.i))||(f.quick.has('fav')&&nk(e.i))))return false;
  return true};
let FAZ=null; // place of every species in A–Z order (nickname first when it has one), worked out once
const fAz=()=>{if(!FAZ){FAZ={};const col=new Intl.Collator('en-GB'),nm=e=>{const n=nk(e.i);return n?n.nick:e.c};E.slice().sort((a,b)=>col.compare(nm(a),nm(b))).forEach((e,i)=>FAZ[e.i]=i)}return FAZ};
const fCmp=(f,all)=>{const z=fAz(),az=(a,b)=>z[a.i]-z[b.i],t=e=>{const d=all[e.i]?+new Date(all[e.i]):0;return isNaN(d)?0:d};
  if(f.sort==='rar')return (a,b)=>(FRORD[RAR[a.i]]??9)-(FRORD[RAR[b.i]]??9)||az(a,b);
  if(f.sort==='recent')return (a,b)=>t(b)-t(a)||az(a,b);
  return az};
const fNoun=(n,rows)=>n.toLocaleString('en-GB')+' '+(rows.some(e=>e.g==='Plantae')?'species':n===1?'animal':'animals');
const fChip=(f,g,v,label,cls,inner)=>{const on=g==='seen'?f.seen===v:g==='sort'?f.sort===v:f[g].has(v);
  return '<button class="fchip badge '+cls+(on?' on':'')+'" data-g="'+g+'" data-v="'+v+'" aria-pressed="'+on+'">'+(inner||'')+'<span>'+label+'</span></button>'};
const fGrp={
  quick:f=>fChip(f,'quick','big5','Big Five','q','<i class="gl">★</i>')+fChip(f,'quick','fav','Fan favourites','q','<i class="gl">♥</i>'),
  rar:f=>FTIERS.map(t=>fChip(f,'rar',t,t,'rar r-'+t.toLowerCase(),RGEM[t])).join(''),
  type:f=>FGROUPS.map(g=>fChip(f,'type',g[0],g[1],'g-'+g[0],ICON[g[0]]||'')).join(''),
  seen:f=>fChip(f,'seen','seen','Seen','q',TICK)+fChip(f,'seen','not','Not seen','q'),
  status:f=>Object.keys(FSTATN).map(s=>fChip(f,'status',s,s,'st s-'+s.toLowerCase())).join(''),
  diet:f=>FDIETS.map(d=>fChip(f,'diet',d,d,'q')).join(''),
  sort:f=>FSORTS.map(s=>fChip(f,'sort',s[0],s[1],'q radio')).join('')};
const fSummary=f=>[...['big5','fav'].filter(q=>f.quick.has(q)).map(q=>q==='big5'?'Big Five':'Fan favourites'),...FTIERS.filter(t=>f.rar.has(t)),...FGROUPS.filter(g=>f.type.has(g[0])).map(g=>g[1]),...(f.seen?[f.seen==='seen'?'Seen':'Not seen']:[]),...FSETS.status.filter(x=>f.status.has(x)),...FDIETS.filter(x=>f.diet.has(x))].join(' · ');
const fClear=f=>{for(const k in FSETS)f[k].clear();f.seen='';f.sort=f.def};
function fControls(where,n,rows){
  const f=FS[where],c=fCount(f),hid=f.status.size+f.diet.size+(where==='find'?(f.seen?1:0)+(f.sort!==f.def?1:0):f.rar.size+f.quick.size);
  const more='<button class="fchip badge q morec'+(f.more||hid?' on':'')+'" data-g="more" id="fmorebtn" aria-expanded="'+f.more+'"><span>More'+(hid?' · '+hid:'')+'</span><i class="gl">'+(f.more?'▴':'▾')+'</i></button>';
  const L=t=>'<span class="lbl fl">'+t+'</span>';
  const r=(k,h)=>'<div class="frow" data-keep="'+k+'">'+h+'</div>';
  const html=where==='find'
    ?r('q',fGrp.quick(f)+more)+r('r',fGrp.rar(f))+r('t',fGrp.type(f))+(f.more?'<div class="fmore" id="fmore">'+r('s',L('Seen')+fGrp.seen(f)+L('Sort')+fGrp.sort(f))+r('c',L('Status')+fGrp.status(f)+L('Diet')+fGrp.diet(f))+'</div>':'')
    :r('s',L('Sort')+fGrp.sort(f)+more)+r('t',fGrp.type(f))+(f.more?'<div class="fmore" id="fmore">'+r('r',fGrp.rar(f))+r('c',fGrp.quick(f)+L('Status')+fGrp.status(f)+L('Diet')+fGrp.diet(f))+'</div>':'');
  return '<div class="frows">'+html+'</div><div class="fbar"><b id="fn">'+fNoun(n,rows)+'</b><span class="fsum" id="fsum">'+esc(fSummary(f))+'</span>'+(c||f.sort!==f.def?'<button class="link" id="fclear">Clear all</button>':'')+'</div>';
}
// draws the chip rows into #fctl and wires them; again() redraws the list. The rows keep their sideways scroll.
function fDraw(where,n,rows,again){
  const f=FS[where],box=$('#fctl'),keep={};if(!box)return;
  box.querySelectorAll('[data-keep]').forEach(el=>keep[el.dataset.keep]=el.scrollLeft);
  box.innerHTML=fControls(where,n,rows);
  box.querySelectorAll('[data-keep]').forEach(el=>{if(keep[el.dataset.keep])el.scrollLeft=keep[el.dataset.keep]});
  box.querySelectorAll('.fchip').forEach(b=>b.onclick=()=>{const g=b.dataset.g,v=b.dataset.v;
    if(g==='more')f.more=!f.more;else if(g==='seen')f.seen=f.seen===v?'':v;else if(g==='sort')f.sort=v;else if(f[g].has(v))f[g].delete(v);else f[g].add(v);
    fSave();again(g==='more')});
  const c=$('#fclear');if(c)c.onclick=()=>{fClear(f);fSave();again(false)};
}

function viewFind(focus){
  seq++;
  if(!FINDIX)FINDIX=E.map(e=>{const n=nk(e.i);return [(n?norm(n.nick)+' ':'')+norm(e.c),norm(e.s),e]}); // nicknames are searchable too
  paint('find','<div class="strip"><button class="btn" id="back">◀ Back</button><span class="ttl">FIND</span><span class="r note" id="cnt">'+E.length.toLocaleString('en-GB')+' species</span></div>'+
    '<div class="qrow findin"><label class="field">⌕<input type="search" id="q" placeholder="kudu, roller, baobab…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label><button class="btn" id="clear">✕ Clear</button></div>'+
    '<div class="fctl" id="fctl"></div><div class="results scroll" id="list"></div>',
    {name:'find',render:()=>viewFind()});
  const q=$('#q'),list=$('#list'),f=FS.find;
  // the filters and the typed text work together; keep=true leaves the list where it was scrolled
  const run=keep=>{
    const s=norm(q.value.trim()),all=seenAll(),cmp=fCmp(f,all);findSt.q=q.value;
    let r=FINDIX.filter(x=>(!s||x[0].includes(s)||x[1].includes(s))&&fPass(f,x[2],all)).sort((a,b)=>cmp(a[2],b[2]));
    if(s&&f.sort==='az'){ // A–Z, but names that start with what was typed come first
      const rank=x=>x[0].startsWith(s)?0:(' '+x[0]).includes(' '+s)?1:x[0].includes(s)?2:3;
      r=r.map((x,i)=>[rank(x),i,x]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(x=>x[2])}
    const rows=r.map(x=>x[2]),MAX=80;
    fDraw('find',rows.length,rows,run);
    list.innerHTML=rows.length?rows.slice(0,MAX).map(e=>{const n=nk(e.i);return '<button class="res" data-id="'+e.i+'">'+photoBox(thumbSrc(e),true,n?'fav':'',ribbon(n))+'<div class="t"><h2>'+esc(n?n.nick:e.c)+'</h2>'+realName(n,e,'')+'<div class="latin">'+esc(e.s)+'</div><div class="badges sm">'+typeBadge(e,'sm')+rarBadge(e,'sm')+'</div></div><span class="n">'+num(e)+(all[e.i]?'<span class="when">'+TICK+'Seen</span>':'')+'</span></button>'}).join('')+
      (rows.length>MAX?'<p class="note more">'+(rows.length-MAX).toLocaleString('en-GB')+' more. Type or filter to narrow it down.</p>':'')
      :'<p class="note more" id="nores">'+(q.value.trim()?'Nothing matches “'+esc(q.value.trim())+'”'+(fCount(f)?' with these filters. Try fewer filters.':'. Try part of the name, or the Latin name.'):'Nothing matches. Try fewer filters.')+'</p>';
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

// ---------- Seen list ----------
function seenFull(){let el=$('#seentoast');if(!el){el=document.createElement('div');el.id='seentoast';el.className='seentoast';el.setAttribute('role','status');$('#screen').appendChild(el)}el.textContent='Could not save: this iPad\'s storage is full.';clearTimeout(seenFull.t);seenFull.t=setTimeout(()=>el.remove(),3500)}
const TIERS=['Mythical','Legendary','Epic','Rare','Uncommon','Common'];
function viewSeen(){
  seq++;
  const f=FS.seen,all=seenAll(),allRows=Object.keys(all).map(k=>[byId[k],new Date(all[k])]).filter(x=>x[0]&&!isNaN(x[1]));
  const cnt={};TIERS.forEach(t=>cnt[t]=0);allRows.forEach(x=>{const t=RAR[x[0].i];if(t in cnt)cnt[t]++});
  const when={};allRows.forEach(x=>when[x[0].i]=x[1]);
  const today=new Date().toDateString(),pct=E.length?100*allRows.length/E.length:0;
  paint('seen','<div class="strip"><button class="btn" id="back">◀ Back</button><span class="ttl">SEEN</span><span class="r note">Saved on this iPad</span></div>'+
    '<div class="seenhead"><div class="prog"><b>'+allRows.length+'</b> of '+E.length.toLocaleString('en-GB')+' seen<span>'+(pct<1?pct.toFixed(1):Math.round(pct))+'%</span></div><div class="bar slim"><i style="width:'+Math.max(pct,1.2)+'%"></i></div>'+
    '<div class="tiers">'+TIERS.map(t=>'<span class="badge sm rar r-'+t.toLowerCase()+(cnt[t]?'':' zero')+'">'+RGEM[t]+esc(t)+'<b>'+cnt[t]+'</b></span>').join('')+'</div></div>'+
    '<div class="fctl" id="fctl"></div><div class="results scroll" id="list"></div>',
    {name:'seen',render:()=>viewSeen()});
  const list=$('#list');
  const run=keep=>{
    if(!allRows.length){list.innerHTML='<div class="seenempty" id="seenempty"><p class="note">Nothing seen yet. Spot an animal, then tap ＋ Seen on its page.</p><button class="btn pri" id="seenspot">Spot an animal</button></div>';$('#seenspot').onclick=()=>viewSpot();return}
    const cmp=fCmp(f,all),es=allRows.map(x=>x[0]).filter(e=>fPass(f,e,all)).sort(cmp),rows=es.map(e=>[e,when[e.i]]),groups=[];
    if(f.sort==='recent')rows.forEach(x=>{const k=x[1].toDateString();let g=groups[groups.length-1];if(!g||g.k!==k)groups.push(g={k,d:x[1],r:[]});g.r.push(x)});else groups.push({k:'',r:rows});
    fDraw('seen',rows.length,es,run);
    list.innerHTML=rows.length?groups.map(g=>(g.k?'<div class="mdiv day"><span>'+(g.k===today?'Today · ':'')+dLong(g.d)+'</span><em>'+g.r.length+'</em></div>':'')+g.r.map(x=>{const e=x[0],n=nk(e.i);
      return '<button class="res" data-id="'+e.i+'">'+photoBox(thumbSrc(e),true,n?'fav':'',ribbon(n))+'<div class="t"><h2>'+esc(n?n.nick:e.c)+'</h2>'+realName(n,e,'')+'<div class="latin">'+esc(e.s)+'</div><div class="badges sm">'+typeBadge(e,'sm')+rarBadge(e,'sm')+'</div></div><span class="n">'+num(e)+'<span class="when">'+TICK+(f.sort==='recent'?x[1].toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):dShort(x[1]))+'</span></span></button>'}).join('')).join('')
      :'<p class="note more" id="nores">Nothing seen matches. Try fewer filters.</p>';
    if(!keep)list.scrollTop=0;
    list.querySelectorAll('.res').forEach(b=>b.onclick=()=>openEntry(+b.dataset.id,{tab:'data',from:'seen'}));
  };
  run(true);
  $('#back').onclick=()=>sideBack('seen');
}

// ---------- 10 Pack: everything for offline ----------
const APPFILES=['./','index.html','style.css','app.js','hook.js','manifest.webmanifest','favicon.png','icon-180.png','icon-192.png','icon-512.png','icon-512-maskable.png','fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/Ankhway_02_white.svg'];
const ORTFILES=['ort/ort.wasm.min.js','ort/ort-wasm-simd-threaded.wasm','ort/ort-wasm-simd-threaded.mjs'];
const SMALL=/data\/(hooks|dex|entries|cards|nicknames)\.json$|data\/wiki\/index\.json$|model\/manifest\.json$/; // small data is refreshed by every download
const inShell=f=>APPFILES.includes(f)||SMALL.test(f);
const pathOf=f=>new URL(f,location.href).pathname;
async function packGroups(){
  const m=cfg().model;let man=null,shards=null;
  try{man=await manifest()}catch(_){}
  try{shards=(await wikiIndex()).shards}catch(_){}
  const nArt=WIX&&shards?Object.keys((await WIX).map).length:0;
  return [
    {k:'lens',name:'Lens model',sub:'Names what the camera sees',files:[...ORTFILES,'model/manifest.json',`model/${m}_text.bin`,`model/${m}_refs.bin`,...(man&&man[m]?man[m].map(x=>'model/'+x.f):[`model/${m}_int8.onnx.p0`])]},
    {k:'data',name:'Species data',sub:E.length.toLocaleString('en-GB')+' species: size, weight, area, diet, status',files:['data/entries.json','data/dex.json','data/hooks.json','data/nicknames.json','data/rarity.json']},
    {k:'wiki',name:(nArt?nArt.toLocaleString('en-GB')+' ':'')+'Wikipedia articles',sub:'The full article for each animal',files:['data/wiki/index.json',...(shards?shards.map(f=>'data/wiki/'+f):['data/wiki/000.json'])]},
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
    '<h3>Camera</h3><p class="note" id="camnote" style="font-size:17px">'+(camLive()?'The live camera is on.':camDenied()?'The live camera was refused, so the app leaves it alone. SPOT IT opens the iPad camera instead.':'The live camera is off. SPOT IT opens the iPad camera instead.')+'</p><div class="rowb"><button class="btn" id="camretry">Try the live camera again</button></div>'+
    '<h3>Storage</h3><pre id="stor">'+esc(lines.filter(Boolean).join('\n'))+'</pre></div></div>';
  overlay.classList.add('on');
  $('#dim').onclick=$('#mclose').onclick=closeOverlay;
  $('#rld').onclick=()=>location.reload();
  $('#camretry').onclick=()=>{setDenied(false);camErr=false;closeOverlay();viewSpot()};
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
    '<button class="mi" data-go="seen">'+MIC.seen+'Seen<small>animals you have seen</small>'+((n=>n?'<b class="cnt" id="seencnt">'+n+'</b>':'')(Object.keys(seenAll()).filter(k=>byId[k]).length))+'</button>'+
    '<button class="mi" data-go="pack">'+MIC.pack+'Pack<small>offline download</small></button>'+
    (e?'<div class="mdiv"><span>This animal · '+esc(e.c)+'</span></div>'+
      '<button class="mi sub" data-go="data">'+MIC.data+'Field data</button><button class="mi sub" data-go="art">'+MIC.art+'Article</button>':'')+'</div>';
  overlay.classList.add('on');document.body.classList.add('menuopen');
  $('#dim').onclick=$('#mclose').onclick=closeOverlay;
  overlay.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{
    const g=b.dataset.go;closeOverlay();
    if(g==='spot')viewSpot();else if(g==='find'||g==='pack'||g==='seen')goSide(g);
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
    const [a,b,h,nn,rr]=await Promise.all([j('data/entries.json'),j('data/dex.json',{}),j('data/hooks.json',{}),j('data/nicknames.json',{}),j('data/rarity.json',{})]);RAR=(rr&&rr.r)||{};
    E=a;DX=b;HK=h;NK=nn&&typeof nn==='object'?nn:{};byId={};E.forEach(e=>byId[e.i]=e);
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
    if(st.groups[0].missing.length)setLens('unpacked');
    else if(lensTries()>=2){setLens('stuck');paintBanner()}
    else warm();
  }catch(_){setLens('unpacked')}
}
// used by the tests and for checking any entry by number from the console; changes nothing by itself
window.__ankhway={version:VERSION,entry:(id,tab)=>openEntry(+id,{tab:tab||'data',from:'find'}),show:id=>{cur={img:null,photo:null,top:[],id:null,say:null};reveal(+id,false)},which:ids=>{cur={img:null,photo:null,top:ids.map(i=>({id:+i,p:.3})),id:null,say:null};which(cur.top.slice(0,3),null)},say:(i,all)=>{if(cur){cur.say={i:i||0,all:!!all};here.render()}},ids:()=>E.map(e=>e.i),perf:PERF};
addEventListener('online',()=>paintBanner());addEventListener('offline',()=>paintBanner());
boot();
