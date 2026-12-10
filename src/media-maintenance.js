// Existing authenticated administrator session + Storage RLS only.
const CLEANUP_CANDIDATES = [
  "170622de-d7b0-4797-8ab1-982881758abb.png",
  "235e863e-7955-4ff9-91a1-25cdba42a2a4.png",
  "445f6a04-5097-4b23-8a47-b01f668242d9.png",
  "46e5d79b-d615-4ea4-9e6e-364982e01180.mp4",
  "5b5cfaa6-84c1-4dd2-9757-8adadf447a6a.png",
  "95465df7-07f6-4969-9621-47497401691c.png",
  "96f85e4e-2b79-4558-985f-a6e38064e848.png",
  "audio/6051dfff-782b-4b77-8601-7aa47c3b65aa-part03.mp3",
  "audio/b184a8d8-f34d-40f3-adee-e357fad4f8ee-part01.mp3",
  "audio/b464af09-fef9-48c0-b5be-dc36b6e21740-part02.mp3",
  "audio/b68eb65e-310a-4dee-90c9-59b77b3ec910.mp3",
  "audio/faf92a18-faa7-40dd-97a4-e7450aa25918.mp3",
  "backgrounds/06424966-4691-43c3-8b08-9cb8ad9936fa.jpg",
  "backgrounds/12402a46-0bfa-487f-b00e-6e4ffcc15fc5.jpg",
  "backgrounds/2c0fa0f8-9378-492b-a265-9cdd3792a528.jpg",
  "backgrounds/34ac50f8-444e-4cde-b624-e8d0dfe0843d.jpg",
  "backgrounds/d69dde94-8755-43b7-bbbc-4f97b0617913.jpg",
  "backgrounds/df42e9d6-999a-4495-9352-662a17ff70ad.jpg",
  "decebal-grupate-20261115-v1/00_selectie_20.png",
  "decebal-grupate-20261115-v1/01_cocktailuri_19.png",
  "decebal-grupate-20261115-v1/02_cocktailuri_22.png",
  "decebal-grupate-20261115-v1/03_signature_26.png",
  "decebal-grupate-20261115-v1/04_fara_alcool_18.png",
  "decebal-grupate-20261115-v1/05_selectie_10.png",
  "decebal-grupate-20261115-v1/06_shoturi_9.png",
  "decebal-grupate-20261115-v1/07_energy_21.png",
  "decebal-grupate-20261115-v1/08_selectie_24.png",
  "decebal-grupate-20261115-v1/09_selectie_22.png",
  "decebal-grupate-20261115-v1/10_cafea_rece_8.png",
  "decebal-grupate-20261115-v1/11_espresso_5.png",
  "decebal-grupate-20261115-v1/12_cappuccino_7.png",
  "decebal-grupate-20261115-v1/13_limonada_16.png",
  "decebal-grupate-20261115-v1/14_frappe_17.png",
  "decebal-grupate-20261115-v1/15_margarita_23.png",
  "decebal-grupate-20261115-v1/16_mojito_28.png",
  "decebal-grupate-20261115-v2/08_selectie_24.png",
  "decebal-oferte-20261115-v3/04_altfel_18.png",
  "decebal-oferte-20261115-v3/07_limonada_16.png",
  "decebal-oferte-20261115-v3/15_mocktails_18.png",
  "decebal-premium-20261115/libfile_0638c95e8fb08191bb2c548aa5bfae37.png",
  "decebal-premium-20261115/libfile_0b58a645d2088191b0e5000b9e286a61.png",
  "decebal-premium-20261115/libfile_1d763f20cd4481918042eb7a866a6d6d.png",
  "decebal-premium-20261115/libfile_26d480997e10819193c61e272a21f9f6.png",
  "decebal-premium-20261115/libfile_27830bc0cb508191804da65bc68d4b7f.png",
  "decebal-premium-20261115/libfile_2e07342a4c408191ac95821f5c6b10f4.png",
  "decebal-premium-20261115/libfile_310674ebf5d481919b9a38799b2d66e1.png",
  "decebal-premium-20261115/libfile_3a6b6b072eb08191a7fe46d592c03e5e.png",
  "decebal-premium-20261115/libfile_43f8a8c6e6688191b5a76ef063ad0316.png",
  "decebal-premium-20261115/libfile_57aecdbc2e6481918a9554c1e88bb137.png",
  "decebal-premium-20261115/libfile_58536769963881918576e6861943b5b3.png",
  "decebal-premium-20261115/libfile_72c6b18002c48191beea120a82fb57d9.png",
  "decebal-premium-20261115/libfile_7378a5c28a848191bf8b95bd857dff4f.png",
  "decebal-premium-20261115/libfile_790966c638208191b8d3c7076768d1bb.png",
  "decebal-premium-20261115/libfile_8006d99ff1e481919cd5196063f74ca6.png",
  "decebal-premium-20261115/libfile_85b601a5c5c081919b0261e9e9751548.png",
  "decebal-premium-20261115/libfile_87708850d09c819193366cd6767f9072.png",
  "decebal-premium-20261115/libfile_88c7c5340ebc81919c107a23ba9772e0.png",
  "decebal-premium-20261115/libfile_8d35d00d80048191b29846536b58db64.png",
  "decebal-premium-20261115/libfile_8e7645b69ac0819180d3cb3fe7b8bb12.png",
  "decebal-premium-20261115/libfile_8f80c1cddd5c8191a2f2f08aeffbd1e1.png",
  "decebal-premium-20261115/libfile_a16c9a6b30d88191ac23232241e9e0ed.png",
  "decebal-premium-20261115/libfile_b4792f15c3608191bbc7e49dc20b00f8.png",
  "decebal-premium-20261115/libfile_b74689e8c40881919a22f6ae678273b6.png",
  "decebal-premium-20261115/libfile_b90b903ab424819185f1eaf553c03991.png",
  "decebal-premium-20261115/libfile_c0f27c6ddb5c8191899ae6bd581cc2cb.png",
  "decebal-premium-20261115/libfile_cb9e6ebe20a4819193ccc0b2c8613217.png",
  "decebal-premium-20261115/libfile_ec5f641620808191a1b75b1f2b933fa0.png",
  "decebal-premium-20261115/libfile_f7f998a49fd88191bfc83872a78730c1.png",
  "decebal-premium-20261115/libfile_ffcef6a4ec5081919a0dfdcdab4d57e5.png"
];
const PLAYLISTS = ['ce6c5717-287c-4cfb-bcf1-f8e41909d0c6','37ef1684-e573-41f2-9781-313944756605'];
const EVENTS = [
  ['golden','THE GOLDEN ERA 2010–2019','2026-12-12T06:00:00+02:00'],
  ['santa','BAD SANTA','2026-12-19T06:00:00+02:00'],
  ['baby','2000s BABY','2026-12-20T06:00:00+02:00'],
  ['projectx','PROJECT #X – Christmas Party','2026-12-27T06:00:00+02:00'],
  ['nye','#altfel Unirii NYE 2027','2027-01-01T06:00:00+02:00']
];
function checked(result){if(result.error)throw result.error;return result.data;}
async function admin(client){
  const u=checked(await client.auth.getUser())?.user;
  if(!u||!checked(await client.from('admin_users').select('user_id').eq('user_id',u.id).maybeSingle()))throw Error('Autentificare administrator necesară.');
}
export function eventMaintenanceView(){
  return '<section class="panel"><div class="panel-head"><h2>Import evenimente — Decebal + Unirii</h2></div><p>Încarcă fiecare afiș o singură dată. Se inserează între băuturi, 30 secunde, cu expirare la 06:00 în ziua următoare evenimentului.</p><form data-form="december-event-import" class="asset-form">'+EVENTS.map(([key,title])=>'<label>'+title+'<input type="file" name="'+key+'" accept="image/webp,image/jpeg,image/png" required></label>').join('')+'<button class="btn primary" type="submit">Adaugă cele 5 afișe în ambele playlisturi</button></form></section><section class="panel"><div class="panel-head"><h2>Curățare Storage</h2></div><p>69 de fișiere identificate la auditul din 10 decembrie 2026. Se verifică din nou referințele înainte de ștergere. Nu sunt afectate materialele active sau cele din playlisturi.</p><form data-form="unused-media-cleanup"><button type="submit" class="btn small subtle">Șterge fișierele neutilizate</button></form></section>';
}
export async function importDecemberEvents(client, form){
  await admin(client);
  const items=checked(await client.from('playlist_items').select('id,playlist_id,asset_id,position').in('playlist_id',PLAYLISTS));
  const assets=checked(await client.from('assets').select('id,storage_path,title,enabled'));
  const selected=[];
  for(const [key,title,expires] of EVENTS){
    const file=form.get(key);
    if(!(file instanceof File)||!file.size||file.size>5*1024*1024||!['image/webp','image/jpeg','image/png'].includes(file.type))throw Error('Imagine lipsă sau incompatibilă: '+title);
    if(Date.parse(expires)<=Date.now())continue;
    const bytes=await file.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const extension={'image/webp':'webp','image/jpeg':'jpg','image/png':'png'}[file.type];
    const path='events/2026-12/'+key+'-'+hash+'.'+extension;
    selected.push({key,title,expires,file,path});
  }
  if(!selected.length)throw Error('Toate evenimentele au expirat.');
  const slots=new Map();
  for(const pid of PLAYLISTS){
    const list=items.filter(i=>i.playlist_id===pid).sort((a,b)=>a.position-b.position);
    if(!list.length)throw Error('Playlistul nu conține băuturi.');
    const occupied=new Set(list.map(i=>i.position)), candidates=[];
    for(let i=1;i<list.length;i++){
      if(list[i].position-list[i-1].position>1)candidates.push(list[i-1].position+1);
    }
    const planned=[];
    for(const ev of selected){
      const asset=assets.find(a=>a.storage_path===ev.path);
      if(asset&&list.some(i=>i.asset_id===asset.id))continue;
      if(!candidates.length)throw Error('Nu sunt suficiente poziții libere; ordinea băuturilor nu a fost modificată.');
      planned.push({key:ev.key,position:candidates.shift()});
    }
    slots.set(pid,planned);
  }
  const bucket=client.storage.from('ads');
  const byKey=new Map();
  for(const ev of selected){
    let existing=assets.find(a=>a.storage_path===ev.path);
    if(!existing){
      const uploaded=await bucket.upload(ev.path,ev.file,{contentType:ev.file.type,cacheControl:'31536000',upsert:false});
      if(uploaded.error)throw uploaded.error;
      try{
        existing=checked(await client.from('assets').insert({title:ev.title,storage_path:ev.path,kind:'image',duration_seconds:30,enabled:true,ends_at:ev.expires}).select('id,storage_path').single());
      }catch(err){await bucket.remove([ev.path]);throw err;}
    }
    byKey.set(ev.key,existing.id);
  }
  const additions=[];
  for(const [pid,positions] of slots)for(const p of positions)additions.push({playlist_id:pid,asset_id:byKey.get(p.key),position:p.position,duration_override:30});
  if(additions.length)checked(await client.from('playlist_items').insert(additions));
}
export async function cleanupUnusedMedia(client){
  await admin(client);
  const [assets,items,tracks]=await Promise.all([
    client.from('assets').select('id,storage_path,blur_background_path,enabled'),
    client.from('playlist_items').select('asset_id'),
    client.from('audio_tracks').select('id,storage_path,parts')
  ]).then(rs=>rs.map(checked));
  const used=new Set(items.map(i=>i.asset_id));
  const protectedPaths=new Set(assets.filter(a=>a.enabled||used.has(a.id)).flatMap(a=>[a.storage_path,a.blur_background_path]).filter(Boolean));
  const candidates=CLEANUP_CANDIDATES.filter(p=>!protectedPaths.has(p));
  if(!candidates.length)throw Error('Nu există fișiere eligibile pentru curățare.');
  const confirmed=checked(await client.storage.from('ads').remove(candidates))||[];
  const removed=new Set(confirmed.map(x=>x.name).filter(x=>candidates.includes(x)));
  if(!removed.size)throw Error('Storage nu a confirmat ștergerea. Nu au fost șterse înregistrări din baza de date.');
  // Only remove DB records when their actual media deletion was confirmed.
  const deletable=assets.filter(a=>!a.enabled&&!used.has(a.id)&&removed.has(a.storage_path)&&(!a.blur_background_path||removed.has(a.blur_background_path))).map(a=>a.id);
  if(deletable.length)checked(await client.from('assets').delete().in('id',deletable).eq('enabled',false));
  const audioIds=tracks.filter(t=>[...new Set([t.storage_path,...(Array.isArray(t.parts)?t.parts:[])])].every(p=>removed.has(p))).map(t=>t.id);
  if(audioIds.length)checked(await client.from('audio_tracks').delete().in('id',audioIds));
  if(removed.size!==candidates.length)throw Error('Storage a confirmat '+removed.size+' din '+candidates.length+' fișiere. Verifică restul în Supabase.');
}
