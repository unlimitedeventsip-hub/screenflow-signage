import { createClient } from '@supabase/supabase-js';
import {eventMaintenanceView,importDecemberEvents,cleanupUnusedMedia} from './media-maintenance.js';
import './styles.css';
import { startConnect, tvPing, installation } from './tv-connect.js';
import './tv-fleet.css';
import { createAudioPlayback } from './audio-playback.js';
import { renderAudioView } from './audio-admin.js';
import { attachPortraitBackdrop } from './video-portrait.js';
import { createPortraitVideoPoster } from './video-poster.js';
import { readVideoDurationSeconds } from './video-duration.js';
import { createOfflinePlaylist } from './offline-playlist.js';
import { renderSmartModesAdmin, SMART_MODES } from './smart-modes-admin.js';
import { renderInteractivePage } from './interactive-page.js';
import { createSmartModePlayer } from './smart-modes-player.js';
import './smart-modes-admin.css';
import { uploadScreenflowAudio } from './audio-upload.js';
import { splitMp3ForFreeStorage, MAX_AUDIO_BYTES } from './audio-chunks.js';
import './video-portrait.css';
import { renderGuestHub, renderGuestAdmin, hydrateGuestQR, downloadGuestQR } from './guest-hub.js';
import { createMirrorSender, createDisplayExperience, renderMirrorAdmin } from './screen-mirror.js';
import { httpsLink } from './experience-utils.js';
import './premium-admin.css';
import {renderReservationManager} from './reservation-manager.js';
import {setupPWA} from './pwa.js';
import {aiPrompt,parseAIImport} from './ai-import.js';
import {createPosterTransitions} from './poster-transitions.js';
import {VIDEO_BUFFER_TIMEOUT_MS,mediaRetryDelayMs,playerDiagnosticError,isLegacyProgressMessage} from './player-recovery.js';
import './poster-transitions.css';
import './altfel-theme.css';
import {createLiveAdmin,createLiveSlidePlayer} from './live-slides.js';
import './live-slides.css';
import {renderAnalyticsAdmin,exportAnalyticsCsv} from './analytics-admin.js';
setupPWA();

// Immutable, unique upload paths allow long-lived caching. Keep the original if
// decoding/encoding fails, if transparency would be lost, or if no size is saved.
async function optimizeSignageImage(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) return file;
  let source;
  try {
    source = globalThis.createImageBitmap ? await createImageBitmap(file) : null;
    if (!source || !source.width || !source.height) return file;
    const scale = Math.min(1, 2560 / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const ctx = canvas.getContext('2d', {willReadFrequently: file.type === 'image/png'});
    if (!ctx) return file;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    let mime = file.type;
    if (mime === 'image/png') {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = true;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] !== 255) { opaque = false; break; }
      }
      if (opaque) mime = 'image/jpeg';
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, 0.9));
    if (!blob || blob.type !== mime || !blob.size || blob.size >= file.size) return file;
    return blob;
  } catch {
    return file;
  } finally {
    source?.close?.();
  }
}

