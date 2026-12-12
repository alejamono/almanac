const FILES=['./','index.html','style.css','app.js','manifest.webmanifest','icon-180.png','fonts/TimesNow-Light.woff2','fonts/TimesNow-SemiBold.woff2','brand/Ankhway_03_white.svg','brand/reishi.png','brand/royal-sun.png','ort/ort.wasm.min.js','ort/ort-wasm-simd-threaded.wasm','ort/ort-wasm-simd-threaded.mjs','data/entries.json','model/manifest.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open('almanac-v1').then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
const shell=u=>/\.(html|js|css|webmanifest)$/.test(u.pathname)&&!u.pathname.includes('/ort/')||u.pathname.endsWith('/');
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  if(shell(u)){ // network first when online so updates arrive, cache when offline
    e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open('almanac-v1').then(ch=>ch.put(e.request,c));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
  } else e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)));
});
