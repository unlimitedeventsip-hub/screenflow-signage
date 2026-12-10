// Screenflow offline-first cache. Keeps last COMPLETE playlist, not a half-
// downloaded update. Persistent cache is subject to the TV WebView's disk quota.
const MEDIA_CACHE='screenflow-media-v24';
const MAX_BYTES=300*1024*1024;
const RETRY_MS=45000;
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
    if(forceLocal&&blobUrls.has(upstream))return blobUrls.get(upstream);
    // Online playback must use the upstream URL. The service worker already
    // serves cached public media when available; the proxy is offline-only.
    // Otherwise evicted CacheStorage entries cause a 404 even while online.
    if(forceLocal&&supported&&hasWorker&&navigator.serviceWorker.controller&&readyPaths.has(upstream)){
      return '/offline-media?src='+encodeURIComponent(upstream);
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
          const sizeOf=async response=>{
            const declared=Number(response.headers.get('content-length')||0);
            return Number.isFinite(declared)&&declared>0
              ?declared:(await response.clone().blob()).size;
          };
          const checkSize=bytes=>{
            if(!Number.isFinite(bytes)||bytes<=0)throw new Error('Fișier media gol');
            if(bytes>MAX_BYTES || total+bytes>MAX_BYTES)throw new Error('Playlist prea mare pentru cache (300 MB)');
          };
          if(hit?.status===200){
            const bytes=await sizeOf(hit);
            checkSize(bytes);total+=bytes;
            count++;setStatus('Salvare offline: '+count+'/'+paths.length);continue;
          }
          const response=await fetch(url,{mode:'cors',credentials:'omit',cache:'no-store'});
          if(!response.ok||response.status!==200||response.type==='opaque') {
            throw new Error('Nu pot descărca '+path.split('/').pop());
          }
          const bytes=await sizeOf(response);
          checkSize(bytes);
          await cache.put(url,response);
          hit=await cache.match(url);
          if(!hit || hit.status!==200)throw new Error('Fișierul nu a fost salvat');
          total+=bytes;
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
        // Multiple player URLs can share this browser's cache. Preserve
        // files referenced by every saved manifest, not just this screen.
        try {
          const retained=new Set(needed);
          for(let index=0;index<localStorage.length;index++){
            const otherKey=localStorage.key(index);
            if(!otherKey?.startsWith('screenflow:offline:')||otherKey===key)continue;
            const other=JSON.parse(localStorage.getItem(otherKey)||'null');
            if(other?.manifest)for(const path of mediaPaths(other.manifest))retained.add(validUrl(path));
          }
          for(const request of await cache.keys()) {
            if(!retained.has(request.url))await cache.delete(request);
          }
        } catch { /* do not evict media if the reference scan fails */ }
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
