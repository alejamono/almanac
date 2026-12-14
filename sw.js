// Ankhway service worker v10.
// SHELL (versioned): the app itself and the small data files. DATA (almanac-v1, never deleted): lens, runtime, photos, articles.
// Everything is answered from the cache first, so the app opens at once with no signal or a bad one;
// shell files are refreshed quietly in the background when there is a connection.
const VERSION='v10', SHELL='ankhdex-shell-v10', DATA='almanac-v1';
const CORE=['./','index.html','style.css','app.js','hook.js'];
const REST=['manifest.webmanifest','favicon.png','icon-180.png','icon-192.png','icon-512.png','icon-512-maskable.png',
  'fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/Ankhway_02_white.svg',
  'data/entries.json','data/dex.json','data/hooks.json','data/cards.json','data/nicknames.json','data/rarity.json','data/fav/42042-ally.jpg','data/fav/42025-ally.jpg','data/wiki/index.json','model/manifest.json'];
const abs=f=>new URL(f,self.registration.scope).href;
const SHELLSET=new Set(CORE.concat(REST).map(abs));
const clean=u=>{const x=new URL(u);x.search='';x.hash='';return x.href};
const isShell=u=>SHELLSET.has(clean(u));
const put=async(cacheName,key,res)=>{try{const c=await caches.open(cacheName);await c.put(key,res)}catch(_){/* storage full: carry on without saving */}};

self.addEventListener('install',e=>{e.waitUntil((async()=>{
  // 1. keep what an older version already saved: the runtime lived in the old shell cache, which is about to be deleted
  try{
    const data=await caches.open(DATA);
    for(const k of await caches.keys()){
      if(!k.startsWith('ankhdex-shell-')||k===SHELL)continue;
      const old=await caches.open(k);
      for(const req of await old.keys()){
        if(!/\/ort\//.test(req.url))continue;
        if(await data.match(req.url))continue;
        const r=await old.match(req);if(r)await data.put(req.url,r);
      }
    }
  }catch(_){}
  // 2. the new shell. Core files must all arrive; the rest are best effort (Pack fills any gap).
  const c=await caches.open(SHELL);
  const get=async f=>{const r=await fetch(new Request(abs(f),{cache:'reload'}));if(!r.ok)throw new Error(f+' '+r.status);await c.put(clean(abs(f)),r)};
  await Promise.all(CORE.map(get));
  await Promise.all(REST.map(f=>get(f).catch(()=>{})));
  await self.skipWaiting();
})())});

self.addEventListener('activate',e=>{e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith('ankhdex-shell-')&&k!==SHELL)await caches.delete(k);
  // old copies of shell files in the data cache would shadow the new ones: remove them, keep the big downloads
  try{const d=await caches.open(DATA);for(const req of await d.keys()){const u=clean(req.url);if(SHELLSET.has(u)||/\.(html|js|css|webmanifest)$/.test(new URL(u).pathname)&&!/\/ort\//.test(u))await d.delete(req)}}catch(_){}
  await self.clients.claim();
})())});

const KEEP=u=>/\/data\/wiki\/[^/]+\.json$|\/data\/thumbs\/|\/ort\//.test(u.pathname); // small things worth keeping when fetched on wifi
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const u=new URL(req.url);
  if(u.origin!==location.origin)return;
  if(isShell(req.url)||req.mode==='navigate'){
    const key=req.mode==='navigate'&&!isShell(req.url)?abs('./'):clean(req.url);
    e.respondWith((async()=>{
      const c=await caches.open(SHELL),hit=await c.match(key);
      if(hit&&self.navigator&&self.navigator.onLine===false)return hit; // no signal: make no request at all
      const net=fetch(new Request(key,{cache:'no-cache'}))
        .then(r=>{if(r&&r.ok&&r.type==='basic'){const copy=r.clone();return put(SHELL,key,copy).then(()=>r)}return r});
      if(hit){e.waitUntil(net.catch(()=>{}));return hit}
      try{return await net}catch(err){const any=await caches.match(req,{ignoreSearch:true});if(any)return any;throw err}
    })());
    return;
  }
  e.respondWith((async()=>{
    const hit=await caches.match(req,{ignoreSearch:true});
    if(hit)return hit;
    const r=await fetch(req);
    if(r&&r.ok&&r.status===200&&KEEP(u))e.waitUntil(put(DATA,req.url,r.clone()));
    return r;
  })());
});
self.addEventListener('message',e=>{if(e.data==='version'&&e.source)e.source.postMessage(VERSION)});
