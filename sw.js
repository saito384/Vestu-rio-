const V='rota-v28';
const CORE=['./','index.html','app.js','app-v28-h1.js','app-v28-h2.js','app-v28-h3.js','app-v26-2c.js','app-v28-t1.js','app-v28-t2.js','app-v28-t3.js','impressora.js','manifest.webmanifest','estoque.json','icon-192.png','icon-512.png',
'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css','https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.allSettled(CORE.map(u=>c.add(u)))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!=='tiles').map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  if(u.hostname.endsWith('tile.openstreetmap.org')){
    e.respondWith(caches.open('tiles').then(c=>c.match(e.request).then(r=>r||fetch(e.request).then(n=>{c.put(e.request,n.clone());return n}).catch(()=>r))));return;
  }
  // app: rede primeiro (pega atualizações), cache se offline
  e.respondWith(fetch(e.request,u.origin===location.origin?{cache:'no-cache'}:{}).then(n=>{const cp=n.clone();caches.open(V).then(c=>c.put(e.request,cp));return n}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
});
