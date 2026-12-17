// Live presentation commands are stored per screen, not as playback statistics.
const TTL=4*60*60*1000;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function liveImages(state,playlistId){
 const valid=state.assets.filter(a=>a.kind==='image'&&a.enabled);
 if(!playlistId)return valid;
 const byId=new Map(valid.map(a=>[a.id,a]));
 return state.items.filter(i=>i.playlist_id===playlistId).slice().sort((a,b)=>a.position-b.position)
 .map(i=>byId.get(i.asset_id)).filter(Boolean).filter((a,i,all)=>all.findIndex(b=>b.id===a.id)===i);
}
export function adjacentSlide(images,current,direction){
 if(!images.length)return null;
 const i=images.findIndex(a=>a.id===current);
 if(i<0)return direction<0?images[images.length-1]:images[0];
 return images[Math.max(0,Math.min(images.length-1,i+direction))];
}
const topic=id=>'screenflow-live:'+id;
// Resolve the target against registered screens; never implicitly target other locations.
export function liveTargets(screens,mode,locationId,selected){
 if(mode==='location')return locationId?screens.filter(s=>s.location_id===locationId):[];
 if(mode==='all')return screens.slice();
 const ids=new Set(selected);
 return screens.filter(s=>ids.has(s.id));
}
export function liveGroupState(targets,rows,now=Date.now()){
 const byId=new Map(rows.map(r=>[r.screen_id,r]));
 const ids=targets.map(s=>{const r=byId.get(s.id);return r?.asset_id&&Date.parse(r.updated_at)+TTL>now?r.asset_id:null;});
 const mixed=ids.some(id=>id!==ids[0]);
 return {activeId:mixed?null:(ids[0]||null),mixed};
}
export function createLiveAdmin({supabase,state,heading,pubUrl,root,render}){
 let mode='manual',locationId='',selected=[],playlistId='',activeId=null,mixed=false,busy=false,loading=false,status='Alege unul sau mai multe televizoare.',version=0;
 const images=()=>liveImages(state,playlistId);
 const targets=()=>liveTargets(state.screens,mode,locationId,selected);
 async function readSelection(){
  const screens=targets();activeId=null;mixed=false;loading=!!screens.length;status=screens.length?'Se verifică prezentarea…':'Alege unul sau mai multe televizoare.';
  const v=++version;render();
  if(!screens.length)return;
  try{
   const {data,error}=await supabase.from('screen_live_slides').select('screen_id,asset_id,updated_at').in('screen_id',screens.map(s=>s.id));
   if(v!==version)return;
   if(error)throw error;
   ({activeId,mixed}=liveGroupState(screens,data||[]));
   status=mixed?'Ecranele au stări diferite. Alege un slide pentru a le sincroniza.':activeId?'Prezentare activă pe server pentru '+screens.length+' ecran(e).':'Playlist automat. Alege imaginea de afișat.';
  }catch(e){if(v===version)status='Verificarea a eșuat: '+(e.message||'eroare');}
  finally{if(v===version){loading=false;render();}}
 }
 async function command(assetId){
  const screens=targets();
  if(!screens.length||busy||loading||!state.isAdmin)return;
  if(assetId!==null&&!images().some(a=>a.id===assetId))return;
  busy=true;status='Se trimite comanda către '+screens.length+' ecran(e)…';render();
  try{
   // A single atomic upsert gives every screen the same slide command.
   const rows=screens.map(s=>({screen_id:s.id,asset_id:assetId}));
   const {error}=await supabase.from('screen_live_slides').upsert(rows,{onConflict:'screen_id'});
   if(error)throw error;
   activeId=assetId;mixed=false;
   // Direct broadcasts are only wake-up hints; TV reads authoritative state.
   // Notify all screens concurrently, and never trust broadcast content.
   await Promise.allSettled(screens.map(async screen=>{
    const channel=supabase.channel(topic(screen.public_id));
    try{await channel.send({type:'broadcast',event:'changed',payload:{}});}finally{supabase.removeChannel(channel).catch(()=>{});}
   }));
   status=assetId?'Comandă salvată pentru '+screens.length+' ecran(e). Ecranele conectate se actualizează.':'Prezentare încheiată pentru '+screens.length+' ecran(e). Revin la playlist.';
  }catch(e){status='Comanda nu a reușit: '+(e.message||'eroare');}
  finally{busy=false;render();}
 }
 function move(direction){
  if(!activeId||busy||loading)return;
  const a=adjacentSlide(images(),activeId,direction);
  if(a&&a.id!==activeId)command(a.id);
 }
 function view(){
  const slides=images(),i=slides.findIndex(a=>a.id===activeId),active=state.assets.find(a=>a.id===activeId),screens=targets(),ids=new Set(screens.map(s=>s.id)),disabled=busy||loading||!screens.length;
  const lock=busy?'disabled':'';
  return heading('CONTROL LIVE','Prezentare LIVE','Controlează unul sau mai multe televizoare de oriunde, prin internet. Playlisturile automate rămân intacte.')+
  '<section class="panel live-presenter" data-live-presenter><div class="live-selectors"><label>Destinație<select data-live-mode '+lock+'>'+
  [['manual','Selectează televizoarele'],['location','Toată locația'],['all','Toate locațiile']].map(([value,label])=>'<option value="'+value+'" '+(mode===value?'selected':'')+'>'+label+'</option>').join('')+
  '</select></label>'+(mode==='location'?'<label>Locație<select data-live-location '+lock+'><option value="">Alege locația</option>'+state.locations.map(l=>'<option value="'+esc(l.id)+'" '+(locationId===l.id?'selected':'')+'>'+esc(l.name)+'</option>').join('')+'</select></label>':'')+
  '<label>Imagini<select data-live-playlist '+lock+'><option value="">Toată biblioteca</option>'+
  state.playlists.map(p=>'<option value="'+esc(p.id)+'" '+(playlistId===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+
  '</select></label></div><div class="live-targets" style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">'+
  state.screens.map(s=>'<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" data-live-screen="'+esc(s.id)+'" '+(ids.has(s.id)?'checked':'')+' '+(busy||mode!=='manual'?'disabled':'')+'>'+esc(s.name)+' · '+esc(state.locations.find(l=>l.id===s.location_id)?.name||'Fără locație')+'</label>').join('')+
  '</div><p><strong>'+screens.length+' ecran(e) selectat(e)</strong></p><p role="status" class="live-status">'+esc(status)+'</p>'+
  '<div class="live-preview">'+(active?'<img src="'+esc(pubUrl(active.storage_path))+'" alt="'+esc(active.title)+'">':'<span>'+(mixed?'Ecranele afișează slide-uri diferite.':'Niciun slide LIVE selectat.')+'</span>')+'</div>'+
  '<div class="live-toolbar"><button class="btn subtle" data-live-command="prev" '+(disabled||i<=0?'disabled':'')+'>← Anterior</button>'+
  '<strong>'+(i>=0?(i+1)+' / '+slides.length:'— / '+slides.length)+'</strong>'+
  '<button class="btn primary" data-live-command="next" '+(disabled||!activeId||i===slides.length-1||!slides.length?'disabled':'')+'>Următor →</button>'+
  '<button class="btn subtle" data-live-command="stop" '+(disabled?'disabled':'')+'>Încheie · Playlist automat</button></div>'+
  '<p>Apasă o imagine pentru toate ecranele selectate. Slide-ul rămâne fix până la următoarea comandă. Taste: ← / →. Revenire automată după 4 ore fără comandă.</p>'+
  '<div class="live-slides">'+slides.map((a,n)=>'<button type="button" class="live-slide '+(a.id===activeId?'selected':'')+'" data-live-asset="'+esc(a.id)+'" '+(disabled?'disabled':'')+' aria-label="Slide '+(n+1)+': '+esc(a.title)+'"><img loading="lazy" src="'+esc(pubUrl(a.storage_path))+'" alt=""><span>'+(n+1)+'. '+esc(a.title)+'</span></button>').join('')+'</div>'+
  (!slides.length?'<p>Încarcă imagini în Bibliotecă media.</p>':'')+'</section>';
 }
 function mount(){
  const panel=root.querySelector('[data-live-presenter]');if(!panel)return;
  panel.addEventListener('change',e=>{
   if(busy)return;
   if(e.target.matches('[data-live-mode]')){mode=e.target.value;readSelection();}
   else if(e.target.matches('[data-live-location]')){locationId=e.target.value;readSelection();}
   else if(e.target.matches('[data-live-screen]')){const id=e.target.dataset.liveScreen;selected=e.target.checked?[...new Set([...selected,id])]:selected.filter(s=>s!==id);readSelection();}
   else if(e.target.matches('[data-live-playlist]')){playlistId=e.target.value;render();}
  });
  panel.addEventListener('click',e=>{
   const b=e.target.closest('button');if(!b||b.disabled)return;
   if(b.dataset.liveAsset)command(b.dataset.liveAsset);
   if(b.dataset.liveCommand==='prev')move(-1);
   if(b.dataset.liveCommand==='next')move(1);
   if(b.dataset.liveCommand==='stop')command(null);
  });
 }
 window.addEventListener('keydown',e=>{
  if(!root.querySelector('[data-live-presenter]')||e.target?.matches('input,textarea,select,[contenteditable]')||e.altKey||e.ctrlKey||e.metaKey||e.repeat)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}
 });
 return {view,mount};
}
export function createLiveSlidePlayer({supabase,publicId,getUrl,fastUntil=0}){
 let overlay=null,shown=null,desired=null,generation=0,expiryTimer=null;
 let running=false,again=false,connected=false,lastCheck=0,wakeTimer=null;
 function clear(){
  generation++;desired=null;shown=null;clearTimeout(expiryTimer);overlay?.remove();overlay=null;
 }
 function apply(data){
  const expiry=Date.parse(data?.expires_at||'');
  if(!data?.asset_id||!data.storage_path||!Number.isFinite(expiry)||expiry<=Date.now()){clear();return;}
  clearTimeout(expiryTimer);expiryTimer=setTimeout(clear,Math.min(TTL,Math.max(1,expiry-Date.now())));
  const key=data.asset_id+'|'+data.storage_path;
  if(key===desired)return;
  if(key===shown){generation++;desired=null;return;}
  desired=key;
  const v=++generation,image=new Image();
  image.className='screenflow-live-image';image.alt='';
  image.onload=()=>{
   if(v!==generation||desired!==key)return;
   if(!overlay){overlay=document.createElement('div');overlay.className='screenflow-live-overlay';document.body.appendChild(overlay);}
   overlay.replaceChildren(image);shown=key;desired=null;
  };
  image.onerror=()=>{if(v===generation)desired=null;};
  image.src=getUrl(data.storage_path);
 }
 async function check(){
  if(running){again=true;return;}
  running=true;lastCheck=Date.now();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
  try{
   const {data,error}=await supabase.rpc('get_screen_live_slide',{p_public_id:publicId}).abortSignal(controller.signal);
   if(!error)apply(data);
  }catch{}finally{
   clearTimeout(timeout);running=false;
   if(again){again=false;wake();}
  }
 }
 function wake(){
  if(wakeTimer!==null)return;
  wakeTimer=setTimeout(()=>{wakeTimer=null;check();},Math.max(0,500-(Date.now()-lastCheck)));
 }
 supabase.channel(topic(publicId),{config:{private:false}}).on('broadcast',{event:'changed'},wake)
 .subscribe(status=>{connected=status==='SUBSCRIBED';if(connected)wake();});
 check();
 // No writes from TV. Reconcile every minute when idle and connected; live recovery remains faster.
 setInterval(()=>{const period=Date.now()<fastUntil?15000:shown||desired?20000:connected?60000:30000;if(Date.now()-lastCheck>=period)wake();},5000);
 window.addEventListener('online',wake);
 return {isActive:()=>!!overlay};
}