// Temporary economy mode: keep media playback and provisioning; auxiliary features remain recoverable.
const MEDIA_ONLY = true;
const PLAYER_SYNC_MS = 5 * 60 * 1000;
// Event-night override: 10 Dec 2026 23:59:59 Europe/Bucharest (UTC+02:00).
const EVENT_FAST_SYNC_UNTIL = Date.parse('2026-12-11T00:00:00+02:00');
const TV_HEARTBEAT_MS = 5 * 60 * 1000;
const TV_RECENT_MS = 3 * TV_HEARTBEAT_MS;
const ADMIN_REFRESH_MS = 60 * 1000;
const EVENT_HEARTBEAT_MS = 30 * 1000;
const eventFastSync = () => Date.now() < EVENT_FAST_SYNC_UNTIL;
const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const configured = Boolean(URL && KEY && !URL.includes('YOUR_PROJECT'));
const supabase = configured ? createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
const root = document.getElementById('app');
const isPlayer = window.location.pathname.startsWith('/play/');
const safe = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = (name, size=19) => {
  const paths = {
    grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    list:'<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    monitor:'<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8m-4-4v4"/>',
    pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    arrow:'<path d="m5 12 14 0m-7-7 7 7-7 7"/>',
    logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    play:'<path d="m8 5 12 7-12 7z"/>',
    volume:'<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    external:'<path d="M15 3h6v6M10 14 21 3M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6"/>',
    copy:'<rect width="13" height="13" x="8" y="8" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    trash:'<path d="M3 6h18m-2 0-1 14H6L5 6m3 0V4h8v2m-6 4v6m4-6v6"/>',
    up:'<path d="m6 15 6-6 6 6"/>',
    down:'<path d="m6 9 6 6 6-6"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    cloud:'<path d="M20 16.6A4.5 4.5 0 0 0 18.5 8a7 7 0 0 0-13.4 2A4 4 0 0 0 6 18h13"/><path d="m12 10 0 10m-4-4 4 4 4-4"/>',
    settings:'<path d="M12 15.5A3.5 3.5 0 1 0 12 8.5a3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2 2-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1 1.56V21h-3v-.09a1.7 1.7 0 0 0-1-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-2-2 .06-.06A1.7 1.7 0 0 0 7.32 15a1.7 1.7 0 0 0-1.56-1H5v-3h.76A1.7 1.7 0 0 0 7.32 10a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2-2 .06.06A1.7 1.7 0 0 0 10.86 6a1.7 1.7 0 0 0 1-1.56V4h3v.44a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06 2 2-.06.06A1.7 1.7 0 0 0 19.4 10a1.7 1.7 0 0 0 1.56 1H21v3h-.04A1.7 1.7 0 0 0 19.4 15Z"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.grid}</svg>`;
};

if (!configured) {
  root.innerHTML = `<main class="setup-page"><div class="setup-card"><span class="brand-icon">${icon('monitor',28)}</span><p class="eyebrow">SCREENFLOW / SETUP</p><h1>Platforma este pregătită pentru configurare.</h1><p>Înainte de publicare, conectează proiectul Supabase folosind variabilele <code>VITE_SUPABASE_URL</code> și <code>VITE_SUPABASE_ANON_KEY</code>. Instrucțiunile complete sunt în README.md.</p><div class="setup-note">GitHub <svg class=ui-arrow width=18 height=18 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=1.7 aria-hidden=true><path d="M5 12h14m-6-6 6 6-6 6"/></svg> Netlify <svg class=ui-arrow width=18 height=18 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=1.7 aria-hidden=true><path d="M5 12h14m-6-6 6 6-6 6"/></svg> Supabase <svg class=ui-arrow width=18 height=18 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=1.7 aria-hidden=true><path d="M5 12h14m-6-6 6 6-6 6"/></svg> reclame pe TV</div></div></main>`;
} else if (location.pathname.startsWith('/manage')) {
  renderReservationManager({root,supabase,supabaseUrl:URL,slug:location.pathname.split('/')[2]||''});
} else if (location.pathname.startsWith('/g/')) {
  renderGuestHub({root,supabase,supabaseUrl:URL,slug:location.pathname.split('/')[2]||''});
} else if (location.pathname.startsWith('/join/')) {
  const eventId=location.pathname.split('/')[2]||'';
  if(/^[a-f0-9]{8}-[a-f0-9-]{27,}$/i.test(eventId))
    renderInteractivePage({root,supabase,supabaseUrl:URL,eventId});
  else root.innerHTML='<main class="player-empty"><h1>Link de eveniment invalid.</h1></main>';
} else if (location.pathname==='/connect') {
  startConnect(supabase,root);
} else if (isPlayer) {
  startPlayer();
} else {
  startAdmin();
}

async function startAdmin() {
  let state = { session:null, isAdmin:false, loading:true, busy:false, view:'overview',
    locations:[], playlists:[], assets:[], items:[], screens:[], installations:[], fleetReady:false, tracks:[], audioReady:false, audioError:'', selectedPlaylist:null, error:'', toast:'', audioUploadProgress:null, smartItems:[], smartLocation:null, smartMode:'menu', smartReady:false, instagramConnections:[], interactiveEvents:[], karaokeQueue:[],controls:[],tvCommands:[],agentStatuses:[],agentPairInfo:null, playbackEvents:[],guestHubs:[],guestReservations:[],guestLocation:null,mirrorTarget:null,mirrorActive:false,mirrorStatus:'', analytics:null,analyticsDays:7,analyticsLocation:'',analyticsLoading:false,analyticsError:'',accessRequests:[],authView:'login',signupNotice:'' };
  const NAV = [ ['overview','grid','Panou general'],['screens','monitor','Televizoare Live'],['live','image','Prezentare LIVE'],['assets','image','Bibliotecă media'],['playlists','list','Playlisturi'],['audio','volume',MEDIA_ONLY?'Curățare audio':'Sunet & muzică'],['smart','grid','Experiențe TV'],['guests','external','Clienți & QR'],['mirror','monitor','Partajare ecran'],['diagnostics','settings','Diagnostic TV'],['analytics','grid','Statistici & conturi'],['locations','pin','Locații'] ].filter(n=>!MEDIA_ONLY||['overview','screens','assets','playlists','locations','audio','live'].includes(n[0]));
  const liveAdmin=createLiveAdmin({supabase,state,heading,pubUrl:path=>supabase.storage.from('ads').getPublicUrl(path).data.publicUrl,root,render});
  const mirrorSender=createMirrorSender({supabase,displayEndpoint:URL+'/functions/v1/screenflow-display',onChange:({active,status,stream})=>{
    const changed=state.mirrorActive!==active;
    state.mirrorActive=active;state.mirrorStatus=status;
    if(changed&&state.view==='mirror')render();
    else hydrateMirror();
  }});
  function hydrateMirror(){
    const preview=root.querySelector('[data-mirror-preview]'),stream=mirrorSender.stream();
    if(preview){if(preview.srcObject!==stream)preview.srcObject=stream;preview.closest('.mirror-preview')?.classList.toggle('sharing',!!stream);}
    const live=root.querySelector('.mirror-live');if(live)live.hidden=!stream;
    const status=root.querySelector('[data-mirror-status]');if(status)status.textContent=state.mirrorStatus||'Pregătit pentru partajare.';
  }
  window.addEventListener('pagehide',()=>{mirrorSender.stop();});
  let toastTimeout;
  const pubUrl = path => supabase.storage.from('ads').getPublicUrl(path).data.publicUrl;
  const fmt = date => date ? new Date(date).toLocaleDateString('ro-RO',{day:'2-digit',month:'short',year:'numeric'}) : '—';
  const inputDate = date => { if(!date) return ''; const d=new Date(date); const local=new Date(d.getTime()-d.getTimezoneOffset()*60000); return local.toISOString().slice(0,16); };
  const showError = msg => {state.error=String(msg || 'A apărut o eroare.'); render();};
  const toast = msg => {state.toast=msg; render(); clearTimeout(toastTimeout); toastTimeout=setTimeout(()=>{state.toast='';render();},3500);};
  const selectOptions = (rows, selected, optional='— Fără —') => `<option value="">${safe(optional)}</option>`+rows.map(x=>`<option value="${x.id}" ${selected===x.id?'selected':''}>${safe(x.name)}</option>`).join('');
  const empty = (i,head,description) => `<div class="empty">${icon(i,28)}<strong>${head}</strong><span>${description}</span></div>`;

  function tvOnline(t){return Date.now()-new Date(t.last_seen_at).getTime() < (t.screen_id?TV_RECENT_MS:45000) && t.playback_state!=='background';}
  async function refreshDevices(){
    const {data,error}=await supabase.from('tv_installations').select('installation_id,screen_id,pair_code,pair_expires_at,first_seen_at,last_seen_at,platform,client_type,resolution,app_version,playback_state,current_asset_id,error_message').order('last_seen_at',{ascending:false}).limit(500);
    state.fleetReady=!error;state.installations=data||[];
  }
  function pendingPanel(){
    if(!state.fleetReady)return '<section class="panel tv-notice"><strong>Asocierea TV nu este activată încă.</strong><p>Rulează fișierul supabase/upgrade_v2_auto_pair.sql în SQL Editor din Supabase.</p></section>';
    const pending=state.installations.filter(t=>!t.screen_id && tvOnline(t));
    const locOptions=state.locations.map(l=>'<option value="'+safe(l.id)+'">'+safe(l.name)+'</option>').join('');
    const playOptions=state.playlists.map(p=>'<option value="'+safe(p.id)+'">'+safe(p.name)+'</option>').join('');
    return '<section class="panel tv-discovery"><div class="panel-head"><h2>Aplicații TV detectate automat</h2><span>'+pending.length+' în așteptare</span></div>'
      +'<p>Deschide aplicația Screenflow TV pe fiecare televizor. Va apărea automat aici, fără să îl creezi manual.</p>'
      +(pending.length?pending.map((t,i)=>'<article class="tv-new"><div><strong>'+safe(t.platform||'Televizor nou')+'</strong><span class="tv-pair-code">'+safe(t.pair_code||'------')+'</span></div><small>'+safe(t.client_type||'Screenflow TV')+' · '+safe(t.resolution||'—')+' · '+safe(t.app_version||'')+'</small><form data-form="tv-approve" data-id="'+safe(t.installation_id)+'"><input name="name" maxlength="100" required placeholder="Nume TV" value="TV nou '+(i+1)+'"><select name="location_id"><option value="">Locație (opțional)</option>'+locOptions+'</select><select name="playlist_id"><option value="">Alege playlistul</option>'+playOptions+'</select><button type="submit" class="btn primary">Asociază</button></form><small>Verifică să fie afișat codul '+safe(t.pair_code)+' pe televizor înainte de aprobare.</small></article>').join(''):'<p class="tv-empty">Niciun TV nou. Când deschizi aplicația, apare aici la următoarea actualizare (aproximativ un minut).</p>')
      +'</section>';
  }
  function fleetSummary(){
    const installed=state.installations.filter(t=>!!t.screen_id),live=installed.filter(tvOnline).length,waiting=state.installations.filter(t=>!t.screen_id && tvOnline(t)).length;
    return '<section class="tv-summary"><div><small>Aplicații online</small><strong>'+live+'</strong></div><div><small>Aplicații înregistrate</small><strong>'+installed.length+'</strong></div><div><small>TV de asociat</small><strong>'+waiting+'</strong></div></section>';
  }
  function screenInfo(s){
    const list=state.installations.filter(t=>t.screen_id===s.id);
    const t=list[0];if(!t)return '<div class="tv-state">Nicio aplicație asociată încă. Starea fizică a televizorului este necunoscută.</div>';
    const recent=Date.now()-new Date(t.last_seen_at).getTime()<TV_RECENT_MS;
    const active=recent&&t.playback_state!=='background';
    const background=recent&&t.playback_state==='background';
    const status=active?'APLICAȚIE ONLINE':background?'APLICAȚIE ÎN FUNDAL':'FĂRĂ RĂSPUNS';
    const asset=state.assets.find(a=>a.id===t.current_asset_id);
    return '<div class="tv-state"><span class="'+(active?'tv-dot on':'tv-dot')+'"></span><strong>'+status+'</strong><small>'+safe(t.platform)+' · '+safe(t.resolution)+' · '+safe(t.app_version)+'</small><small>'+(asset?'Ultimul material: '+safe(asset.title):'Ultima stare: '+safe(t.playback_state||'—'))+'</small>'+(t.error_message&&!isLegacyProgressMessage(t.error_message)?'<small>Diagnostic: '+safe(t.error_message)+'</small>':'')+'<small>Ultimul contact: '+safe(new Date(t.last_seen_at).toLocaleString('ro-RO'))+'</small>'+(active?'':'<small>Nu putem distinge automat între TV oprit, standby, aplicație închisă sau lipsă internet.</small>')+'</div>';
}
  async function load() {
    const [locations,playlists,assets,items,screens] = await Promise.all([
      supabase.from('locations').select('*').order('name'),
      supabase.from('playlists').select('*').order('name'),
      supabase.from('assets').select('*').order('created_at',{ascending:false}),
      supabase.from('playlist_items').select('*').order('position').order('created_at'),
      supabase.from('screens').select('*').order('name')
    ]);
    for(const r of [locations,playlists,assets,items,screens]) if(r.error) throw r.error;
    Object.assign(state,{locations:locations.data,playlists:playlists.data,assets:assets.data,items:items.data,screens:screens.data});
    const music = await supabase.from('audio_tracks').select('*').order('created_at',{ascending:false});
    state.audioReady = !music.error;
    state.audioError = music.error?.message || '';
    state.tracks = music.data || [];
    if(!state.selectedPlaylist || !state.playlists.some(p=>p.id===state.selectedPlaylist)) state.selectedPlaylist=state.playlists[0]?.id||null;
    if(MEDIA_ONLY){await refreshDevices();return;}
    const smart=await supabase.from('smart_items').select('*').order('sort_order').order('created_at');
    state.smartReady=!smart.error;
    state.smartItems=smart.data||[];
    const connections=await supabase.rpc('instagram_connection_status');
    state.instagramConnections=connections.data||[];
    const [events,karaoke,quizGames]=await Promise.all([
      supabase.from('interactive_events').select('*').order('created_at',{ascending:false}).limit(100),
      supabase.from('karaoke_queue').select('*').order('position').limit(150),
      supabase.from('quiz_games').select('*')
    ]);
    state.interactiveEvents=events.data||[];
    state.karaokeQueue=karaoke.data||[];state.quizGames=quizGames.data||[];
    const [controls,commands,agents]=await Promise.all([
      supabase.from('tv_device_controls').select('*'),
      supabase.from('tv_remote_commands').select('*').order('created_at',{ascending:false}).limit(120),
      supabase.rpc('tv_control_agent_status')
    ]);
    state.controls=controls.data||[];
    state.tvCommands=commands.data||[];
    state.agentStatuses=agents.data||[];
    const audit=await supabase.from('tv_playback_events').select('*')
      .order('occurred_at',{ascending:false}).limit(120);
    state.playbackEvents=audit.data||[];
    if(!state.smartLocation||!state.locations.some(x=>x.id===state.smartLocation))
      state.smartLocation=state.locations[0]?.id||null;
    const [hubs,reservations]=await Promise.all([
      supabase.from('guest_hubs').select('*').order('title'),
      supabase.from('guest_reservations').select('id,hub_id,guest_name,phone,email,requested_at,guests,note,status,attendance,created_at').order('requested_at',{ascending:false}).limit(300)
    ]);
    state.guestHubs=hubs.data||[];state.guestReservations=reservations.data||[];
    if(!state.guestLocation)state.guestLocation=state.locations[0]?.id||null;
    await refreshDevices();
  }
  async function validate() {
    const {data:{session}}=await supabase.auth.getSession(); state.session=session;
    if (!session) { state.isAdmin=false; state.loading=false; render(); return; }
    const {data,error}=await supabase.from('admin_users').select('user_id').eq('user_id',session.user.id).maybeSingle();
    state.isAdmin=!error && !!data;
    if(state.isAdmin){try{await load();}catch(e){state.error=e.message;}}
    else { try{await supabase.rpc('request_screenflow_access');}catch{} }
    state.loading=false; render();
  }
  await validate();
  supabase.auth.onAuthStateChange((_event,session)=>{if(session?.access_token!==state.session?.access_token) setTimeout(validate,0);});
  let lastAdminRefresh=Date.now();
  setInterval(async()=>{if(!state.isAdmin||state.busy||document.hidden)return;
    const now=Date.now();if(now-lastAdminRefresh<(eventFastSync()?15000:ADMIN_REFRESH_MS))return;lastAdminRefresh=now;
    try{await refreshDevices();if(!document.activeElement?.matches('input,textarea,select') && ['overview','screens'].includes(state.view))render();}catch{}
  },15000);

  let analyticsRequestId=0;
  let analyticsMaintenanceDone=false;
  async function loadAnalytics(){
    const requestId=++analyticsRequestId;
    if(!state.isAdmin)return;
    state.analyticsLoading=true;state.analyticsError='';state.analytics=null;
    if(state.view==='analytics')render();
    try{
      if(!analyticsMaintenanceDone){
        analyticsMaintenanceDone=true;
        // Delete metrics older than 90 days when an authorized admin opens reports.
        await supabase.rpc('purge_screenflow_analytics');
      }
      const [report,requests]=await Promise.all([
        supabase.rpc('get_screenflow_analytics_report',{
          p_days:state.analyticsDays,p_location_id:state.analyticsLocation||null
        }),
        supabase.rpc('list_screenflow_access_requests')
      ]);
      if(requestId!==analyticsRequestId)return;
      if(report.error)throw report.error;
      if(requests.error)throw requests.error;
      state.analytics=report.data||null;state.accessRequests=requests.data||[];
    }catch(e){if(requestId===analyticsRequestId)state.analyticsError=e.message||'Raportul nu este disponibil.';}
    finally{if(requestId===analyticsRequestId){state.analyticsLoading=false;if(state.view==='analytics')render();}}
  }
  function frame(content) {
    const title = NAV.find(n=>n[0]===state.view)?.[2] || 'Panou general';
    return `<div class="dashboard"><aside class="sidebar">
      <div class="brand"><div class="brand-symbol">${icon('play',23)}</div><div><strong>screenflow<span>.</span></strong><small>POWERED BY #ALTFEL</small></div></div>
      <div class="sidebar-label">CONTROLUL LOCAȚIILOR TALE</div><nav class="nav">${NAV.map(n=>`<button class="nav-item ${state.view===n[0]?'active':''}" data-nav="${n[0]}">${icon(n[1])}<span>${n[2]}</span>${n[0]==='screens'?`<i>${state.screens.length}</i>`:''}</button>`).join('')}</nav>
      <div class="sidebar-bottom"><div class="account"><div class="avatar">${safe((state.session?.user?.email||'A')[0].toUpperCase())}</div><div><strong>Administrator</strong><small title="${safe(state.session?.user?.email)}">${safe(state.session?.user?.email)}</small></div></div><button data-action="logout" class="icon-button" title="Deconectare">${icon('logout')}</button></div>
    </aside><main class="main"><header class="topbar"><div class="crumb"><span>SCREENFLOW</span><span>/</span><strong>${title}</strong></div><div class="top-actions">${state.mirrorActive?'<button class="btn subtle small" data-nav="mirror">Ecran partajat · Gestionează</button>':''}<span class="status"><b></b> ${state.fleetReady?'Monitorizare TV activă':'Control reclame'}</span><button class="btn primary small" data-nav="live">Prezentare LIVE</button><button class="btn subtle small" data-nav="screens">${icon('monitor',16)} Ecranele mele</button></div></header>
    <div class="content">${state.error?`<div class="alert">${safe(state.error)} <button data-action="dismiss-error">×</button></div>`:''}${content}</div></main>
    ${state.toast?`<div class="toast">${icon('check',17)} ${safe(state.toast)}</div>`:''}
    ${state.busy?`<div class="busy"><div class="spinner"></div><span data-audio-progress>${state.audioUploadProgress===null?'Se procesează...':`Se încarcă muzica: ${state.audioUploadProgress}%`}</span></div>`:''}</div>`;
  }
  function heading(kicker,title,description,action='') {return `<div class="page-head"><div><div class="kicker">${kicker}</div><h1>${title}</h1><p>${description}</p></div>${action}</div>`;}
  function overview(){
    const active=state.assets.filter(a=>a.enabled).length;
    const sCount=state.screens.filter(s=>s.playlist_id).length;
    return heading('BUN VENIT','Conținutul tău, pe toate ecranele.','Organizează campanii, creează playlisturi și controlează televizoarele dintr-un singur loc.',`<button class="btn primary" data-nav="assets">${icon('plus',17)} Adaugă reclamă</button>`)+
    `<div class="stats"><div class="stat"><div class="stat-icon">${icon('monitor')}</div><span>Televizoare configurate</span><strong>${state.screens.length}</strong><small>${sCount} cu playlist atribuit</small></div>
    <div class="stat"><div class="stat-icon">${icon('image')}</div><span>Reclame active</span><strong>${active}</strong><small>Imagini și videoclipuri</small></div>
    <div class="stat"><div class="stat-icon">${icon('list')}</div><span>Playlisturi</span><strong>${state.playlists.length}</strong><small>Actualizare automată pe TV</small></div>
    <div class="stat"><div class="stat-icon">${icon('pin')}</div><span>Locații</span><strong>${state.locations.length}</strong><small>Dintr-un singur dashboard</small></div></div>
    <section class="premium-hero"><div><div class="kicker">${eventFastSync()?"MOD EVENIMENT · PÂNĂ LA 23:59":"MOD ECONOMIC"}</div><h2>Imagini pe TV, cu consum redus.</h2><p>Materialele sunt păstrate local unde dispozitivul permite. ${eventFastSync()?"Verificare playlist: 15 secunde. Raportare stare TV: 30 secunde.":"Verificare playlist și raportare stare TV: 5 minute."} Telemetria de redare este eșantionată săptămânal.</p><span class="altfel-sticker hero-sticker" aria-hidden="true">#altfel</span></div><div class="premium-hero-actions"><button class="btn primary" data-nav="assets">Bibliotecă media</button><button class="btn subtle" data-nav="playlists">Playlisturi</button></div></section>${fleetSummary()}${pendingPanel()}<div class="two-col"><section class="panel"><div class="panel-head"><h2>Acces rapid</h2><span>CONTROL CENTER</span></div><div class="quick">${[['assets','cloud','Încarcă materiale','Poze și video în bibliotecă'],['playlists','list','Construiește un playlist','Alege ordinea și durata'],['screens','monitor','Conectează un televizor','Deschide linkul unic pe TV']].map(v=>`<button data-nav="${v[0]}" class="quick-item"><span class="quick-icon">${icon(v[1])}</span><span><strong>${v[2]}</strong><small>${v[3]}</small></span>${icon('arrow',17)}</button>`).join('')}</div></section>
    <section class="panel"><div class="panel-head"><h2>Ultimele materiale</h2><button data-nav="assets" class="text-link">Vezi toate ${icon('arrow',15)}</button></div>${state.assets.length?`<div class="recent">${state.assets.slice(0,4).map(a=>`<div class="recent-row"><span class="mini-preview">${a.kind==='image'?`<img src="${safe(pubUrl(a.storage_path))}" alt=""/>`:`${icon('play',18)}`}</span><div><strong>${safe(a.title)}</strong><small>${a.kind==='image'?'Imagine':'Video'} · ${fmt(a.created_at)}</small></div><span class="pill ${a.enabled?'green':'gray'}">${a.enabled?'Activ':'Oprit'}</span></div>`).join('')}</div>`:empty('image','Biblioteca este goală','Încarcă prima reclamă pentru a începe.')}</section></div>`;
  }
  function assetsView(){
    const cards=state.assets.filter(a=>!MEDIA_ONLY||a.enabled).map(a=>`<article class="asset-card"><div class="asset-cover">${a.kind==='image'?`<img src="${safe(pubUrl(a.storage_path))}" alt="${safe(a.title)}" loading="lazy">`:`<video src="${safe(pubUrl(a.storage_path))}#t=0.2" preload="metadata" muted playsinline></video><span class="video-badge">${icon('play',14)} VIDEO</span>`}</div><div class="asset-body"><div class="asset-title"><strong title="${safe(a.title)}">${safe(a.title)}</strong><span class="pill ${a.enabled?'green':'gray'}">${a.enabled?'Activ':'Oprit'}</span></div><small>${a.kind.toUpperCase()} · ${fmt(a.created_at)}</small><form data-form="asset-edit" data-id="${a.id}" class="asset-form"><label>Durată (sec.)<input name="duration" type="number" min="3" max="3600" value="${a.duration_seconds}" required></label><label>Începe la<input name="starts" type="datetime-local" value="${inputDate(a.starts_at)}"></label><label>Se încheie la<input name="ends" type="datetime-local" value="${inputDate(a.ends_at)}"></label><div class="asset-buttons"><button class="btn small subtle" type="submit">Salvează</button><button class="btn small subtle" type="button" data-action="toggle-asset" data-id="${a.id}">${a.enabled?'Dezactivează':'Activează'}</button>${a.kind==='video'?(a.blur_background_path?'<span class="pill green">Fundal blurat ✓</span>':`<button class="btn small subtle" type="button" data-action="generate-video-poster" data-id="${a.id}">Generează fundal</button>`):''}<button type="button" title="Șterge" class="icon-button danger" data-action="delete-asset" data-id="${a.id}">${icon('trash',17)}</button></div></form></div></article>`).join('');
    return heading('BIBLIOTECĂ MEDIA','Reclamele tale','Încarcă fotografii sau videoclipuri, apoi adaugă-le în playlisturi. Poți seta o perioadă de difuzare.')+(MEDIA_ONLY?eventMaintenanceView():'')+`<section class="upload-panel"><div class="upload-visual">${icon('cloud',31)}</div><div><h2>Adaugă materiale noi</h2><p>${MEDIA_ONLY?'JPEG, PNG, WebP · imaginile sunt optimizate automat la încărcare.':'JPEG, PNG, WebP sau MP4 (H.264 recomandat).'}</p><form data-form="upload" class="upload-form"><input type="text" name="title" placeholder="Numele reclamei" maxlength="150" required><input type="file" name="file" accept="${MEDIA_ONLY?'image/jpeg,image/png,image/webp':'image/jpeg,image/png,image/webp,video/mp4'}" required><button class="btn primary" type="submit">${icon('plus',17)} Încarcă</button></form></div></section><div class="section-heading"><h2>${MEDIA_ONLY?'Materiale active':'Toate materialele'} <span>${state.assets.filter(a=>!MEDIA_ONLY||a.enabled).length}</span></h2></div>${cards?`<div class="assets-grid">${cards}</div>`:empty('image','Nicio reclamă încă','Încarcă primul fișier ca să apară aici.')}`;
  }
  function playlistsView(){
    const playlist=state.playlists.find(p=>p.id===state.selectedPlaylist);
    const items=state.items.filter(i=>i.playlist_id===playlist?.id).sort((a,b)=>a.position-b.position || a.created_at.localeCompare(b.created_at));
    const addable=state.assets.filter(a=>!items.some(i=>i.asset_id===a.id));
    return heading('ORGANIZARE','Playlisturi','Fiecare televizor poate avea playlistul lui. Ordinea este modificabilă oricând.')+`<div class="playlist-layout"><section class="panel playlist-list"><div class="panel-head"><h2>Playlisturile mele</h2></div><form data-form="playlist-new" class="stack-form"><input name="name" placeholder="Ex.: Promo ParkLake" required maxlength="100"><button class="btn primary" type="submit">${icon('plus',16)} Creează</button></form><div class="playlist-menu">${state.playlists.map(p=>`<button class="playlist-option ${state.selectedPlaylist===p.id?'selected':''}" data-action="select-playlist" data-id="${p.id}"><span>${icon('list',18)}</span><div><strong>${safe(p.name)}</strong><small>${state.items.filter(i=>i.playlist_id===p.id).length} materiale</small></div>${icon('arrow',16)}</button>`).join('')}</div></section>
    <section class="panel playlist-editor">${playlist?`<div class="panel-head"><div><div class="kicker">EDITARE PLAYLIST</div><h2>${safe(playlist.name)}</h2><button type="button" class="btn small ${playlist.synchronized?'primary':'subtle'}" data-action="sync-toggle" data-id="${playlist.id}">${playlist.synchronized?'Sincronizare activă':'Sincronizează TV-urile'}</button></div><button class="icon-button danger" title="Șterge playlist" data-action="delete-playlist" data-id="${playlist.id}">${icon('trash',18)}</button></div><form data-form="playlist-add" class="add-form"><select name="asset_id" required><option value="">Alege reclamă...</option>${addable.map(a=>`<option value="${a.id}">${safe(a.title)} (${a.kind})</option>`).join('')}</select><button class="btn primary" type="submit" ${!addable.length?'disabled':''}>${icon('plus',17)} Adaugă</button></form><div class="sortable-list">${items.length?items.map((item,index)=>{const a=state.assets.find(a=>a.id===item.asset_id);return `<div class="sequence-item"><span class="sequence-no">${String(index+1).padStart(2,'0')}</span><span class="sequence-thumbnail">${a?.kind==='image'?`<img src="${safe(pubUrl(a.storage_path))}" alt="">`:icon('play',18)}</span><div class="sequence-info"><strong>${safe(a?.title||'Material șters')}</strong><small>${a?.kind==='video'?'Video · până la final':'Imagine · '+(item.duration_override||a?.duration_seconds||10)+' sec'}</small></div><div class="sequence-actions"><button type="button" class="icon-button" title="Mută sus" data-action="item-up" data-id="${item.id}" ${index===0?'disabled':''}>${icon('up',17)}</button><button type="button" class="icon-button" title="Mută jos" data-action="item-down" data-id="${item.id}" ${index===items.length-1?'disabled':''}>${icon('down',17)}</button><button type="button" class="icon-button danger" title="Elimină" data-action="item-remove" data-id="${item.id}">${icon('trash',17)}</button></div></div>`;}).join(''):empty('list','Playlist gol','Alege reclame din lista de mai sus.')}</div>`:empty('list','Selectează un playlist','Creează sau alege un playlist din stânga.')}</section></div>`;
  }
  function audioView(){
    if(!MEDIA_ONLY)return renderAudioView({state,heading,safe,pubUrl});
    return heading('MOD ECONOMIC','Curățare audio','Muzica este dezactivată. Ștergerea elimină fișierele audio din Storage.')+
      '<section class="panel">'+(state.tracks.length?state.tracks.map(t=>'<div class="audio-track"><div><strong>'+safe(t.name)+'</strong><small>MP3 · '+(Array.isArray(t.parts)&&t.parts.length?t.parts.length:1)+' fișier(e)</small></div><button type="button" class="btn small subtle" data-action="delete-audio" data-id="'+safe(t.id)+'">Șterge</button></div>').join(''):'<p>Nu mai există piese audio în bibliotecă.</p>')+'</section>';
  }
  function screensView(){
    const rows=state.screens.map(s=>{const l=state.locations.find(l=>l.id===s.location_id);const p=state.playlists.find(p=>p.id===s.playlist_id);const link=`${location.origin}/play/${s.public_id}`;
      const control=state.controls.find(x=>x.screen_id===s.id);
      const lastCmd=state.tvCommands.find(x=>x.screen_id===s.id);
      const agent=state.agentStatuses.find(x=>x.location_id===s.location_id);
      const agentOnline=agent?.last_seen_at&&Date.now()-new Date(agent.last_seen_at).getTime()<60000;
      return `<article class="screen-card"><div class="screen-card-top"><span class="screen-symbol">${icon('monitor',26)}</span><span class="pill ${p?'green':'gray'}">${p?'Playlist activ':'Neconfigurat'}</span></div><h3>${safe(s.name)}</h3><p>${icon('pin',14)} ${safe(l?.name||'Fără locație')}</p><form data-form="screen-assign" data-id="${s.id}" class="screen-assign"><label>Playlist afișat</label><select name="playlist">${selectOptions(state.playlists,s.playlist_id,'Fără playlist')}</select><select name="location">${selectOptions(state.locations,s.location_id,'Fără locație')}</select><button type="submit" class="btn small subtle">Actualizează</button></form>${screenInfo(s)}<div class="screen-controls"><button type="button" class="btn small ${s.playback_enabled?"subtle":"primary"}" data-action="tv-resume" data-id="${s.id}">Pornește redarea</button><button type="button" class="btn small subtle" data-action="tv-pause" data-id="${s.id}">Pauză</button><button type="button" class="btn small subtle" data-action="tv-reload" data-id="${s.id}">Reîncarcă</button></div><small class="screen-controls-note">Comenzile de mai sus controlează playerul web. Pentru aplicații închise / pornire fizică trebuie agentul local.</small>
      <details><summary>Configurare avansată · Control fizic TV</summary><div class="remote-panel">
        <small>Agent local: ${agentOnline?'ONLINE':agent?'FĂRĂ RĂSPUNS':'NEASOCIAT'} ${lastCmd?' · Ultima comandă: '+safe(lastCmd.action)+' ('+safe(lastCmd.status)+')':''}</small>
        <form data-form="device-control" data-id="${s.id}" class="remote-control-form">
          <input name="control_ip" aria-label="Adresă IP TV" placeholder="IP local TV" maxlength="45" value="${safe(control?.control_ip||'')}">
          <input name="control_mac" aria-label="Adresă MAC TV" placeholder="MAC TV" maxlength="18" value="${safe(control?.control_mac||'')}">
          <select name="control_type" aria-label="Protocol de control">
            <option value="android_adb" ${!control||control.control_type==='android_adb'?'selected':''}>Android ADB</option>
            <option value="wol_only" ${control?.control_type==='wol_only'?'selected':''}>Wake-on-LAN</option>
            <option value="samsung_remote" ${control?.control_type==='samsung_remote'?'selected':''}>Samsung (în dezvoltare)</option>
          </select>
          <button type="submit" class="btn small subtle">Salvează dispozitiv</button>
        </form>
        <div class="remote-control-buttons">
          <button type="button" class="btn small subtle" data-action="remote-wake" data-id="${s.id}">Trezește TV</button>
          <button type="button" class="btn small subtle" data-action="remote-launch" data-id="${s.id}">Lansează aplicația</button>
          <button type="button" class="btn small subtle" data-action="remote-standby" data-id="${s.id}">Standby</button>
        </div>
      </div></details>
      <button class="btn small subtle screen-mirror-button" data-action="mirror-select" data-id="${s.id}">Partajează ecranul pe acest TV <svg class=ui-arrow width=18 height=18 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=1.7 aria-hidden=true><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button><div class="screen-url"><span title="${safe(link)}">${safe(link)}</span><button type="button" data-action="copy-link" data-id="${s.id}" title="Copiază link">${icon('copy',16)}</button></div><div class="card-footer"><a href="${safe(link)}" target="_blank" rel="noopener noreferrer">${icon('external',15)} Deschide player</a><button data-action="delete-screen" data-id="${s.id}" class="link-danger">Șterge</button></div></article>`;}).join('');
    return heading('DISTRIBUȚIE','Televizoare','Aplicațiile TV apar automat. Confirmă codul de pe ecran, alege locația și playlistul.')+fleetSummary()+pendingPanel()+`<section class="panel tv-bulk"><h2>Playlist comun pentru locație</h2><form data-form="tv-bulk" class="tv-bulk-form"><select name="location_id" required>${selectOptions(state.locations,null,'Locația')}</select><select name="playlist_id" required>${selectOptions(state.playlists,null,'Playlistul')}</select><button class="btn primary" type="submit">Aplică la toate TV-urile</button></form><p>Exemplu: toate cele 5 TV de la #altfel Unirii vor primi același playlist.</p></section><details class="panel tv-legacy"><summary>Adăugare manuală (doar pentru browsere vechi)</summary><section class="create-screen"><div><h2>Conectează un televizor nou</h2><p>Adaugă-l, copiază linkul și deschide-l pe TV.</p></div><form data-form="screen-new" class="screen-form"><input name="name" placeholder="Ex.: TV Bar 1" required maxlength="100"><select name="location_id">${selectOptions(state.locations,null,'Alege locația')}</select><select name="playlist_id">${selectOptions(state.playlists,null,'Alege playlistul')}</select><button class="btn primary" type="submit">${icon('plus',16)} Adaugă ecran</button></form></section></details><div class="section-heading"><h2>Ecranele tale <span>${state.screens.length}</span></h2></div>${rows?`<div class="screens-grid">${rows}</div>`:empty('monitor','Niciun ecran adăugat','Configurează un televizor folosind formularul de mai sus.')}`;
  }
  function locationsView(){
    const cards=state.locations.map(l=>{
      const opened=String(l.open_time||'15:00').slice(0,5),closed=String(l.close_time||'02:00').slice(0,5);
      return `<div class="location-schedule-card">
        <div class="location-schedule-head"><span class="location-icon">${icon('pin')}</span><div><strong>${safe(l.name)}</strong><small>${state.screens.filter(s=>s.location_id===l.id).length} televizoare · ${l.schedule_enabled?'Program automat activ':'Program automat dezactivat'}</small></div><button class="icon-button danger" type="button" data-action="delete-location" data-id="${l.id}" title="Șterge locația">${icon('trash',17)}</button></div>
        <form data-form="location-schedule" data-id="${l.id}" class="location-schedule-form">
          <label class="location-schedule-toggle"><input type="checkbox" name="schedule_enabled" ${l.schedule_enabled?'checked':''}> Activează programul de redare</label>
          <label>Deschidere <input type="time" name="open_time" value="${safe(opened)}" required></label>
          <label>Închidere <input type="time" name="close_time" value="${safe(closed)}" required></label>
          <button class="btn small subtle" type="submit">Salvează programul</button>
        </form>
        <small class="location-schedule-note">Ora României (Europe/Bucharest). Acceptă închidere după miezul nopții. Comandă redarea Screenflow, nu alimentarea fizică a televizorului.</small>
      </div>`;
    }).join('');
    return heading('ORGANIZARE','Locații','Programează automat redarea reclamelor pe ore. Televizorul trebuie să fie pornit și aplicația activă.')+
      `<section class="panel location-panel"><div class="panel-head"><h2>Adaugă locație</h2></div>
      <form data-form="location-new" class="stack-form"><input name="name" placeholder="Ex.: #altfel ParkLake" maxlength="100" required><button class="btn primary" type="submit">${icon('plus',16)} Creează locație</button></form>
      <div class="location-schedule-list">${cards||empty('pin','Nicio locație','Adaugă prima locație.')}</div>
      <div class="location-agents"><h3>Controlere locale (Wake-on-LAN / ADB)</h3>
      <p>Este necesar un mini-PC sau Raspberry Pi pornit în fiecare locație. Fără acesta, comenzile de pornire fizică nu pot fi executate.</p>
      ${state.locations.map(loc=>{
        const agent=state.agentStatuses.find(x=>x.location_id===loc.id);
        const online=agent?.last_seen_at&&Date.now()-new Date(agent.last_seen_at).getTime()<60000;
        return '<div class="agent-location-row"><strong>'+safe(loc.name)+'</strong><small>'+
          (online?'Agent ONLINE':agent?'Agent fără răspuns':'Fără agent asociat')+
          '</small><button class="btn small subtle" type="button" data-action="agent-pair" data-id="'+loc.id+'">'+
          (agent?'Reconfigurează agentul':'Asociază agent')+'</button></div>';
      }).join('')}
      ${state.agentPairInfo?'<div class="agent-one-time"><strong>Cheia agentului — afișată o singură dată</strong><p>Descarcă fișierul de configurare și transferă-l în siguranță pe mini-PC. Reasocierea invalidează cheia veche.</p><button type="button" class="btn primary small" data-action="agent-download">Descarcă screenflow-agent.json</button></div>':''}
      <p><a href="https://github.com/unlimitedeventsip-hub/screenflow-signage/tree/main/agent" target="_blank" rel="noopener noreferrer">Instrucțiuni pentru instalarea agentului</a></p></div></section>`;
}
  function diagnosticsView(){
    const now=Date.now();
    const rows=state.screens.map(s=>{
      const t=state.installations.find(x=>x.screen_id===s.id);
      const seconds=t?Math.max(0,Math.floor((now-new Date(t.last_seen_at).getTime())/1000)):null;
      const fresh=seconds!==null&&seconds<45;
      const bg=fresh&&t?.playback_state==='background';
      const status=!t?'Fără aplicație asociată':!fresh?'Fără răspuns':bg?'Aplicație în fundal':'Player online';
      return '<div class="diagnostic-screen"><strong>'+safe(s.name)+'</strong>'+
        '<span class="pill '+(fresh&&!bg?'green':'gray')+'">'+status+'</span>'+
        '<small>'+(seconds===null?'Niciun heartbeat':'Ultimul heartbeat acum '+seconds+' secunde')+'</small>'+
        (t?.error_message&&!isLegacyProgressMessage(t.error_message)?'<small>Diagnostic: '+safe(t.error_message)+'</small>':'')+'</div>';
    }).join('');
    // Keep historical rows in the database, but hide cache-success messages
    // previously tagged as errors by older TV clients.
    const historyRows=state.playbackEvents.filter(item=>item.event_type!=='error'||!isLegacyProgressMessage(item.error_message));
    const history=historyRows.map(item=>{
      const tv=state.screens.find(x=>x.id===item.screen_id);
      const asset=state.assets.find(x=>x.id===item.asset_id);
      return '<tr><td>'+safe(new Date(item.occurred_at).toLocaleString('ro-RO'))+'</td>'+
        '<td>'+safe(tv?.name||'TV dezactivat')+'</td>'+
        '<td>'+safe(item.event_type)+'</td><td>'+safe(asset?.title||'—')+'</td>'+
        '<td>'+safe(item.playback_state||'—')+'</td><td>'+safe(item.event_type==='error'?item.error_message||'Eroare nespecificată':'—')+'</td></tr>';
    }).join('');
    return heading('MONITORIZARE','Diagnostic și jurnal TV',
      'Ultimele materiale transmise, erori și televizoare fără heartbeat. Un TV fără răspuns poate fi oprit, fără internet sau poate avea aplicația închisă.')+
      '<section class="panel"><div class="panel-head"><h2>Stare dispozitive</h2></div>'+
      '<div class="diagnostic-screens">'+rows+'</div></section>'+
      '<section class="panel"><div class="panel-head"><h2>Jurnal TV · '+historyRows.length+' evenimente utile</h2><span>90 ZILE RETENȚIE</span></div>'+
      (history?'<div class="diagnostic-table-wrap"><table class="diagnostic-table"><thead><tr><th>Data</th><th>TV</th><th>Eveniment</th><th>Material</th><th>Stare</th><th>Detalii / eroare</th></tr></thead><tbody>'+history+'</tbody></table></div>':
        '<p class="tv-empty">Nu avem încă evenimente de redare înregistrate. Apar la următoarea schimbare de material sau stare.</p>')+
      '</section>';
  }
  function loginView(denied=false){ return `<main class="login-page"><div class="login-illustration"><div class="brand light"><div class="brand-symbol">${icon('play',23)}</div><div><strong>screenflow<span>.</span></strong><small>POWERED BY #ALTFEL</small></div></div><span class="altfel-sticker login-sticker" aria-hidden="true">#altfel</span><div class="hero-decor"><div class="preview-frame"><div class="preview-head"><b></b><span>LIVE PREVIEW</span></div><div class="preview-image"><div class="preview-bubble">ON AIR</div><strong>Conținut care<br>atrage privirile.</strong><span>Difuzat pe fiecare ecran.</span></div><div class="preview-controls"><span></span><span></span><span></span></div></div></div><div class="login-quote">Un singur loc pentru toate reclamele,<br>campaniile și televizoarele tale.</div></div><div class="login-content"><div class="login-box"><p class="kicker">ADMINISTRATOR</p><h1>${state.authView==='signup'&&!denied?'Creează-ți contul.':'Bine ai revenit.'}</h1><p>${state.authView==='signup'&&!denied?'Înregistrează-te cu emailul tău. Un administrator trebuie să aprobe accesul după confirmarea adresei.':'Intră în panoul de control pentru a gestiona conținutul difuzat în locațiile tale.'}</p>${state.error?`<div class="alert">${safe(state.error)}</div>`:''}${denied?`<div class="alert">Contul este în așteptarea aprobării. Cererea a fost înregistrată; un administrator existent trebuie să confirme accesul.</div><button class="btn subtle" data-action="logout">Schimbă contul</button>`:state.authView==='signup'?`<form data-form="signup" class="login-form"><label>Adresa de email<input type="email" name="email" placeholder="email@firma.ro" required autocomplete="email"></label><label>Parolă nouă · minimum 10 caractere<input type="password" name="password" minlength="10" required autocomplete="new-password"></label><button class="btn primary full" type="submit">Creează contul ${icon('arrow',18)}</button></form>`:`<form data-form="login" class="login-form"><label>Adresa de email<input type="email" name="email" placeholder="email@firma.ro" required autocomplete="username"></label><label>Parola<input type="password" name="password" placeholder="••••••••" required autocomplete="current-password"></label><button class="btn primary full" type="submit">Autentificare ${icon('arrow',18)}</button></form>`}${state.signupNotice?`<div class="alert">${safe(state.signupNotice)}</div>`:'' }${denied?'':`<button class="auth-switch" type="button" data-action="auth-toggle">${state.authView==='signup'?'Ai deja cont? Autentifică-te':'Nu ai cont? Creează unul'}</button>`}<div class="login-footer">Acces securizat · Administrare centralizată · Actualizare automată</div></div></div></main>`; }
  function render(){ if(state.loading){root.innerHTML='<div class="loading-screen"><span class="spinner"></span> Se conectează...</div>';return;} if(!state.session){root.innerHTML=loginView();return;} if(!state.isAdmin){root.innerHTML=loginView(true);return;} root.innerHTML=frame(({overview,assets:assetsView,playlists:playlistsView,audio:audioView,smart:()=>renderSmartModesAdmin({state,heading,pubUrl}),guests:()=>renderGuestAdmin({state,heading}),mirror:()=>renderMirrorAdmin({state,heading}),diagnostics:diagnosticsView,analytics:()=>renderAnalyticsAdmin({state,heading}),screens:screensView,locations:locationsView,live:liveAdmin.view})[state.view]?.()||overview()); if(state.view==='guests')hydrateGuestQR(root,state); if(state.view==='mirror')hydrateMirror();if(state.view==='live')liveAdmin.mount();}
  async function perform(op,success){state.busy=true;state.error='';render();try{await op();await load();state.busy=false;toast(success||'Modificările au fost salvate.');}catch(e){state.busy=false;showError(e.message);} }
  async function insert(table,record){const {error}=await supabase.from(table).insert(record);if(error)throw error;}
  async function patch(table,id,record){const {error}=await supabase.from(table).update(record).eq('id',id);if(error)throw error;}
  async function remove(table,id){const {error}=await supabase.from(table).delete().eq('id',id);if(error)throw error;}
  root.addEventListener('click',async e=>{
    const nav=e.target.closest('[data-nav]'); if(nav){if(MEDIA_ONLY&&!NAV.some(n=>n[0]===nav.dataset.nav))return;state.view=nav.dataset.nav;render();if(state.view==='analytics')loadAnalytics();return;}
    const el=e.target.closest('[data-action]');if(!el)return;
    const a=el.dataset.action,id=el.dataset.id;
    if(a==='auth-toggle'){state.authView=state.authView==='login'?'signup':'login';state.error='';state.signupNotice='';render();return;}
    if(a==='analytics-refresh'){loadAnalytics();return;}
    if(a==='analytics-export'&&state.analytics){exportAnalyticsCsv(state.analytics);return;}
    if(a==='analytics-approve-access'){
      const request=state.accessRequests.find(x=>x.user_id===id);
      if(!request)return;
      if(!window.confirm('Confirmi acordarea accesului COMPLET de administrator pentru '+request.email+'?'))return;
      const {data,error}=await supabase.rpc('approve_screenflow_access',{p_user_id:id});
      if(error||!data){showError(error?.message||'Aprobarea nu a reușit.');return;}
      await loadAnalytics();toast('Contul a fost aprobat ca administrator.');return;
    }
    if(a.startsWith('ai-')){
      const panel=el.closest('[data-ai-studio]'),mode=panel?.dataset.aiStudio;if(!panel)return;
      const output=panel.querySelector('[data-ai-preview]');
      try{
        if(a==='ai-prompt'){
          const prompt=aiPrompt(panel.querySelector('[data-ai-topic]').value,mode);
          try{await navigator.clipboard.writeText(prompt);output.textContent='Prompt copiat. Lipește-l în AI, apoi adu răspunsul în câmpul de mai sus.';}
          catch{output.innerHTML='<p>Copiază promptul de aici:</p><textarea readonly rows="8">'+safe(prompt)+'</textarea>';}
          return;
        }
        const data=parseAIImport(panel.querySelector('[data-ai-json]').value,mode);
        if(a==='ai-preview'){
          output.innerHTML=data.type==='quiz'?'<h3>'+safe(data.title)+' · '+data.questions.length+' întrebări</h3>'+data.questions.map((q,i)=>'<article class="ai-preview-card"><h3>'+String(i+1)+'. '+safe(q.text)+'</h3><ol>'+q.options.map((v,j)=>'<li>'+safe(v)+(j===q.correct?' ✓':'')+'</li>').join('')+'</ol><p>'+safe(q.explanation)+'</p></article>').join(''):
            data.items.map(x=>'<article class="ai-preview-card"><h3>'+safe(x.title)+'</h3><b>'+safe(x.subtitle)+'</b><p>'+safe(x.body)+'</p></article>').join('');
          panel.dataset.validated=panel.querySelector('[data-ai-json]').value;panel.querySelector('[data-action="ai-publish"]').disabled=false;return;
        }
        if(panel.dataset.validated!==panel.querySelector('[data-ai-json]').value)throw Error('Previzualizează din nou după modificarea codului.');
        const loc=state.smartLocation||state.locations[0]?.id;
        if(!loc)throw Error('Alege locația.');
        perform(async()=>{
          if(mode==='quiz'){
            const {data:{session}}=await supabase.auth.getSession();
            const res=await fetch(URL+'/functions/v1/screenflow-interactive',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'import-quiz',location_id:loc,quiz:data})});
            const result=await res.json();if(!res.ok)throw Error(result.error||'Quizul nu a fost creat.');
          }else{
            const rows=data.items.map((x,i)=>({...x,location_id:loc,mode,guest_visible:mode==='menu',sort_order:state.smartItems.filter(x=>x.location_id===loc&&x.mode===mode).length+i+1,enabled:true}));
            const {error}=await supabase.from('smart_items').insert(rows);if(error)throw error;
          }
        },mode==='quiz'?'Quiz creat. Pornește prima întrebare când sunt pregătiți participanții.':'Materialele au fost publicate.');
      }catch(err){output.textContent=err.message;panel.querySelector('[data-action="ai-publish"]').disabled=true;}
      return;
    }
    if(a==='quiz-control'){
      const g=(state.quizGames||[]).find(x=>x.event_id===id);if(!g)return;
      perform(async()=>{const {data:{session}}=await supabase.auth.getSession();const res=await fetch(URL+'/functions/v1/screenflow-interactive',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'quiz-control',id,command:el.dataset.command,version:g.version})});const result=await res.json();if(!res.ok)throw Error(result.error||'Runda nu a putut fi schimbată.');},'Runda a fost actualizată.');return;
    }
    if(a==='smart-activate'){
      const loc=state.smartLocation||state.locations[0]?.id;if(!state.smartItems.some(x=>x.location_id===loc&&x.mode===id&&x.enabled)){showError('Adaugă mai întâi conținut pentru acest mod.');return;}perform(()=>patch('locations',loc,{display_mode:id}),'Modul ales va apărea pe TV-urile online.');return;
    }
    if(a==='smart-edit'){
      const item=state.smartItems.find(x=>x.id===id);if(!item)return;
      const f=root.querySelector('[data-form="smart-item"]');if(!f)return;
      f.dataset.id=item.id;
      for(const key of ['title','category','subtitle','body','asset_id','post_url','author_handle','duration_seconds','sort_order'])if(f.elements[key])f.elements[key].value=item[key]??'';
      for(const key of ['starts_at','ends_at'])f.elements[key].value=inputDate(item[key]);
      for(const key of ['daily_start','daily_end'])f.elements[key].value=(item[key]||'').slice(0,5);
      if(f.elements.guest_visible)f.elements.guest_visible.checked=item.guest_visible;
      for(const input of f.querySelectorAll('[name="weekday"]'))input.checked=(item.weekdays||[1,2,3,4,5,6,7]).includes(Number(input.value));
      f.querySelector('button[type="submit"],button:not([type])').textContent='Salvează modificările';f.elements.title.focus();f.scrollIntoView({behavior:'smooth',block:'center'});return;
    }
    if(a==='mirror-select'){state.mirrorTarget=id;state.view='mirror';render();return;}
    if(a==='mirror-start'){
      const target=root.querySelector('[data-mirror-target]')?.value||state.mirrorTarget;
      const screen=state.screens.find(x=>x.id===target);
      if(!screen){showError('Alege televizorul pe care vrei să partajezi.');return;}
      state.mirrorTarget=target;
      try{await mirrorSender.start(screen);}catch(e){showError(e.message||'Partajarea nu a pornit.');}
      return;
    }
    if(a==='mirror-stop'){await mirrorSender.stop();return;}
    if(a==='guest-refresh'){perform(async()=>{},'Cererile au fost actualizate.');return;}
    if(a==='guest-menu-edit'){state.smartLocation=id;state.smartMode='menu';state.view='smart';render();return;}
    if(a==='guest-download-qr'){
      const hub=state.guestHubs.find(x=>x.id===id);if(hub)downloadGuestQR(hub).catch(e=>showError(e.message));return;
    }
    if(a==='guest-menu-toggle'){
      const item=state.smartItems.find(x=>x.id===id&&x.mode==='menu');if(!item)return;
      perform(()=>patch('smart_items',id,{guest_visible:!item.guest_visible}),item.guest_visible?'Produs retras de pe pagina clienților.':'Produs publicat și pe pagina clienților.');return;
    }
    if(a==='guest-create'){
      const loc=state.locations.find(x=>x.id===id);if(!loc)return;
      const slug=loc.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60)||'locatie';
      perform(()=>insert('guest_hubs',{location_id:id,slug:slug+'-'+crypto.randomUUID().slice(0,6),title:loc.name}),'Pagina QR a fost creată.');return;
    }
    if(a==='dismiss-error'){state.error='';render();return;}
    if(a==='logout'){await mirrorSender.stop();await supabase.auth.signOut();state.session=null;state.isAdmin=false;render();return;}
    if(a==='select-playlist'){state.selectedPlaylist=id;render();return;}
    if(['tv-resume','tv-pause','tv-reload'].includes(a)){
      const tv=state.screens.find(x=>x.id===id);if(!tv)return;
      const record=a==='tv-reload'?{reload_requested_at:new Date().toISOString()}:{playback_enabled:a==='tv-resume'};
      perform(()=>patch('screens',id,record),a==='tv-reload'?'Cererea de reîncărcare a fost trimisă.':a==='tv-resume'?'Redarea este permisă; programul locației rămâne valabil.':'Redarea este pusă pe pauză.');
      return;
    }
    if(['instagram-connect','instagram-sync','instagram-autopublish','instagram-disconnect'].includes(a)){
      const known=state.locations.find(x=>x.id===id);
      if(!known)return;
      const connection=state.instagramConnections.find(x=>x.location_id===id);
      if(a==='instagram-disconnect'&&!confirm('Deconectezi Instagram pentru '+known.name+'? Materialele deja importate rămân în Screenflow.'))return;
      state.busy=true;render();
      try{
        const action=a==='instagram-connect'?'start':a==='instagram-sync'?'sync':'settings';
        const payload={action,location_id:id};
        if(a==='instagram-autopublish')payload.auto_publish=!connection?.auto_publish;
        if(a==='instagram-disconnect')payload.disconnect=true;
        const res=await fetch(URL+'/functions/v1/screenflow-instagram',{
          method:'POST',
          headers:{'Content-Type':'application/json','Authorization':'Bearer '+state.session.access_token},
          body:JSON.stringify(payload)
        });
        const result=await res.json().catch(()=>({}));
        if(!res.ok)throw new Error(result.error||'Conectarea Instagram nu a reușit.');
        if(a==='instagram-connect'){
          if(!/^https:\/\/www\.instagram\.com\/oauth\/authorize\?/.test(result.authorize_url||''))throw new Error('URL Instagram invalid.');
          window.location.assign(result.authorize_url);
          return;
        }
        await load();
        state.busy=false;
        toast(a==='instagram-sync'?'Importul Instagram a fost executat. Verifică statusul contului.':
          a==='instagram-disconnect'?'Instagram a fost deconectat.':'Setarea de publicare automată a fost actualizată.');
      }catch(err){
        state.busy=false;showError(err.message||'Eroare Instagram.');
      }
      return;
    }
    if(a==='agent-pair'){
      const loc=state.locations.find(x=>x.id===id);if(!loc)return;
      if(!confirm('Generezi o cheie nouă pentru agentul din '+loc.name+'? Cheia precedentă nu va mai funcționa.'))return;
      perform(async()=>{
        const {data,error}=await supabase.rpc('pair_tv_control_agent',{p_location_id:id});
        if(error||!data?.secret)throw error||new Error('Agentul nu a putut fi creat');
        state.agentPairInfo={...data,location_id:id};
      },'Agent generat. Descarcă acum configurația.');return;
    }
    if(a==='agent-download'){
      const pair=state.agentPairInfo;if(!pair)return;
      const file=JSON.stringify({
        supabase_url:URL,anon_key:KEY,
        agent_id:pair.agent_id,agent_secret:pair.secret,
        adb_path:'adb',poll_seconds:12
      },null,2);
      const blob=new Blob([file],{type:'application/json'});
      const href=window.URL.createObjectURL(blob);
      const link=document.createElement('a');link.href=href;
      link.download='screenflow-agent.json';
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>window.URL.revokeObjectURL(href),1000);
      return;
    }
    if(['remote-wake','remote-launch','remote-standby'].includes(a)){
      const tv=state.screens.find(x=>x.id===id);
      if(!tv||!state.controls.some(x=>x.screen_id===id)){
        showError('Configurează IP/MAC și protocolul televizorului înainte de comandă.');return;
      }
      const action=a.replace('remote-','');
      perform(()=>insert('tv_remote_commands',{screen_id:id,action}),
        'Comanda a fost pusă în coadă. Agentul local o va executa dacă este online și autorizat.');
      return;
    }
    if(a==='interactive-stop'){
      const ev=state.interactiveEvents.find(x=>x.id===id);if(!ev)return;
      perform(()=>patch('interactive_events',id,{active:!ev.active}),
       ev.active?'Evenimentul a fost oprit.':'Evenimentul a fost reactivat.');return;
    }
    if(a==='karaoke-call'){
      const entry=state.karaokeQueue.find(x=>x.id===id);if(!entry)return;
      perform(async()=>{
        const previous=state.karaokeQueue.filter(x=>x.event_id===entry.event_id&&x.status==='called');
        for(const q of previous)await patch('karaoke_queue',q.id,{status:'done'});
        await patch('karaoke_queue',id,{status:'called'});
      },'Cântărețul următor apare pe TV.');return;
    }
    if(a==='karaoke-skip'){
      if(!state.karaokeQueue.some(x=>x.id===id))return;
      perform(()=>patch('karaoke_queue',id,{status:'skipped'}),'Participant eliminat din lista activă.');return;
    }
    if(a==='smart-select'){
      if(!SMART_MODES.some(x=>x[0]===id&&x[0]!=='ads'))return;
      state.smartMode=id;render();return;
    }
    if(a==='smart-toggle'){
      const item=state.smartItems.find(x=>x.id===id);if(!item)return;
      perform(()=>patch('smart_items',id,{enabled:!item.enabled}),item.enabled?'Material ascuns pe TV.':'Material activat pe TV.');
      return;
    }
    if(a==='smart-delete'){
      if(!state.smartItems.some(x=>x.id===id)||!confirm('Ștergi acest material din Smart Modes?'))return;
      perform(()=>remove('smart_items',id),'Material eliminat din Smart Modes.');
      return;
    }
    if(a==='sync-toggle'){
      const p=state.playlists.find(x=>x.id===id);if(!p)return;
      perform(()=>patch('playlists',id,{synchronized:!p.synchronized,sync_anchor:new Date().toISOString()}),
        p.synchronized?'Sincronizare oprită.':'TV-urile cu acest playlist sunt sincronizate.');return;
    }
    if(a==='delete-audio'){
      if(!confirm('Ștergi această piesă din bibliotecă și din playlisturi?'))return;
      const track=state.tracks.find(t=>t.id===id);if(!track)return;
      perform(async()=>{
        await remove('audio_tracks',id);
        const {error}=await supabase.storage.from('ads').remove(Array.isArray(track.parts)&&track.parts.length?track.parts:[track.storage_path]);
        if(error)throw error;
      },'Piesa a fost ștearsă.');return;
    }
    if(a==='generate-video-poster'){
      const asset=state.assets.find(x=>x.id===id && x.kind==='video');if(!asset)return;
      perform(async()=>{
        const {data,error}=await supabase.storage.from('ads').download(asset.storage_path);
        if(error)throw error;
        const poster=await createPortraitVideoPoster(data);
        if(!poster)throw new Error('Acest videoclip este orizontal, deci nu necesită fundal blurat.');
        const path='backgrounds/'+crypto.randomUUID()+'.jpg';
        const upload=await supabase.storage.from('ads').upload(path,poster,{
          contentType:'image/jpeg',cacheControl:'3600',upsert:false
        });
        if(upload.error)throw upload.error;
        try{await patch('assets',id,{blur_background_path:path});}
        catch(e){await supabase.storage.from('ads').remove([path]);throw e;}
      },'Fundalul blurat a fost generat pentru videoclip.');return;
    }
    if(a==='copy-link'){const s=state.screens.find(s=>s.id===id); if(!s)return;const value=`${location.origin}/play/${s.public_id}`;try{await navigator.clipboard.writeText(value);toast('Linkul TV a fost copiat.');}catch{window.prompt('Copiază linkul:',value);}return;}
    if(a==='toggle-asset'){const o=state.assets.find(x=>x.id===id);if(o)perform(()=>patch('assets',id,{enabled:!o.enabled}),'Starea reclamei a fost schimbată.');return;}
    if(['delete-asset','delete-playlist','delete-screen','delete-location'].includes(a)){
      if(!confirm('Sigur vrei să ștergi acest element?'))return;
      const tab={'delete-asset':'assets','delete-playlist':'playlists','delete-screen':'screens','delete-location':'locations'}[a];
      perform(async()=>{if(tab==='assets'){const asset=state.assets.find(x=>x.id===id);await remove('assets',id);if(asset)await supabase.storage.from('ads').remove([asset.storage_path,asset.blur_background_path].filter(Boolean));}else await remove(tab,id);},'Element șters.');return;
    }
    if(['item-up','item-down','item-remove'].includes(a)){
      if(a==='item-remove'){perform(()=>remove('playlist_items',id),'Material eliminat din playlist.');return;}
      const arr=state.items.filter(i=>i.playlist_id===state.selectedPlaylist).sort((a,b)=>a.position-b.position||a.created_at.localeCompare(b.created_at));
      const ix=arr.findIndex(i=>i.id===id), next=ix+(a==='item-up'?-1:1);if(ix<0||next<0||next>=arr.length)return;
      [arr[ix],arr[next]]=[arr[next],arr[ix]];
      perform(async()=>{for(let i=0;i<arr.length;i++)await patch('playlist_items',arr[i].id,{position:i+1});},'Ordinea a fost modificată.');
    }
  });
  root.addEventListener('input',e=>{const panel=e.target.closest('[data-ai-studio]');if(panel&&e.target.matches('[data-ai-json]'))panel.querySelector('[data-action="ai-publish"]').disabled=true;});
  root.addEventListener('change',e=>{
    const input=e.target;
    if(input?.matches('[data-analytics-days]')){state.analyticsDays=Number(input.value)||7;loadAnalytics();return;}
    if(input?.matches('[data-analytics-location]')){state.analyticsLocation=input.value||'';loadAnalytics();return;}
    if(input?.matches('[data-guest-location]')){state.guestLocation=input.value;render();return;}
    if(input?.matches('[data-mirror-target]')){state.mirrorTarget=input.value;return;}
    if(input?.name==='location_id'&&input.closest('form[data-form="smart-location"]')){
      if(state.locations.some(x=>x.id===input.value)){state.smartLocation=input.value;render();}
    }
  });
  root.addEventListener('submit',async e=>{
    const f=e.target.closest('form[data-form]');if(!f)return;e.preventDefault();
    const type=f.dataset.form, id=f.dataset.id, form=new FormData(f), val=k=>String(form.get(k)||'').trim();
    if(type==='december-event-import'){
      if(!state.isAdmin||state.busy)return;
      perform(()=>importDecemberEvents(supabase,form),'Afișele eligibile au fost adăugate în ambele playlisturi.');return;
    }
    if(type==='unused-media-cleanup'){
      if(!state.isAdmin||state.busy)return;
      if(!window.confirm('Ștergi definitiv fișierele neutilizate identificate la audit? Materialele din playlisturi sunt protejate.'))return;
      perform(()=>cleanupUnusedMedia(supabase),'Storage a confirmat ștergerea fișierelor eligibile.');return;
    }
    if(type==='guest-settings'){
      if(!state.guestHubs.some(x=>x.id===id))return;
      const links=['menu_url','booking_url','tickets_url','instagram_url','facebook_url','tiktok_url','maps_url'];
      if(links.some(k=>val(k)&&!httpsLink(val(k)))){showError('Folosește linkuri complete care încep cu https://.');return;}
      const record=Object.fromEntries(links.map(k=>[k,val(k)?httpsLink(val(k)):'']));
      Object.assign(record,{title:val('title'),description:val('description'),enabled:form.has('enabled'),booking_enabled:form.has('booking_enabled'),qr_on_tv:form.has('qr_on_tv')});
      perform(()=>patch('guest_hubs',id,record),'Pagina clienților a fost actualizată. Codul QR rămâne același.');return;
    }
    if(type==='login') {state.error='';state.busy=true;const {error}=await supabase.auth.signInWithPassword({email:val('email'),password:val('password')});state.busy=false;if(error)showError(error.message);else {await validate();if(state.isAdmin)supabase.rpc('log_screenflow_admin_login').then(()=>{}).catch(()=>{});}return;}
    if(type==='signup'){
      if(val('password').length<10){showError('Alege o parolă de cel puțin 10 caractere.');return;}
      state.busy=true;const {error}=await supabase.auth.signUp({email:val('email'),password:val('password'),options:{emailRedirectTo:location.origin+'/admin'}});
      state.busy=false;
      if(error){showError(error.message);return;}
      state.authView='login';state.signupNotice='Contul a fost solicitat. Verifică emailul, confirmă adresa, apoi autentifică-te. Accesul necesită aprobarea administratorului.';
      await validate();return;
    }
    if(type==='device-control'){
      if(!state.screens.some(x=>x.id===id))return;
      const ip=val('control_ip'),mac=val('control_mac'),protocol=val('control_type');
      if(!['android_adb','wol_only','samsung_remote'].includes(protocol)){
        showError('Protocol invalid');return;
      }
      if(!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip) ||!/^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/.test(mac)){
        showError('Completează IP-ul local și MAC-ul în formatul corect.');return;
      }
      perform(async()=>{
        const {error}=await supabase.from('tv_device_controls').upsert({
          screen_id:id,control_ip:ip,control_mac:mac,control_type:protocol,enabled:true,
          updated_at:new Date().toISOString()
        },{onConflict:'screen_id'});
        if(error)throw error;
      },'Controlul local al televizorului a fost configurat.');return;
    }
    if(type==='interactive-new'){
      const loc=val('location_id'),title=val('title'),kind=val('kind');
      if(!state.locations.some(x=>x.id===loc)||!['vote','quiz','karaoke'].includes(kind)
        ||title.length<3||title.length>150){showError('Titlu sau locație invalidă.');return;}
      const options=val('options').split('\n').map(x=>x.trim()).filter(Boolean);
      if(kind!=='karaoke'&&(options.length<2||options.length>8||
        options.some(x=>x.length>100))){showError('Introdu între 2 și 8 variante de răspuns, fiecare de maximum 100 caractere.');return;}
      const mode=kind==='karaoke'?'karaoke':'vote';
      perform(async()=>{
        const {data:ev,error:err}=await supabase.from('interactive_events').insert({
          location_id:loc,title,kind,options:kind==='karaoke'?[]:options,active:true
        }).select('id').single();
        if(err)throw err;
        try{
          await insert('smart_items',{
            location_id:loc,mode,title,subtitle:kind==='karaoke'?
              'Scanează QR pentru înscriere':'Votează direct de pe telefon',
            body:'Rezultatele se actualizează automat.',
            post_url:location.origin+'/join/'+ev.id,
            interactive_event_id:ev.id,
            duration_seconds:30,sort_order:0,enabled:true
          });
          await patch('locations',loc,{display_mode:mode});
        }catch(e){
          await remove('interactive_events',ev.id).catch(()=>{});
          throw e;
        }
      },'Evenimentul este activ. QR-ul apare pe ecranele locației.');return;
    }
    if(type==='smart-location'){
      const locationId=val('location_id'),mode=val('display_mode');
      if(!state.locations.some(x=>x.id===locationId)||!SMART_MODES.some(x=>x[0]===mode))return;
      const handle=val('instagram_handle').replace(/^@/,'').trim();
      if(handle&&!/^[A-Za-z0-9._]{1,30}$/.test(handle)){
        showError('Instagram: utilizatorul poate conține doar litere, cifre, punct și underscore.');
        return;
      }
      if(mode!=='ads'&&!state.smartItems.some(x=>x.location_id===locationId&&x.mode===mode&&x.enabled)){showError('Adaugă conținut în acest mod înainte să îl activezi.');return;}
      state.smartLocation=locationId;
      perform(()=>patch('locations',locationId,{display_mode:mode,instagram_handle:handle}),
        'Modul TV a fost actualizat pentru această locație.');return;
    }
    if(type==='smart-item'){
      const loc=val('location_id'),mode=val('mode'),asset=val('asset_id')||null;
      if(!state.locations.some(x=>x.id===loc)||
         !SMART_MODES.some(x=>x[0]===mode&&mode!=='ads'))return;
      const title=val('title'),postUrl=val('post_url'),handle=val('author_handle').replace(/^@/,'');
      const dur=Number(val('duration_seconds')),order=Number(val('sort_order'));
      const starts=val('starts_at'),ends=val('ends_at');
      const dailyStart=val('daily_start'),dailyEnd=val('daily_end');
      const weekdays=form.getAll('weekday').map(Number);
      if(Boolean(dailyStart)!==Boolean(dailyEnd) ||
         (dailyStart&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(dailyStart)) ||
         (dailyEnd&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(dailyEnd)) ||
         !weekdays.length||weekdays.some(x=>!Number.isInteger(x)||x<1||x>7)){
        showError('Verifică programul zilnic și selectează cel puțin o zi.');return;
      }
      if(!title||title.length>150||!Number.isInteger(dur)||dur<3||dur>3600||
         !Number.isInteger(order)||order<0||order>99999){showError('Titlul, durata sau poziția nu sunt valide.');return;}
      if(starts&&ends&&new Date(ends)<=new Date(starts)){showError('Perioada afișării nu este validă.');return;}
      if(handle&&!/^[A-Za-z0-9._]{1,30}$/.test(handle)){showError('Autorul Instagram are un format invalid.');return;}
      if(mode==='instagram'&&!asset){
        showError('Pentru a reda postări Instagram pe TV, adaugă întâi fotografia sau MP4 în Biblioteca media.');
        return;
      }
      if(postUrl){
        let u;try{u=new URL(postUrl);}catch{showError('Linkul nu este valid.');return;}
        if(u.protocol!=='https:'){showError('Folosește doar linkuri https.');return;}
        if(mode==='instagram'&&(!/^(www\.)?instagram\.com$/i.test(u.hostname)||
          !/^\/(p|reel|reels|tv)\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))){
          showError('Introdu un link public Instagram către o postare sau un Reel.');return;
        }
      }
      const smartRecord={
        location_id:loc,mode,title,category:val('category'),guest_visible:mode==='menu'&&form.has('guest_visible'),subtitle:val('subtitle'),body:val('body'),
        author_handle:handle,post_url:postUrl,asset_id:asset,
        duration_seconds:dur,sort_order:order,
        starts_at:starts?new Date(starts).toISOString():null,
        ends_at:ends?new Date(ends).toISOString():null,
        daily_start:dailyStart||null,daily_end:dailyEnd||null,
        weekdays,enabled:true
      };
      perform(()=>id&&state.smartItems.some(x=>x.id===id)?patch('smart_items',id,smartRecord):insert('smart_items',smartRecord),'Materialul este aprobat și pregătit pentru TV.');return;
    }
    if(type==='location-new'){if(val('name'))perform(()=>insert('locations',{name:val('name')}),'Locație adăugată.');return;}
    if(type==='location-schedule'){
      const open=val('open_time'),close=val('close_time');
      if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(open)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(close)){showError('Ora nu este validă.');return;}
      perform(()=>patch('locations',id,{schedule_enabled:form.has('schedule_enabled'),open_time:open,close_time:close}),'Programul locației a fost actualizat.');
      return;
    }
    if(type==='playlist-new'){if(val('name'))perform(()=>insert('playlists',{name:val('name')}),'Playlist creat.');return;}
    if(type==='tv-approve'){
      const t=state.installations.find(x=>x.installation_id===id && !x.screen_id);
      if(!t||!t.pair_code){showError('Dispozitivul nu mai așteaptă asocierea.');return;}
      if(!confirm('Pe televizor apare codul '+t.pair_code+'? Confirmi asocierea?'))return;
      perform(async()=>{const {error}=await supabase.rpc('tv_approve',{
        p_installation_id:t.installation_id,p_pair_code:t.pair_code,
        p_name:val('name'),p_location_id:val('location_id')||null,
        p_playlist_id:val('playlist_id')||null
      });if(error)throw error;},'Televizor asociat. Va porni automat reclamele.');return;
    }
    if(type==='tv-bulk'){
      const loc=val('location_id'),play=val('playlist_id');
      const count=state.screens.filter(s=>s.location_id===loc).length;
      if(!count){showError('Nu există televizoare asociate la această locație.');return;}
      if(!confirm('Aplici playlistul la toate cele '+count+' televizoare?'))return;
      perform(async()=>{const {error}=await supabase.from('screens').update({playlist_id:play}).eq('location_id',loc);if(error)throw error;},'Playlist aplicat la '+count+' TV-uri.');return;
    }
    if(type==='screen-new'){perform(()=>insert('screens',{name:val('name'),location_id:val('location_id')||null,playlist_id:val('playlist_id')||null}),'Televizor adăugat.');return;}
    if(type==='screen-assign'){perform(()=>patch('screens',id,{playlist_id:val('playlist')||null,location_id:val('location')||null}),'Setările TV au fost actualizate.');return;}
    if(type==='asset-edit'){
      const starts=val('starts'),ends=val('ends');const sec=Number(val('duration'));
      if(sec<3||sec>3600){showError('Durata trebuie să fie între 3 și 3600 secunde.');return;}
      if(starts&&ends&&new Date(ends)<=new Date(starts)){showError('Data finală trebuie să fie după data de început.');return;}
      perform(()=>patch('assets',id,{duration_seconds:sec,starts_at:starts?new Date(starts).toISOString():null,ends_at:ends?new Date(ends).toISOString():null}),'Programul reclamei a fost salvat.');return;
    }
    if(type==='playlist-add'){
      const assetId=val('asset_id'), arr=state.items.filter(i=>i.playlist_id===state.selectedPlaylist);if(!assetId)return;
      perform(()=>insert('playlist_items',{playlist_id:state.selectedPlaylist,asset_id:assetId,position:Math.max(0,...arr.map(i=>i.position))+1}),'Material adăugat în playlist.');return;
    }
    if(type==='audio-settings'){
      if(MEDIA_ONLY){showError('Setările audio sunt dezactivate în modul economic.');return;}
      const vv=Number(val('video_volume')),bv=Number(val('background_volume'));
      if(![vv,bv].every(x=>Number.isInteger(x)&&x>=0&&x<=100)){
        showError('Volumul trebuie să fie între 0 și 100%.');return;
      }
      if(form.has('background_audio_enabled')&&!val('background_track_id')){
        showError('Alege întâi o piesă pentru muzica de fundal.');return;
      }
      perform(()=>patch('playlists',id,{
        video_audio_enabled:form.has('video_audio_enabled'),video_volume:vv,
        background_audio_enabled:form.has('background_audio_enabled'),background_volume:bv,
        background_track_id:val('background_track_id')||null
      }),'Setările audio ale playlistului au fost salvate.');return;
    }
    if(type==='audio-upload'){
      if(MEDIA_ONLY){showError('Încărcarea muzicii este dezactivată în modul economic.');return;}
      const file=form.get('file'),name=val('title');
      if(!(file instanceof File)||!file.size||!name)return;
      if(!file.name.toLowerCase().endsWith('.mp3') ||
         !['audio/mpeg','audio/mp3','application/octet-stream',''].includes(file.type)){
        showError('Încarcă un fișier MP3 compatibil cu Samsung TV.');return;
      }
      if(file.size>MAX_AUDIO_BYTES){
        showError('Muzica depășește 200 MB. Încarcă un MP3 de maximum 200 MB.');return;
      }
      state.audioUploadProgress=0;
      perform(async()=>{
        const parts=await splitMp3ForFreeStorage(file);
        const uploaded=[];
        try{
          for(let i=0;i<parts.length;i++){
            const part=parts[i];
            const path='audio/'+crypto.randomUUID()+'-part'+String(i+1).padStart(2,'0')+'.mp3';
            const before=uploaded.reduce((sum,x)=>sum+x.size,0);
            await uploadScreenflowAudio({
              supabase,projectUrl:URL,publicKey:KEY,file:part,path,
              onProgress:percentage=>{
                state.audioUploadProgress=Math.min(100,Math.round(100*(before+part.size*percentage/100)/file.size));
                const label=document.querySelector('[data-audio-progress]');
                if(label)label.textContent='Se încarcă muzica: '+state.audioUploadProgress+'% · partea '+(i+1)+'/'+parts.length;
              }
            });
            uploaded.push({path,size:part.size});
          }
          await insert('audio_tracks',{
            name,storage_path:uploaded[0].path,parts:uploaded.map(x=>x.path)
          });
        }catch(e){
          if(uploaded.length)await supabase.storage.from('ads').remove(uploaded.map(x=>x.path));
          throw e;
        }finally{
          state.audioUploadProgress=null;
        }
      },'Muzica a fost încărcată automat în segmente. Alege-o în setările playlistului.');return;
    }
    if(type==='upload'){
      const file=form.get('file'), name=val('title');if(!(file instanceof File)||!file.size||!name)return;
      if(MEDIA_ONLY&&file.type==='video/mp4'){showError('Mod economic: sunt acceptate doar imagini.');return;}
      if(!['image/png','image/jpeg','image/webp','video/mp4'].includes(file.type)){showError('Format incompatibil. Folosește JPEG, PNG, WebP sau MP4.');return;}
      if(file.size>50*1024*1024){showError('Fișierul depășește 50 MB. Comprimă video sau mărește limita din Supabase.');return;}
      perform(async()=>{
        const optimized=await optimizeSignageImage(file);
        const path=`${crypto.randomUUID()}.${optimized.type==='video/mp4'?'mp4':optimized.type==='image/jpeg'?'jpg':optimized.type.split('/')[1]}`;
        const mediaDuration=file.type==='video/mp4'?await readVideoDurationSeconds(file):10;
      const poster=file.type==='video/mp4'?await createPortraitVideoPoster(file):null;
        const posterPath=poster?'backgrounds/'+crypto.randomUUID()+'.jpg':null;
        if(posterPath){
          const posterUpload=await supabase.storage.from('ads').upload(posterPath,poster,{
            contentType:'image/jpeg',cacheControl:'3600',upsert:false
          });
          if(posterUpload.error)throw posterUpload.error;
        }
        const {error}=await supabase.storage.from('ads').upload(path,optimized,{contentType:optimized.type,cacheControl:'31536000',upsert:false});
        if(error){
          if(posterPath)await supabase.storage.from('ads').remove([posterPath]);
          throw error;
        }
        try{await insert('assets',{
          title:name,storage_path:path,
          kind:file.type.startsWith('video/')?'video':'image',
          blur_background_path:posterPath,duration_seconds:mediaDuration
        });}
        catch(e){await supabase.storage.from('ads').remove([path,posterPath].filter(Boolean));throw e;}
      },'Reclama a fost încărcată. Fundalul blurat se generează automat pentru video vertical.');
    }
  });
}

