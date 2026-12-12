// Ankhdex service worker v3 (field journal). Shell files live in a versioned cache; big downloads stay in almanac-v1 so nobody re-downloads the model.
const SHELL='ankhdex-shell-v3', DATA='almanac-v1';
const FILES=['./','index.html','style.css','app.js','manifest.webmanifest','icon-180.png','fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/Ankhway_02_black.svg','brand/reishi.png','brand/royal-sun.png','ort/ort.wasm.min.js','ort/ort-wasm-simd-threaded.wasm','ort/ort-wasm-simd-threaded.mjs','data/entries.json','data/dex.json','model/manifest.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('ankhdex-shell-')&&k!==SHELL).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
const isShell=u=>(/\.(html|js|css|webmanifest)$/.test(u.pathname)&&!u.pathname.includes('/ort/'))||u.pathname.endsWith('/')||u.pathname.endsWith('/data/dex.json');
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  if(isShell(u)){ // network first so updates arrive; versioned shell cache first when offline (never the stale copy in almanac-v1)
    e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open(SHELL).then(ch=>ch.put(e.request,c))}return r})
      .catch(()=>caches.open(SHELL).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||caches.match(e.request,{ignoreSearch:true}))));
  } else e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)));
});
