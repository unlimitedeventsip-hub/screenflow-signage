// Screenflow offline-first cache. Keeps last COMPLETE playlist, not a half-
// downloaded update. Persistent cache is subject to the TV WebView's disk quota.
const MEDIA_CACHE='screenflow-media-v24';
const MAX_BYTES=300*1024*1024;
const RETRY_MS=5*60*1000;
// Keep the last completely downloaded playlist until it is replaced or the TV clears app data.

export function createOfflinePlaylist({publicId,getUrl,onStatus=()=>{}}) {
  const key='screenflow:offline:'+publicId;
  let lastKey='',lastAttempt=0,pending=null;
  let status='Pregătire offline…';
  const setStatus=s=>{if(s!==status){status=s;onStatus(s);}};
  const supported=typeof caches!=='undefined'&&typeof fetch==='function';
  const hasWorker=typeof navigator!=='undefined' && 'serviceWorker' in navigator;
  let blobUrls=new Map();
  const mediaPaths=manifest=>{
    const paths=[];
    // Cache the currently selected Smart Mode rather than every unused mode.
    // Keep normal ads as the fallback when a mode has no approved items.
    const mode=String(manifest?.display_mode||'ads');
    const activeMode=(Array.isArray(manifest?.smart_items)?manifest.smart_items:[])
      .filter(x=>x.mode===mode);
    const media=mode!=='ads'&&activeMode.length?activeMode:
      (Array.isArray(manifest?.items)?manifest.items:[]);
    for(const item of media) {
      if(item?.storage_path)paths.push(item.storage_path);
      if(item?.blur_background_path)paths.push(item.blur_background_path);
    }
    if(manifest?.background_audio_enabled) {
      const audio=Array.isArray(manifest.background_track_parts)?manifest.background_track_parts:[];
      if(audio.length)paths.push(...audio);
      else if(manifest.background_track_path)paths.push(manifest.background_track_path);
    }
    return [...new Set(paths.filter(path=>typeof path==='string'))];
  };
  function saved() {
    try {
      const data=JSON.parse(localStorage.getItem(key)||'null');
      if(data?.manifest && Array.isArray(data.manifest.items))return data;
    }catch{}
    return null;
  }
  // Service worker caches HTML and versioned JS/CSS, so the player itself
  // can restart after a network outage, not only continue an open page.
  async function register(){
    if(!hasWorker) {
      setStatus('Offline: browserul nu acceptă service worker');
      return false;
    }
    try{
      await navigator.serviceWorker.register('/sw.js',{scope:'/'});
      return true;
    }catch(e){
      setStatus('Offline: nu pot salva aplicația ('+String(e?.message||'eroare').slice(0,40)+')');
      return false;
    }
  }
  const swReady=register();
  let readyPaths=new Set();
  function validUrl(path){
    const url=getUrl(path),parsed=new URL(url);
    if(parsed.protocol!=='https:'||!parsed.hostname.endsWith('.supabase.co')
      ||!parsed.pathname.includes('/storage/v1/object/public/ads/')) {
      throw new Error('URL media neacceptat pentru stocare offline');
    }
    return url;
  }
  // Only media belonging to a fully-downloaded manifest can use local URLs.
  const previous=saved();
  if(previous)readyPaths=new Set(mediaPaths(previous.manifest).map(path=>{
    try{return validUrl(path);}catch{return '';}
  }).filter(Boolean));

  function mediaUrl(path,forceLocal=false) {
    const upstream=validUrl(path);
    if(blobUrls.has(upstream))return blobUrls.get(upstream);
    // Prefer verified persistent media even during online playback.
    // The local proxy may recover an evicted item only in online mode.
    if(supported&&hasWorker&&navigator.serviceWorker.controller&&readyPaths.has(upstream)){
      return '/offline-media?src='+encodeURIComponent(upstream)+(forceLocal?'':'&online=1');
    }
    return upstream;
  }
  async function warm(manifest, serverOffset=0) {
    if(!supported) {setStatus('Offline indisponibil pe acest TV');return false;}
    const swRegistered=await swReady;
    // CacheStorage also works in some TV browsers without Service Workers.
    // In those environments a running player can use temporary blob: URLs.
    if(!swRegistered)setStatus('Salvare media locală, fără relansare offline garantată');
    const paths=mediaPaths(manifest),fingerprint=JSON.stringify(paths);
    if(pending)return pending;
    if(fingerprint===lastKey && Date.now()-lastAttempt<RETRY_MS)return false;
    lastKey=fingerprint;lastAttempt=Date.now();
    pending=(async()=>{
      const cache=await caches.open(MEDIA_CACHE);
      let total=0,count=0;
      const needed=new Set();
      try{
        for(const path of paths){
          const url=validUrl(path);
          needed.add(url);
          let hit=await cache.match(url);
          if(hit?.status===200){
            const size=Number(hit.headers.get('content-length')||0)||(await hit.clone().blob()).size;
            if(size>0){total+=size;if(total>MAX_BYTES)throw new Error('Playlist prea mare pentru cache (300 MB)');count++;setStatus('Salvare offline: '+count+'/'+paths.length);continue;}
            await cache.delete(url);
          }
          const controller=new AbortController();
          const timeout=setTimeout(()=>controller.abort(),20000);
          let response;
          try {response=await fetch(url,{mode:'cors',credentials:'omit',cache:'no-store',signal:controller.signal});}
          finally {clearTimeout(timeout);}
          if(!response.ok||response.status!==200||response.type==='opaque') {
            throw new Error('Nu pot descărca '+path.split('/').pop());
          }
          const expected=Number(response.headers.get('content-length')||0)||(await response.clone().blob()).size;
          if(!expected)throw new Error('Fișier media gol');
          if(expected>MAX_BYTES || total+expected>MAX_BYTES)throw new Error('Playlist prea mare pentru cache (300 MB)');
          await cache.put(url,response);
          hit=await cache.match(url);
          if(!hit || hit.status!==200)throw new Error('Fișierul nu a fost salvat');
          // WebView may report quota via cache.put; only count validated assets.
          total+=expected;
          count++;
          setStatus('Salvare offline: '+count+'/'+paths.length);
        }
        // Save the manifest last: a failed/incomplete update must never replace
        // the previous fully downloaded offline playlist.
        localStorage.setItem(key,JSON.stringify({
          manifest,savedAt:Date.now(),serverOffset:Number(serverOffset)||0,
          files:paths.length
        }));
        readyPaths=new Set(needed);
        // Remove obsolete assets only AFTER the complete new playlist is safe.
        // Cache is shared across screen URLs; never evict another screen's media here.
        const bytes=total?Math.round(total/1048576)+' MB':'fișiere verificate';
        setStatus('Offline pregătit: '+count+'/'+paths.length+' · '+bytes);
        return true;
      } catch(e){
        const previous=saved();
        setStatus('Offline incomplet: '+count+'/'+paths.length+
          (previous?' · versiunea anterioară păstrată':'')+
          ' ('+String(e?.message||'eroare').slice(0,45)+')');
        return false;
      }
    })();
    try{return await pending;}finally{pending=null;}
  }
  async function prepareOfflineMedia(manifest){
    if(!supported)return false;
    const paths=mediaPaths(manifest);
    const controlled=hasWorker&&Boolean(navigator.serviceWorker.controller);
    // A stored manifest alone does not prove media survived WebView's quota
    // eviction. Check ALL referenced cache entries before switching offline.
    for(const url of blobUrls.values())URL.revokeObjectURL(url);
    blobUrls=new Map();
    const clearLocal=()=>{
      for(const url of blobUrls.values())URL.revokeObjectURL(url);
      blobUrls=new Map();
    };
    try{
      const cache=await caches.open(MEDIA_CACHE);
      for(const path of paths){
        const upstream=validUrl(path);
        const hit=await cache.match(upstream);
        if(!hit||hit.status!==200){
          clearLocal();
          setStatus('Offline indisponibil: fișierul lipsește din memoria TV');
          return false;
        }
        // A zero-byte cached response cannot be used, even if its status=200.
        // Avoid loading complete videos into RAM when the header is valid.
        const declared=Number(hit.headers.get('content-length')||0);
        if(!Number.isFinite(declared)||declared<0){
          clearLocal();return false;
        }
        if(controlled){
          if(declared===0 && (await hit.clone().blob()).size===0){
            clearLocal();return false;
          }
        }else{
          // Only browsers without a service-worker controller need blob URLs.
          const blob=await hit.blob();
          if(!blob.size){clearLocal();return false;}
          blobUrls.set(upstream,URL.createObjectURL(blob));
        }
      }
      readyPaths=new Set(paths.map(validUrl));
      setStatus('OFFLINE · '+paths.length+' fișiere locale pregătite');
      return true;
    }catch(e){
      clearLocal();
      setStatus('Offline indisponibil: '+String(e?.message||'eroare').slice(0,55));
      return false;
    }
  }
  async function localBlob(path) {
    if(!supported)return null;
    try{
      const hit=await (await caches.open(MEDIA_CACHE)).match(validUrl(path));
      if(hit?.status===200){
        const blob=await hit.blob();
        if(blob.size)return URL.createObjectURL(blob);
      }
    }catch{}
    return null;
  }
  function currentStatus(){return status;}
  return {swReady,warm,saved,localBlob,prepareOfflineMedia,mediaUrl,currentStatus};
}