function startPlayer(){
  const publicId=decodeURIComponent(location.pathname.split('/')[2]||'');
  if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(publicId)){
    root.innerHTML='<main class="player-empty"><h1>Linkul TV nu este valid.</h1><p>Generează un link nou din panoul de administrare.</p></main>';return;
  }
  document.body.classList.add('tv-body');
  document.title='Screenflow · TV Player';
  root.innerHTML=`<div class="tv-stage" id="tv-stage"><div class="tv-standby"><div class="tv-logo">screenflow<span>.</span></div><span class="altfel-sticker tv-sticker" aria-hidden="true">#altfel</span><div class="tv-line"></div><p>Se pregătește conținutul...</p></div></div><div class="tv-indicator" id="tv-indicator"></div>`;
  const stage=document.getElementById('tv-stage'), indicator=document.getElementById('tv-indicator');
  const posters=createPosterTransitions({stage});
  let current=[], pending=null, index=0, first=true, timer=null, token=0, sync=false, syncAnchor=0, syncOffset=0, signature="", blocked=false, lastReloadCommand=null, videoProblem='';
  let offlinePlayback=false;
  let failedMediaCount=0;
  const upstreamUrl=path=>supabase.storage.from('ads').getPublicUrl(path).data.publicUrl;
  const offline=createOfflinePlaylist({publicId,getUrl:upstreamUrl,onStatus:message=>{
    if(!indicator.textContent || indicator.textContent.startsWith('Offline:') || indicator.textContent.startsWith('Salvare offline:'))indicator.textContent=message;
  }});
  const getUrl=path=>{
    try{return offline.mediaUrl(path,offlinePlayback);}catch{return upstreamUrl(path);}
  };
  const liveSlidePlayer=createLiveSlidePlayer({supabase,publicId,fastUntil:EVENT_FAST_SYNC_UNTIL,getUrl:path=>{try{return offline.mediaUrl(path,false);}catch{return upstreamUrl(path);}}});
  const audio=createAudioPlayback({stage,indicator,getUrl});
  const smart=createSmartModePlayer({stage,indicator,getUrl,audio});
  let smartModeActive=false,interactiveLive=false;
  const experience=MEDIA_ONLY?{isActive:()=>false}:createDisplayExperience({supabaseUrl:URL,publicId,isAllowed:()=>!blocked,onActiveChange:active=>{
    clearTimeout(timer);token++;posters.reset();smart.stop();smartModeActive=false;
    audio.mediaChanged('none');
    stage.querySelectorAll('video,audio').forEach(v=>v.pause());
    if(!active){first=true;signature='';current=[];pending=null;index=0;refresh();}
  }});
  let clearPortraitBackdrop=()=>{};
  const standby=(msg='Conținutul va apărea în curând.')=>{posters.reset();clearPortraitBackdrop();clearPortraitBackdrop=()=>{};audio.mediaChanged('none');stage.innerHTML=`<div class="tv-standby"><div class="tv-logo">screenflow<span>.</span></div><span class="altfel-sticker tv-sticker" aria-hidden="true">#altfel</span><div class="tv-line"></div><p>${safe(msg)}</p></div>`;};
  const duration=a=>Math.max(3000,Math.min(3600000,(Number(a?.duration_seconds)||10)*1000));
  let lastMediaWeek=null,mediaReportPending=false,lastMediaAttempt=0;
  const reportTV=(asset,event,elapsed=0)=>{
    if(liveSlidePlayer.isActive())return;
    const device=installation(false);
    if(!device||!asset?.id)return;
    const week=String(Math.floor((Date.now()+3*86400000)/(7*86400000)));
    const weeklyKey='screenflow:weekly-media:'+device.id;
    if(MEDIA_ONLY){
      if(event==='started'||mediaReportPending||lastMediaWeek===week||Date.now()-lastMediaAttempt<30*60*1000)return;
      try{if(localStorage.getItem(weeklyKey)===week){lastMediaWeek=week;return;}}catch{}
      mediaReportPending=true;lastMediaAttempt=Date.now();
    }
    supabase.rpc('log_screenflow_tv_media',{
      p_installation_id:device.id,p_secret:device.secret,p_asset_id:asset.id,
      p_event_name:event,p_duration_ms:Math.max(0,Math.min(3600000,Math.round(elapsed)||0))
    }).then(({error,data})=>{
      if(MEDIA_ONLY&&!error&&data===true){
        lastMediaWeek=week;
        try{localStorage.setItem(weeklyKey,week);}catch{}
      }
    }).catch(()=>{}).finally(()=>{mediaReportPending=false;});
  };
  const retryMedia=(my,reason)=>{
    if(my!==token||blocked)return;
    clearTimeout(timer);
    failedMediaCount=Math.min(6,failedMediaCount+1);
    reportTV(current[index],'failed');
    videoProblem=reason;
    indicator.textContent=reason+' · reîncercare automată';
    timer=setTimeout(()=>{if(my===token)next();},mediaRetryDelayMs(failedMediaCount));
  };
  const next=()=>{
    if(blocked)return;
    clearTimeout(timer);token++;
    if(sync){align(true);return;}
    if(pending){current=pending;pending=null;index=0;}
    else index=(index+1)%Math.max(current.length,1);
    play();
  };
  function align(force=false){
    if(blocked||!sync||!current.length)return;
    const length=current.reduce((sum,a)=>sum+duration(a),0);
    if(!length)return;
    let t=((Date.now()+syncOffset-syncAnchor)%length+length)%length;
    let wanted=0;
    while(wanted<current.length-1 && t>=duration(current[wanted])){t-=duration(current[wanted]);wanted++;}
    const remain=Math.max(300,duration(current[wanted])-t);
    if(force||index!==wanted||(!stage.querySelector('.tv-media')&&!posters.isLoading())){index=wanted;play(t,remain);return;}
    const v=stage.querySelector('video');
    if(v && v.readyState>=1 && Number.isFinite(v.duration) && Math.abs(v.currentTime-t/1000)>1.5){
      try{v.currentTime=Math.min(t/1000,Math.max(0,v.duration-0.1));}catch{}
    }
    clearTimeout(timer);timer=setTimeout(next,remain);
  }
  function play(offset=0,remaining=null){
    if(blocked||experience.isActive())return;
    clearTimeout(timer);clearPortraitBackdrop();clearPortraitBackdrop=()=>{};const my=++token;
    if(!current.length){standby();return;}
    const a=current[index];if(!a){index=0;play();return;}
    const url=getUrl(a.storage_path);
    if(a.kind==='image'){
      let imageReadyAt=0;
      const video=stage.querySelector('video');if(video)video.pause();
      videoProblem='';audio.mediaChanged('image');
      // Synchronized screens keep the shared clock; other screens start the
      // poster's full display time only when the image is ready to be shown.
      timer=setTimeout(()=>{if(my===token){if(imageReadyAt)reportTV(a,'completed',Date.now()-imageReadyAt);next();}},sync?(remaining??duration(a)):15000);
      posters.show(url,{
        onReady:()=>{
          if(my!==token)return;
          failedMediaCount=0;
          imageReadyAt=Date.now();reportTV(a,'started');
          if(!sync){clearTimeout(timer);timer=setTimeout(()=>{if(my===token){reportTV(a,'completed',Date.now()-imageReadyAt);next();}},duration(a));}
          const upcoming=pending?.[0]||current[(index+1)%current.length];
          posters.preload(upcoming?.kind==='image'?getUrl(upcoming.storage_path):null);
        },
        onError:()=>retryMedia(my,'Imagine indisponibilă')
      });
    } else if(a.kind==='video'){
      posters.reset();
      stage.innerHTML='<video class="tv-media" playsinline preload="auto"></video>';
      const video=stage.querySelector('video');video.src=url;
      const beganAt=Date.now();let firstVideoFrame=true,videoStartedAt=0;
      let waitTimer=null;
      const watchBuffer=()=>{
        if(waitTimer!==null)return;
        waitTimer=setTimeout(()=>{waitTimer=null;retryMedia(my,'Video blocat la încărcare');},VIDEO_BUFFER_TIMEOUT_MS);
      };
      const clearBufferWatch=()=>{clearTimeout(waitTimer);waitTimer=null;};
      videoProblem='';
       clearPortraitBackdrop=attachPortraitBackdrop(stage,video,a.blur_background_path?getUrl(a.blur_background_path):null);
      if(sync)video.onloadedmetadata=()=>{
        if(my!==token||blocked)return;
        // Seek using current server time, not the offset from before buffering:
        // slow TV decoders otherwise remain several seconds behind.
        const total=current.reduce((sum,item)=>sum+duration(item),0);
        const elapsed=((Date.now()+syncOffset-syncAnchor)%total+total)%total;
        const before=current.slice(0,index).reduce((sum,item)=>sum+duration(item),0);
        const into=elapsed-before;
        if(into<0||into>=duration(a)){align(true);return;}
        try{video.currentTime=Math.max(0,Math.min(into/1000,video.duration-0.1));}catch{}
      };
      video.onwaiting=()=>{if(my===token){indicator.textContent='Videoclipul se încarcă…';videoProblem='Video: buffering';watchBuffer();}};
      video.onstalled=()=>{if(my===token){indicator.textContent='Video: conexiune lentă sau fișier greu';videoProblem='Video: stalled';watchBuffer();}};
      video.onplaying=()=>{if(my===token){clearBufferWatch();failedMediaCount=0;indicator.textContent='';if(firstVideoFrame){firstVideoFrame=false;videoStartedAt=Date.now();reportTV(a,'started');const delay=Date.now()-beganAt;videoProblem=delay>2500?'Video: pornire în '+(delay/1000).toFixed(1)+' secunde':'';}else videoProblem='';if(sync)align();}};
      video.onended=()=>{if(my===token){clearBufferWatch();if(videoStartedAt)reportTV(a,'completed',Date.now()-videoStartedAt);next();}};
      video.onerror=()=>{if(my===token){clearBufferWatch();retryMedia(my,'Video: eroare codec/rețea');}};
      watchBuffer(); // Detect a blank screen even if the browser never fires waiting/stalled.
      audio.prepareVideo(video).catch(()=>{if(my===token){clearBufferWatch();retryMedia(my,'Redarea video a fost blocată');}});
      timer=setTimeout(()=>{if(my===token)next();},remaining??60*60*1000);
    } else next();
  }
  function offlineScheduleOpen(data){
    if(!data.schedule_enabled)return true;
    const open=String(data.schedule_open_time||'15:00').slice(0,5);
    const close=String(data.schedule_close_time||'02:00').slice(0,5);
    let now;
    try {
      const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Bucharest',
        hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
      const hour=parts.find(p=>p.type==='hour')?.value||'00';
      const minute=parts.find(p=>p.type==='minute')?.value||'00';
      now=hour+':'+minute;
    }catch {
      const date=new Date();
      now=String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0');
    }
    if(open===close)return true;
    return open<close?(now>=open&&now<close):(now>=open||now<close);
  }
  function applyManifest(data,isOffline=false) {
    if(!data){standby('Televizorul nu există. Verifică linkul din panoul admin.');indicator.textContent='Ecran necunoscut';return;}
    if(!isOffline){
      const reload=String(data.reload_requested_at||'');
      if(lastReloadCommand===null)lastReloadCommand=reload;
      else if(reload && reload!==lastReloadCommand){location.reload();return;}
    }
    const allowed=data.playback_enabled!==false
      &&(isOffline?offlineScheduleOpen(data):data.schedule_open!==false);
    if(!allowed){
      if(!blocked){
        blocked=true;clearTimeout(timer);token++;
        smart.stop();smartModeActive=false;
        const video=stage.querySelector('video');if(video)video.pause();
        standby(data.playback_enabled===false?'Redare pusă pe pauză din Admin.':'În afara programului locației.');
        indicator.textContent=data.playback_enabled===false?'PAUZĂ DIN ADMIN':'PROGRAM ÎNCHIS';
      }
      return;
    }
    if(blocked){blocked=false;first=true;signature='';current=[];pending=null;index=0;}
    if(experience.isActive())return;
    audio.applySettings(MEDIA_ONLY?{...data,background_audio_enabled:false,video_audio_enabled:false}:data);
    interactiveLive=!MEDIA_ONLY&&['vote','karaoke'].includes(data.display_mode);
    const smartNow=!MEDIA_ONLY&&smart.show(data,syncOffset);
    if(smartNow){
      if(!smartModeActive){posters.reset();clearPortraitBackdrop();clearPortraitBackdrop=()=>{};}
      if(!smartModeActive){
        clearTimeout(timer);token++;current=[];pending=null;index=0;
        first=true;signature='';smartModeActive=true;
      }
      return;
    }
    if(smartModeActive){
      smart.stop();smartModeActive=false;
      first=true;signature='';current=[];pending=null;index=0;
    }
    const items=(Array.isArray(data.items)?data.items:[]).filter(a=>!MEDIA_ONLY||a.kind==='image');
    if(!isOffline)indicator.textContent='';
    const newSync=Boolean(data.synchronized&&data.sync_anchor),newAnchor=Date.parse(data.sync_anchor||'');
    const newSignature=JSON.stringify({items,newSync,anchor:data.sync_anchor});
    if(first||newSignature!==signature){
      const wasFirst=first;first=false;signature=newSignature;sync=newSync;
      syncAnchor=Number.isFinite(newAnchor)?newAnchor:0;
      if(sync){current=items;pending=null;align(true);}
      else if(wasFirst||!current.length){current=items;index=0;play();}
      else pending=items;
    }else if(sync)align();
  }
  let refreshing=false;
  async function refresh(){
    if(refreshing)return;refreshing=true;
    try {
      const controller=new AbortController();
      const requestTimeout=setTimeout(()=>controller.abort(),9000);
      let response;
      try{
        response=await supabase.rpc('get_screen_manifest',{screen_public_id:publicId})
          .abortSignal(controller.signal);
      }finally{clearTimeout(requestTimeout);}
      const {data,error}=response;
      if(error)throw error;
      const now=Date.now(),stamp=Date.parse(data?.server_time);
      if(Number.isFinite(stamp))syncOffset=stamp-now;
      if(offlinePlayback){
        offlinePlayback=false;smart.stop();smartModeActive=false;
        clearTimeout(timer);token++;current=[];pending=null;index=0;
        first=true;signature='';
      }
      applyManifest(data);
      // Cache complete media after rendering begins; no partial playlist replaces
      // the previous offline version if a download fails.
      if(data&&data.playback_enabled!==false){
        offline.warm(data,syncOffset).catch(e=>console.warn('Offline cache',e?.message));
      }
    }catch(e){
      const stored=offline.saved();
      if(stored?.manifest){
        if(!offlinePlayback){
          const ready=await offline.prepareOfflineMedia(stored.manifest);
          if(!ready){
            indicator.textContent='Internet indisponibil · fișierele offline lipsesc sau au fost șterse';
            if(first)standby('Nu există încă o copie locală validă a reclamelor.');
            return;
          }
          // Switch the media source ONCE when cloud access is lost.
          offlinePlayback=true;
          smart.stop();smartModeActive=false;
          clearTimeout(timer);token++;
          current=[];pending=null;index=0;signature='';first=true;
        }
        syncOffset=Number(stored.serverOffset)||0;
        applyManifest(stored.manifest,true);
        if(!blocked)indicator.textContent='OFFLINE · Redare din memoria TV';
      }else {
        indicator.textContent='Internet indisponibil · nu avem încă un playlist salvat integral';
        // A manifest containing URLs is not a complete offline copy.
        // Do not show network-only media as an offline fallback.
        if(first)standby('Așteptăm conexiunea la internet...');
      }
    }finally{refreshing=false;}
  }
  let reporting=false;
  async function heartbeat(){
    if(reporting)return;reporting=true;
    try{
      const r=await tvPing(supabase,{asset:current[index]?.id||null,state:document.hidden?'background':(blocked?'waiting':smartModeActive||current.length?'playing':'waiting'),error:playerDiagnosticError(videoProblem,offline.currentStatus())});
      if(r?.status==='pending')location.replace('/connect');
      if(r?.status==='approved' && r.screen_public_id && r.screen_public_id!==publicId)location.replace('/play/'+r.screen_public_id);
    }catch(e){console.warn('TV heartbeat',e?.message)}
    finally{reporting=false}
  }
  refresh();heartbeat();
  if(!MEDIA_ONLY)setInterval(()=>{if(interactiveLive&&!offlinePlayback)refresh();},3000);
  // Event-night rapid manifest and heartbeat; keep media telemetry unchanged.
  let lastManifestTick=Date.now();
  setInterval(()=>{
    const now=Date.now(),period=!MEDIA_ONLY||now<EVENT_FAST_SYNC_UNTIL?15000:PLAYER_SYNC_MS;
    if(now-lastManifestTick>=period){lastManifestTick=now;refresh();}
  },15000);
  let lastHeartbeatTick=Date.now();
  setInterval(()=>{
    const now=Date.now(),period=!MEDIA_ONLY?15000:eventFastSync()?EVENT_HEARTBEAT_MS:TV_HEARTBEAT_MS;
    if(now-lastHeartbeatTick>=period){lastHeartbeatTick=now;heartbeat();}
  },15000);
  setInterval(()=>{if(sync&&!smartModeActive)align();},3000);
  window.addEventListener('online',()=>{refresh();heartbeat();});
}
