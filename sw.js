/* Presentes — abre sem internet com a última versão guardada; vai buscar a nova quando há rede. */
var CACHE='presentes-v7';
var ASSETS=['./','./index.html','./app.js?v=7','./supabase.js?v=2.120.0','./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png'];
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){return c.addAll(ASSETS)}).then(function(){return self.skipWaiting()}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){return k!==CACHE}).map(function(k){return caches.delete(k)}));
  }).then(function(){return self.clients.claim()}));
});
function cached(req){
  return caches.match(req,{ignoreSearch:true}).then(function(m){
    if(m) return m;
    if(req.mode==='navigate') return caches.match('./index.html').then(function(x){return x||caches.match('./')});
    return undefined;
  });
}
self.addEventListener('fetch',function(e){
  var req=e.request;
  if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin) return; // a base de dados vai sempre à rede
  e.respondWith(new Promise(function(resolve){
    var settled=false;
    function finish(r){ if(!settled){ settled=true; resolve(r||Response.error()); } }
    var timer=setTimeout(function(){ cached(req).then(function(m){ if(m) finish(m); }); },3000);
    /* pergunta sempre ao servidor se há versão nova, em vez de usar a cópia do navegador */
    (req.mode==='navigate'? fetch(req.url,{cache:'no-cache',credentials:'same-origin'}) : fetch(req,{cache:'no-cache'})).then(function(res){
      clearTimeout(timer);
      if(res&&res.ok){ var cp=res.clone(); caches.open(CACHE).then(function(c){c.put(req,cp)}); }
      finish(res);
    }).catch(function(){ clearTimeout(timer); cached(req).then(finish); });
  }));
});
