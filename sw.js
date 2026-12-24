/* MEDA - service worker: aplikasyon enstalab (PWA).
   Paj la toujou chèche sou rezo a anvan (pou nouvo vèsyon yo pase),
   epi kach la sèvi sèlman si rezo a pa reponn. Done/Firebase pa janm nan kach. */
const CACHE='meda-v2.26.13.38';
const SHELL=['./','./index.html','./manifest.json','./logo.png'];
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys()
    .then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return; /* Firebase/API: rezo dirèk, pa gen kach */
  const path=url.pathname;
  const isShell=SHELL.some(s=>path.endsWith(s.replace('./','/')))||path.endsWith('/');
  if(req.mode==='navigate'||path.endsWith('/index.html')||path.endsWith('/')){
    e.respondWith(fetch(req).then(res=>{
      const copy=res.clone();
      caches.open(CACHE).then(c=>c.put('./index.html',copy));
      return res;
    }).catch(()=>caches.match('./index.html',{ignoreSearch:true})));
    return;
  }
  if(isShell){
    e.respondWith(caches.match(req,{ignoreSearch:true}).then(hit=>hit||fetch(req).then(res=>{
      const copy=res.clone();
      caches.open(CACHE).then(c=>c.put(req,copy));
      return res;
    })));
  }
});
