import { requestCoverFrame } from './cover-frames.js';
import { createRecommendationEngine } from './recommendations.mjs';
import { initMods, openMods, getMods, setMod } from './mods.js';
import { createMediaPlayer, prepareNextVideo, clearPreparedVideo, capabilitiesFor } from './media-player.js';
import { providerOf, providerLabel, parseMediaLink, mediaKey } from './providers.js';
import { createMediaLibrary, migrateMediaState } from './media-library.js';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>`<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const norm=s=>String(s||'').toLocaleLowerCase('ru').replaceAll('ё','е');
const number=n=>Number(n||0).toLocaleString('ru-RU');
const plural=(n,words)=>words[n%100>=11&&n%100<=14?2:n%10===1?0:n%10>=2&&n%10<=4?1:2];
const editCount=n=>`${number(n)} ${plural(n,['эдит','эдита','эдитов'])}`;
const worldCount=n=>`${number(n)} ${plural(n,['фандом','фандома','фандомов'])}`;
const clock=n=>`${Math.floor((n||0)/60)}:${String(Math.floor((n||0)%60)).padStart(2,'0')}`;
const safeURL=s=>{try{const u=new URL(s,location.origin);return ['https:','http:','blob:'].includes(u.protocol)?u.href:'';}catch{return '';}};
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
function restoreLink(item){if(!item||typeof item!=='object')return null;const parsed=parseMediaLink(item.url||(item.youtubeId?`https://www.youtube.com/watch?v=${item.youtubeId}`:''));return parsed?{...item,...parsed,id:String(item.id||`link-${parsed.provider}-${parsed.externalId}`),channel:item.channel||parsed.channel||'Добавлено тобой',channelUrl:item.channelUrl||parsed.channelUrl||'',userAdded:true}:null;}
const previous=read('mediatok.state.v2',read('kent.state.v1',{}));
const arr=x=>Array.isArray(x)?x.filter(v=>typeof v==='string'):[];
const state={liked:arr(previous.liked),saved:arr(previous.saved),following:arr(previous.following),artSaved:arr(previous.artSaved),characterSaved:arr(previous.characterSaved),comments:previous.comments&&typeof previous.comments==='object'&&!Array.isArray(previous.comments)?previous.comments:{},commentLikes:arr(previous.commentLikes),profile:{name:String(previous.profile?.name||'SultanKent'),bio:String(previous.profile?.bio||'Моя сторона интернета. Мои любимые истории.')},links:Array.isArray(previous.links)?previous.links.map(restoreLink).filter(Boolean):[],seen:arr(previous.seen),recent:arr(previous.recent),hidden:arr(previous.hidden),lastVideo:typeof previous.lastVideo==='string'?previous.lastVideo:'',background:typeof previous.background==='string'?previous.background:'',videoAliases:previous.videoAliases&&typeof previous.videoAliases==='object'&&!Array.isArray(previous.videoAliases)?previous.videoAliases:{}};
let catalog={videos:[],art:[],characters:[],wallpaperLinks:[]},uploads=[],view='home',query='',category='Все',sort='popular',shown=24,catalogPage=1,seriesFilter='',providerFilter='all',lengthFilter='all',unseenOnly=false,activeMix='',widePlayer=false,theater=false,watchedCurrent=false,wallKind='Все',savedTab='videos',selectedCharacter='',selectedWorld='',feed=[],activeIndex=0,muted=true,toastTimer,uploadFile,dialogResume=false,searchTimer,wheelAccum=0,wheelAt=0,wheelHandled=false;
const root=$('#app-view'),aside=$('#context-sidebar'),dialog=$('#app-dialog');
const categories=['Все','Аниме','Манга','Новеллы','Кино и сериалы','Игры'];
const routeNames={home:'Для тебя',feed:'Лента эдитов',catalog:'Открывай',characters:'Персонажи',character:'Персонаж',worlds:'Фандомы',world:'Твой мир',wallpapers:'Обои и арты',saved:'Моя коллекция',profile:'Мой профиль',following:'Подписки'};
let videoLibraryCache=null;
function mediaLibrary(){
 const cached=videoLibraryCache;
 if(!cached||cached.uploads!==uploads||cached.uploadCount!==uploads.length||cached.links!==state.links||cached.linkCount!==state.links.length||cached.publicVideos!==catalog.videos||cached.publicCount!==catalog.videos.length){
  const library=createMediaLibrary({uploads,links:state.links,publicVideos:catalog.videos,aliases:state.videoAliases},mediaKey);
  videoLibraryCache={...library,uploads,uploadCount:uploads.length,links:state.links,linkCount:state.links.length,publicVideos:catalog.videos,publicCount:catalog.videos.length};
  if(migrateMediaState(state,library))persist();
 }
 return videoLibraryCache;
}
const canonicalVideoId=id=>mediaLibrary().resolve(id);
const allVideos=()=>mediaLibrary().items;
const findPersonalVideo=id=>uploads.find(v=>v.id===id)||state.links.find(v=>v.id===id);
const current=()=>feed[activeIndex];
const currentComments=id=>{const key=canonicalVideoId(id);return Array.isArray(state.comments[key])?state.comments[key]:[];};
const findVideo=id=>mediaLibrary().get(id);
const artById=id=>catalog.art.find(a=>a.id===id);
const charById=id=>catalog.characters.find(c=>c.id===id);
const videoChannel=v=>v.local?state.profile.name:v.creatorKnown===false?'Автор указан в TikTok':(v.channel||'Автор эдита');
const channelKey=v=>v.local?'me':v.creatorKnown===false?null:v.channelUrl||`${providerOf(v)}:${v.channel||v.externalId||v.id}`;
const hasPoster=v=>Boolean(v.poster||v.thumbnail);
let videosBySeries=new Map(),worldList=[],artExact=new Map();
const fallbackArt=v=>artExact.get(norm(v.series))?.src;
const imgFor=v=>v.poster||v.thumbnail||v.coverArt||fallbackArt(v)||'/assets/art/fata-morgana-cover.jpg';
document.addEventListener('error',event=>{
 const img=event.target;
 if(!(img instanceof HTMLImageElement)||!img.dataset.coverArt)return;
 if(img.dataset.frameRequested)return;
 img.dataset.frameRequested="1";
 const backup=img.dataset.coverArt;
 img.style.opacity='';
 img.src=backup;
 const label=img.closest('.edit-cover')?.querySelector('.art-cover-label');
 if(label)label.hidden=false;
 if(!matchMedia('(max-width: 760px)').matches && !getMods().saver){
  requestCoverFrame(img);
 }
},true);
document.addEventListener('load',event=>{
 const img=event.target;
 if(img instanceof HTMLImageElement && img.dataset.coverArt && !img.dataset.frameRequested){
   const label=img.closest('.edit-cover')?.querySelector('.art-cover-label');
   if(label)label.hidden=true;
 }
},true);
const platformIcon=v=>{const p=providerOf(v);return p==='local'?'user':p==='tiktok'?'play':p;};
const platformTitle=p=>p==='instagram'?'Reels':p==='local'?'Мои видео':providerLabel(p);
const charImg=c=>c.image||imgFor(findVideo(c.videoId)||{})||'/assets/favicon.svg';
const cleanTitle=s=>{const raw=String(s||'');const clean=raw.replace(/#[\p{L}\p{N}_]+/gu,'').replace(/\s+/g,' ').trim();return (clean||raw.replaceAll('#',' ').replace(/\s+/g,' ').trim()).slice(0,110)||'Эдит';};
const collectionSeries=new Set(['Аниме','Манга и манхва','Кино и сериалы']);
const worldNames=()=>worldList;
let seenSource=null,seenIndex=new Set();
function hasSeen(id){if(seenSource!==state.seen){seenSource=state.seen;seenIndex=new Set(state.seen);}return seenIndex.has(id);}
function persist(){try{localStorage.setItem('mediatok.state.v2',JSON.stringify(state));}catch{toast('Хранилище браузера заполнено. Изменения работают до закрытия вкладки.');}}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),3300);}
function toggle(key,id){if(key==='liked'||key==='saved')id=canonicalVideoId(id);state[key]=state[key].includes(id)?state[key].filter(x=>x!==id):[...state[key],id];persist();}
let handledHash='',preserveCleanPath=false;
function setHash(mode='replace'){if(preserveCleanPath){preserveCleanPath=false;handledHash=location.hash;return;}const p=new URLSearchParams();p.set('view',view);if(view==='feed'&&current())p.set('v',current().id);if(view==='character')p.set('c',selectedCharacter);if(view==='world')p.set('world',selectedWorld);if(query)p.set('q',query);if(category!=='Все')p.set('cat',category);if(seriesFilter)p.set('series',seriesFilter);if(providerFilter!=='all')p.set('source',providerFilter);if(activeMix&&view==='feed')p.set('mix',activeMix);if(lengthFilter!=='all')p.set('length',lengthFilter);if(unseenOnly)p.set('unseen','1');if(sort!=='popular')p.set('sort',sort);if(view==='catalog'&&catalogPage>1)p.set('page',catalogPage);const hash=`#${p}`;const onSubpath=location.pathname!=='/'&&location.pathname!=='/index.html';if(location.hash!==hash||onSubpath)history[mode==='push'?'pushState':'replaceState'](null,'',onSubpath?`/${hash}`:hash);handledHash=location.hash;}
function updateNav(){const autoWide=view==='feed'&&providerOf(current())==='bilibili';document.body.classList.toggle('watching',view==='feed');document.body.classList.toggle('theater',view==='feed'&&theater);document.body.classList.toggle('wide-player',widePlayer||autoWide);const active=view==='catalog'||view==='world'||view==='worlds'?'home':view==='character'?'characters':view;$$('[data-view]').forEach(el=>el.classList.toggle('active',el.dataset.view===active));$('#route-label').textContent=routeNames[view]||'Для тебя';$('#sidebar-name').textContent=state.profile.name;$$('.my-avatar').forEach(el=>el.textContent=state.profile.name.charAt(0));}
const searchCache=new Map();
let searchPrepared=false;
const mixes=[
 {id:'denpa',name:'Внутри новеллы',subtitle:'Subahibi · Umineko · Fata Morgana',art:'subahibi-hero',series:['Subahibi','Umineko','The House in Fata Morgana','Higurashi','Dies Irae','Tsukihime','Muv-Luv','Rewrite','Chaos;Head','Chaos;Child','Fate/stay night','Fate','Steins;Gate']},
 {id:'literally',name:'Literally me',subtitle:'Герои, в которых узнаёшь себя',series:['Mr. Robot','American Psycho','Fight Club','Drive','Blade Runner 2049','Taxi Driver','Dexter','Disco Elysium','BoJack Horseman','True Detective']},
 {id:'will',name:'Своя воля',subtitle:'Фань Юань · Мусаси · Гатс · Субару',art:'vagabond-hero',series:['Reverend Insanity','Vagabond','Berserk','Re:Zero','Vinland Saga','Mushoku Tensei','Lord of the Mysteries']},
 {id:'mind',name:'На шаг впереди',subtitle:'Баку · Йохан · Лайт · Аянокодзи',art:'monster-hero',series:['Usogui','Monster','Death Note','Classroom of the Elite','Akagi','Code Geass','Hannibal','Better Call Saul']}
];
function indexCatalog(){
 videoLibraryCache=null;searchPrepared=false;searchCache.clear();
 videosBySeries=new Map();artExact=new Map();
 for(const a of catalog.art){const k=norm(a.work);if(k&&!artExact.has(k))artExact.set(k,a);}
 const seenWorlds=new Set();worldList=[];
 for(const v of catalog.videos){
  if(!v.character)v.character=v.series||'';
  if(v.series){
   let list=videosBySeries.get(v.series);
   if(!list){list=[];videosBySeries.set(v.series,list);}
   list.push(v);
   if(!collectionSeries.has(v.series)&&!seenWorlds.has(v.series)){seenWorlds.add(v.series);worldList.push(v.series);}
  }
 }
 mediaLibrary();
}
function ensureSearchPrepared(){
 if(searchPrepared||!catalog.videos.length)return;
 searchPrepared=true;
 const aliasesBySeries=new Map();
 for(const c of catalog.characters){
  const aliases=aliasesBySeries.get(c.series)||[];
  aliases.push(`${c.name} ${c.originalName||''} ${c.keywords||''}`);
  aliasesBySeries.set(c.series,aliases);
 }
 for(const [series,aliases] of aliasesBySeries)aliasesBySeries.set(series,aliases.join(' '));
 for(const v of catalog.videos){const aliases=aliasesBySeries.get(v.series)||'';searchCache.set(v.id,norm(`${v.title} ${v.character} ${v.series} ${v.channel||''} ${(v.tags||[]).join(' ')} ${v.keywords||''} ${aliases}`));}
}
function scheduleSearchPrep(){
 const cb=()=>ensureSearchPrepared();
 if('requestIdleCallback' in window)requestIdleCallback(cb,{timeout:1500});
 else setTimeout(cb,300);
}
function searchable(v){if(!searchPrepared)ensureSearchPrepared();return searchCache.get(v.id)||norm(`${v.title} ${v.character} ${v.series} ${v.channel||''} ${(v.tags||[]).join(' ')} ${v.keywords||''}`);}
function matches(v){
 if(providerFilter!=='all'&&providerOf(v)!==providerFilter)return false;
 if(category!=='Все'&&v.category!==category)return false;
 if(seriesFilter&&v.series!==seriesFilter)return false;
 if(lengthFilter==='30'&&(!v.durationSeconds||v.durationSeconds>30))return false;
 if(lengthFilter==='60'&&(!v.durationSeconds||v.durationSeconds>60))return false;
 if(lengthFilter==='long'&&(!v.durationSeconds||v.durationSeconds<60))return false;
 if(unseenOnly&&hasSeen(v.id))return false;
 if(!query)return true;
 return norm(query).split(/\s+/).every(w=>searchable(v).includes(w));
}
function shuffled(items){const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function compactCount(n){
 const x=Number(n)||0;
 if(x>=1e6)return `${(x/1e6).toFixed(x>=1e7?0:1).replace(/\.0$/,'')}M`;
 if(x>=1e3)return `${(x/1e3).toFixed(x>=1e5?0:1).replace(/\.0$/,'')}K`;
 return x>0?String(Math.round(x)):'';
}
function videoViews(v){return Number(v?.metrics?.views||v?.metrics?.plays||0)||0;}
function popularityScore(v){
 const m=v?.metrics;if(!m)return 0;
 const views=Number(m.views||m.plays||0)||0,likes=Number(m.likes||0)||0,shares=Number(m.shares||m.bookmarks||0)||0,comments=Number(m.comments||0)||0;
 return views+likes*12+shares*20+comments*15;
}
function ordered(items){
 const result=[...items];
 if(sort==='popular')result.sort((a,b)=>popularityScore(b)-popularityScore(a)||videoViews(b)-videoViews(a));
 if(sort==='short')result.sort((a,b)=>(a.durationSeconds||999)-(b.durationSeconds||999));
 if(sort==='name')result.sort((a,b)=>a.title.localeCompare(b.title,'ru'));
 if(sort==='fresh')result.sort((a,b)=>(b.addedAt||'').localeCompare(a.addedAt||''));
 return result;
}
function recommendationPool(){const mix=mixes.find(m=>m.id===activeMix);return ordered(allVideos().filter(v=>!state.hidden.includes(v.id)&&matches(v)&&(!mix||mix.series.includes(v.series))));}
// Use only snapshot counters from matched public archive rows. Existing personal data lives separately.
const engine=createRecommendationEngine();
let homePicks=null,homeFilterKey='';
function recommended(pool, limit){
 const loved=new Set(catalog.characters.filter(c=>state.characterSaved.includes(c.id)).map(c=>c.series));
 for(const id of [...state.liked,...state.saved]){
  const v=findVideo(id);if(v?.series)loved.add(v.series);
 }
 return engine.refresh(pool,{limit,watched:state.seen,hidden:state.hidden,favorites:loved}).videos;
}
function forYouQueue(pool=recommendationPool(), prefix=recommended(pool,24)){
 const first=new Set(prefix.map(v=>v.id));
 return [...prefix,...shuffled(pool.filter(v=>!first.has(v.id)))];
}
function refreshHome(){homePicks=null;renderView();}
function go(next,opts={}){
 if(opts.id)opts={...opts,id:canonicalVideoId(opts.id)};
 const startFromHome=view==='home'&&next==='feed'&&!opts.id&&!opts.pool;
 const initialPicks=startFromHome&&opts.keepFilter?homePicks:null;
 if(next==='feed' && view!=='feed'){
  feedOrigin=view;
  setImmersive(matchMedia('(max-width: 760px)').matches);
 }
 if(next!=='feed'){setImmersive(false);clearPreparedVideo();}
 media.dispose();view=next;
 if(view==='home')homePicks=null;
 if(!opts.keepFilter){providerFilter='all';query='';category='Все';seriesFilter='';lengthFilter='all';unseenOnly=false;activeMix='';$('#search').value='';syncSearchClear();}
 shown=24;catalogPage=Math.max(1,Math.floor(Number(opts.page)||1));
 if(opts.character)selectedCharacter=opts.character;if(opts.world)selectedWorld=opts.world;
 updateNav();
 if(view==='feed'){feed=opts.pool||(!activeMix&&(sort==='curated'||sort==='popular')?forYouQueue(recommendationPool(),initialPicks??undefined):recommendationPool());activeIndex=opts.id?Math.max(0,feed.findIndex(v=>v.id===opts.id)):0;setHash(opts.replace?'replace':'push');renderFeed();}
 else{renderView();setHash(opts.replace?'replace':'push');}
 window.scrollTo({top:0,behavior:'instant'});
}
function openMix(id){const mix=mixes.find(m=>m.id===id);if(!mix)return;const pool=shuffled(catalog.videos.filter(v=>mix.series.includes(v.series)&&!state.hidden.includes(v.id)));activeMix=id;providerFilter='all';query='';category='Все';seriesFilter='';lengthFilter='all';unseenOnly=false;go('feed',{pool,keepFilter:true});}
function seriesSelect(){const worlds=worldNames().filter(n=>category==='Все'||(videosBySeries.get(n)||[]).some(v=>v.category===category));return `<select class="sort-select" id="series-select" aria-label="Фандом"><option value="">Все фандомы</option>${worlds.map(n=>`<option value="${esc(n)}" ${seriesFilter===n?'selected':''}>${esc(n)}</option>`).join('')}</select>`;}
function markWatched(){if(watchedCurrent||!current())return;watchedCurrent=true;const id=current().id;state.seen=[id,...state.seen.filter(x=>x!==id)];state.recent=[id,...state.recent.filter(x=>x!==id)].slice(0,200);state.lastVideo=id;persist();const count=$('#watched-total');if(count)count.textContent=number(state.seen.filter(id=>findVideo(id)).length);}
function mixCards(){return `<div class="mix-grid">${mixes.map(m=>{let total=0,first=null;for(const s of m.series){const list=videosBySeries.get(s);if(list?.length){total+=list.length;if(!first)first=list[0];}}return `<button class="mix-card" data-mix="${m.id}"><img src="${esc(artById(m.art)?.src||imgFor(first||{}))}" alt="" loading="lazy" decoding="async"><span class="mix-kicker">ПОДБОРКА · ${number(total)}</span><strong>${m.name}</strong><small>${m.subtitle}</small><span class="mix-play">${icon('play')}</span></button>`;}).join('')}</div>`;}
function providerRow(compact=false){const all=allVideos(),providers=['all','tiktok','bilibili','instagram','youtube',...(uploads.length?['local']:[])];return `<div class="provider-row ${compact?'compact':''}" aria-label="Платформы">${providers.map(p=>{const total=compact?0:p==='all'?all.length:all.filter(v=>providerOf(v)===p).length;return `<button class="provider-chip ${providerFilter===p?'active':''}" data-provider="${p}" aria-pressed="${providerFilter===p}">${icon(p==='all'?'grid':p==='local'?'user':p==='tiktok'?'bolt':p)}<span>${p==='all'?'Все':p==='tiktok'?'Короткие':platformTitle(p)}</span>${compact?'':`<small>${number(total)}</small>`}</button>`;}).join('')}</div>`;}
function filterRow(){return `<div class="filter-row" aria-label="Категории">${categories.map(c=>`<button class="filter-chip ${c===category?'active':''}" data-category="${esc(c)}" aria-pressed="${c===category}">${esc(c==='Кино и сериалы'?'Кино и сериалы':c)}</button>`).join('')}</div>`;}
function sectionTitle(title,count,action,label='Смотреть все'){return `<div class="section-title"><div><h2>${esc(title)}</h2>${count!==undefined?`<span class="count">${count}</span>`:''}</div>${action?`<button data-view="${action}">${label}</button>`:''}</div>`;}
function empty(symbol,title,text,button='Открыть ленту',action='feed'){return `<div class="empty-state">${icon(symbol)}<h3>${esc(title)}</h3><p>${esc(text)}</p><button class="primary-button" data-view="${action}">${esc(button)}</button></div>`;}
function videoGrid(items){return `<div class="edit-grid">${items.map(v=>{const p=providerOf(v),fallback=v.coverArt||fallbackArt(v)||'/assets/art/fata-morgana-cover.jpg';const src=!hasPoster(v)&&/^\d{16,22}$/.test(v.tiktokId)?`/api/cover/tiktok/${v.tiktokId}`:imgFor(v),viewsStr=compactCount(videoViews(v));return `<article class="edit-tile"><button class="edit-cover" data-video="${esc(v.id)}" style="--cover-bg:url('${esc(fallback)}')" aria-label="Смотреть: ${esc(cleanTitle(v.title))}"><img src="${esc(src)}" referrerpolicy="no-referrer" ${v.coverArt?`data-cover-art="${esc(v.coverArt)}" ${v.tiktokId||v.instagramId?`data-cover-provider="${p}" data-cover-id="${esc(v.tiktokId||v.instagramId)}"`:''}`:''} alt="${esc(v.character||v.series)}" loading="lazy" decoding="async" width="300" height="400"><span class="tile-category">${esc(v.category)}</span>${p!=='tiktok'?`<span class="tile-platform platform-${p}" title="${esc(providerLabel(p))}">${icon(platformIcon(v))}${esc(platformTitle(p))}</span>`:''}${v.coverArt?`<span class="art-cover-label" hidden>${esc(v.coverLabel||'Обложка фандома')}</span>`:''}<span class="cover-play">${icon('play')}</span><span class="tile-bottom"><strong>${esc(v.character||v.series||'Мой эдит')}</strong><span>${icon('play')}${v.durationSeconds?clock(v.durationSeconds):'EDIT'}${viewsStr?` <span>·</span> ${viewsStr}`:''} <span>·</span> ${esc(v.series||'Своя история')}</span></span></button><button class="tile-save ${state.saved.includes(canonicalVideoId(v.id))?'saved':''}" data-save-video="${esc(canonicalVideoId(v.id))}" aria-label="${state.saved.includes(canonicalVideoId(v.id))?'Убрать из коллекции':'Сохранить эдит'}" aria-pressed="${state.saved.includes(canonicalVideoId(v.id))}">${icon('bookmark')}</button><div class="tile-meta"><span><strong>${esc(cleanTitle(v.title))}</strong><small>${esc(videoChannel(v))}</small></span>${p!=='tiktok'?`<span class="tile-source" title="${esc(providerLabel(p))}">${icon(platformIcon(v))}</span>`:''}</div>${v.local||v.userAdded?`<button class="remove-upload" data-remove-upload="${esc(v.id)}" aria-label="Удалить своё видео">${icon('trash')}</button>`:''}</article>`;}).join('')}</div>`;}
function worldArt(name,portrait=false){const n=norm(name);const a=catalog.art.find(a=>norm(a.work)===n&&a.kind===(portrait?'portrait':'landscape'))||artExact.get(n)||catalog.art.find(a=>norm(a.work).includes(n)||n.includes(norm(a.work)));return a?.src||imgFor((videosBySeries.get(name)||[])[0]||{});}
function renderSidebar(){const names=['Subahibi','Reverend Insanity','Mushoku Tensei','Umineko'];$('#world-links').innerHTML=names.map(name=>`<button class="world-link" data-world="${esc(name)}"><img src="${esc(worldArt(name,true))}" referrerpolicy="no-referrer" alt="" width="31" height="31"><span>${esc(name)}</span><i></i></button>`).join('');$('#world-count').textContent=worldNames().length;}
function modsAside(){return `<section class="aside-mod"><span class="eyebrow">MEDIATOK LAB</span><h3>Твои правила.<br>Твоя реальность.</h3><p>Автосвайп, чистый просмотр<br>и ещё немного магии.</p><button data-action="mods">Открыть моды${icon('settings')}</button><span class="mod-orbit">✦</span></section>`;}
function renderContext(){
 if(!['home','feed'].includes(view)){aside.hidden=true;$('.workspace').classList.add('wide');return;}
 aside.hidden=false;$('.workspace').classList.remove('wide');
 if(view==='feed'){
  const picks=Array.from({length:Math.min(5,Math.max(0,feed.length-1))},(_,i)=>feed[(activeIndex+i+1)%feed.length]);
  aside.innerHTML=`<div class="queue-header"><span class="eyebrow">ТВОЯ ЛЕНТА</span><h2>Дальше — больше.</h2><p>${editCount(feed.length)} в этой подборке</p></div><div class="next-queue">${picks.map((v,i)=>`<button class="queue-item" data-video="${esc(v.id)}"><span class="queue-number">${i+1}</span><img src="${esc(imgFor(v))}" referrerpolicy="no-referrer" alt="" loading="lazy"><span><strong>${esc(cleanTitle(v.title))}</strong><small>${esc(v.series)}</small><i><span class="queue-source">${esc(platformTitle(providerOf(v)))}</span> · ${v.durationSeconds?clock(v.durationSeconds):esc(videoChannel(v))}</i></span>${icon('play')}</button>`).join('')}</div><div class="watch-preferences">${quickSwitch('autoScroll','Автопереход','down')}${quickSwitch('saver','Экономия трафика','bolt')}<button class="quick-switch" data-action="toggle-unseen" role="switch" aria-checked="${unseenOnly}">${icon('spark')}<span>Только новые для меня</span><i class="toggle"></i></button></div><div class="watch-stats"><span><strong id="watched-total">${number(state.seen.filter(id=>findVideo(id)).length)}</strong>просмотрено</span><span><strong>${number(state.saved.length)}</strong>сохранено</span><button data-action="mods">${icon('settings')}Все моды</button></div><button class="quiet-link" data-view="catalog">Открыть весь каталог ${icon('grid')}</button>`;
  return;
 }
 const featured=catalog.characters.find(c=>c.name.includes('Рудеус'))||catalog.characters[0];
 const others=catalog.characters.filter(c=>c.id!==featured?.id&&/Юки|Фань|Беатриче/.test(c.name)).slice(0,3);
 aside.innerHTML=`<section class="aside-block"><div class="aside-heading"><h2>В центре внимания</h2>${icon('spark')}</div>${featured?`<button class="feature-character" data-character="${featured.id}"><img src="${esc(charImg(featured))}" alt="${esc(featured.name)}"><span class="character-label">ТВОЯ НОВАЯ ФИКСАЦИЯ</span><div><strong>${esc(featured.name)}</strong><p>${esc(featured.series)}</p></div></button>`:''}${others.map(c=>`<button class="small-character" data-character="${c.id}"><img src="${esc(charImg(c))}" alt="" loading="lazy"><span><strong>${esc(c.name)}</strong><small>${esc(c.series)}</small></span><span class="mini-number">${catalog.videos.filter(v=>v.series===c.series).length}</span></button>`).join('')}</section>${modsAside()}<section><div class="aside-heading"><h2>В какой ты эре?</h2>${icon('spark')}</div><div class="tag-cloud">${['Subahibi','Fang Yuan','Umineko','Re:Zero','Berserk','Disco Elysium'].map(t=>`<button data-search="${esc(t)}">#${esc(t.replaceAll(' ',''))}</button>`).join('')}</div></section>`;
}
function quickSwitch(key,label,symbol){return `<button class="quick-switch" data-toggle-mod="${key}" role="switch" aria-checked="${getMods()[key]}">${icon(symbol)}<span>${label}</span><i class="toggle"></i></button>`;}
function renderHome(){
 const items=recommendationPool();
 const filterKey=JSON.stringify([providerFilter,category,seriesFilter,lengthFilter,unseenOnly,query]);
 if(homeFilterKey!==filterKey){homeFilterKey=filterKey;homePicks=null;}
 homePicks??=recommended(items,12);
 const last=findVideo(state.lastVideo);
 root.innerHTML=`<div class="page-intro"><div><h1>Твоя сторона интернета<span class="accent-dot">.</span></h1><p>Эдиты, которые хочется пересматривать.</p></div><span class="catalog-badge">${icon('spark')}${editCount(catalog.videos.length)}</span></div><section class="hero"><img src="${esc(artById('subahibi-hero')?.src||worldArt('Subahibi'))}" alt="Официальный арт Subahibi — Юки Минаками" fetchpriority="high"><div class="hero-content"><div class="hero-kicker">${icon('spark')} MADE FOR YOUR OBSESSION</div><h2>Всё, что ты<br>называешь <em>пиком.</em></h2><p>${worldCount(worldNames().length)}. Любимые персонажи.<br>Твоя собственная бесконечная лента.</p><div class="hero-actions"><button class="primary-button" data-action="start-home-feed">${icon('play')}Включить медиаток</button><button class="text-button" data-action="random-feed">${icon('shuffle')}Перемешать</button></div></div><span class="hero-sticker">MEDIATOK COLLECTION</span><button class="hero-caption" data-world="Subahibi">SUBAHIBI · KEROQ / FRONTWING</button></section><div class="mobile-quick-links" aria-label="Быстрые разделы"><button data-view="worlds">${icon('compass')}<span>Фандомы · ${worldNames().length}</span></button><button data-view="catalog">${icon('grid')}<span>Каталог</span></button><button data-view="saved">${icon('bookmark')}<span>Коллекция${state.saved.length?` · ${state.saved.length}`:''}</span></button></div>${last?`<button class="continue-card" data-video="${esc(last.id)}"><img src="${esc(imgFor(last))}" referrerpolicy="no-referrer" alt="" loading="lazy"><span><small>ПРОДОЛЖИТЬ СМОТРЕТЬ</small><strong>${esc(cleanTitle(last.title))}</strong></span>${icon('play')}</button>`:''}${sectionTitle('Выбирай настроение',undefined,'worlds',`Все фандомы (${worldNames().length})`)} ${mixCards()}${providerRow()}${filterRow()}<div class="section-title home-recommendations-title"><div><h2>${esc(category==='Все'?'На повторе':category)}</h2><span class="count">${number(items.length)}</span></div><div class="home-recommendation-actions"><button data-action="refresh-home">${icon('shuffle')} Обновить рекомендации</button><button data-view="catalog">Весь каталог</button></div></div><div id="home-recommendations">${homePicks.length?videoGrid(homePicks):empty('search','Пока тихо','Попробуй другой фильтр.','Все эдиты','catalog')}</div>`;
 if(!document.hidden&&!getMods().saver&&!navigator.connection?.saveData&&homePicks.length){
  warmTikTokPlayer();
  for(const pick of homePicks.slice(0,2)){
   if(providerOf(pick)==='tiktok'&&/^\d{16,22}$/.test(pick.tiktokId)){const im=new Image();im.src=`/api/cover/tiktok/${pick.tiktokId}`;}
   else void prepareNextVideo(pick,{bufferMedia:pick===homePicks[0]});
  }
 }
}
function renderCatalog(){
 const items=ordered(allVideos().filter(matches)),pageSize=24,totalPages=Math.max(1,Math.ceil(items.length/pageSize));catalogPage=Math.min(catalogPage,totalPages);
 const start=(catalogPage-1)*pageSize;
 const biliSearchUrl=query?`https://search.bilibili.com/video?keyword=${encodeURIComponent(`${query} MAD`)}&order=click`:'';
 const liveSearchBtn=query?`<a class="filter-toggle bili-live-btn" href="${esc(biliSearchUrl)}" target="_blank" rel="noopener noreferrer">${icon('bilibili')}Найти на Bilibili ${icon('external')}</a>`:'';
 root.innerHTML=`<div class="page-heading catalog-heading"><div><span class="eyebrow">MEDIATOK ARCHIVE</span><h1>${query?`Поиск: «${esc(query)}»`:'Здесь есть твой следующий эдит.'}</h1><p>${editCount(items.length)} · ${worldCount(new Set(items.map(v=>v.series).filter(name=>name&&!collectionSeries.has(name))).size)}</p></div><button class="primary-button" data-action="play-results">${icon('shuffle')}Смотреть подборку</button></div>${providerRow()}${filterRow()}<div class="catalog-filters">${seriesSelect()}<select class="sort-select" id="length-select" aria-label="Длительность"><option value="all">Любая длина</option><option value="30" ${lengthFilter==='30'?'selected':''}>До 30 секунд</option><option value="60" ${lengthFilter==='60'?'selected':''}>До минуты</option><option value="long" ${lengthFilter==='long'?'selected':''}>От минуты</option></select><select class="sort-select" id="sort-select" aria-label="Сортировка эдитов"><option value="popular" ${sort==='popular'?'selected':''}>Сначала популярные</option><option value="curated" ${sort==='curated'?'selected':''}>Подобрано для тебя</option><option value="short" ${sort==='short'?'selected':''}>Сначала короткие</option><option value="name" ${sort==='name'?'selected':''}>По названию</option></select><button class="filter-toggle ${unseenOnly?'active':''}" data-action="toggle-unseen" aria-pressed="${unseenOnly}">${icon('spark')}Не смотрел</button>${liveSearchBtn}</div>${items.length?videoGrid(items.slice(start,start+pageSize)):(query?`<div class="empty-state">${icon('search')}<h3>В каталоге пока нет «${esc(query)}»</h3><p>Открой поиск на Bilibili и вставь любую ссылку <code>BV…</code> прямо в Mediatok.</p><div class="hero-actions"><a class="primary-button" href="${esc(biliSearchUrl)}" target="_blank" rel="noopener noreferrer">${icon('bilibili')}Искать на Bilibili ${icon('external')}</a><button class="secondary-button" data-action="upload">${icon('plus')}Добавить ссылку BV…</button></div></div>`:empty('search','Эдиты не найдены','Измени фандом, длительность или поисковый запрос.','Сбросить фильтры','catalog'))}${totalPages>1?`<nav class="catalog-pagination" aria-label="Страницы каталога"><button class="secondary-button" data-page="${catalogPage-1}" ${catalogPage===1?'disabled':''}>Назад</button><span>Страница <strong>${catalogPage}</strong> из ${totalPages}<small>${start+1}–${Math.min(start+pageSize,items.length)} из ${number(items.length)}</small></span><button class="secondary-button" data-page="${catalogPage+1}" ${catalogPage===totalPages?'disabled':''}>Дальше</button></nav>`:''}`;
}
function renderCharacters(){const list=catalog.characters.filter(c=>(category==='Все'||c.category===category)&&(!query||norm(`${c.name} ${c.originalName} ${c.series} ${c.keywords}`).includes(norm(query))));root.innerHTML=`<div class="page-heading"><span class="eyebrow">FICTION LIVES HERE</span><h1>Те самые персонажи.</h1><p>Твоя фиксация заслуживает отдельной страницы. Выбирай героя и погружайся в его мир.</p></div>${filterRow()}${list.length?`<div class="character-grid">${list.map(c=>`<button class="character-card" data-character="${c.id}"><span class="character-portrait"><img src="${esc(charImg(c))}" alt="${esc(c.name)}" loading="lazy"><span>${esc(c.category)}</span></span><strong>${esc(c.name)}</strong><small>${esc(c.series)}</small></button>`).join('')}</div>`:empty('user','Герой не найден','Выбери другую категорию.','Все персонажи','characters')}`;}
function entityVideos(c){return c?(videosBySeries.get(c.series)||[]):[];}
function worldEdits(items,series){const top=[...items].sort((a,b)=>popularityScore(b)-popularityScore(a)||videoViews(b)-videoViews(a));return `${videoGrid(top.slice(0,24))}${items.length>24?`<button class="secondary-button world-more" data-catalog-world="${esc(series)}">Все ${editCount(items.length)} ${icon('grid')}</button>`:''}`;}
function renderCharacter(){const c=charById(selectedCharacter);if(!c){go('characters');return;}const items=entityVideos(c),art=catalog.art.filter(a=>norm(a.work).includes(norm(c.series))||norm(c.series).includes(norm(a.work)));root.innerHTML=`<section class="character-hero"><img class="portrait" src="${esc(charImg(c))}" alt="${esc(c.name)}"><div><span class="eyebrow">${esc(c.category)} · ${esc(c.series)}</span><h1>${esc(c.name)}</h1><span class="original-name">${esc(c.originalName||'')}</span><p>${esc(c.description||'История, к которой возвращаются. Эдиты, арты и всё, что создаёт её настроение.')}</p><div class="hero-actions"><button class="primary-button" data-world-feed="${esc(c.series)}">${icon('play')}Смотреть эдиты</button><button class="secondary-button" data-save-character="${c.id}" aria-pressed="${state.characterSaved.includes(c.id)}">${icon('heart')}${state.characterSaved.includes(c.id)?'В любимых':'Любимый герой'}</button></div></div></section>${sectionTitle('Этот мир в эдитах',items.length)}${items.length?worldEdits(items,c.series):empty('play','История продолжается','Добавь свой эдит по этому персонажу.','Вся лента','feed')}${art.length?`${sectionTitle('Атмосфера и арты',art.length)}${wallpaperGrid(art)}`:''}`;}
function renderWorlds(){const names=worldNames().filter(n=>!query||norm(n).includes(norm(query)));root.innerHTML=`<div class="page-heading"><span class="eyebrow">CHOOSE YOUR UNIVERSE</span><h1>Один клик. Другой мир.</h1><p>Визуальные новеллы, манга, аниме и кино. Всё, что делает твой медиаток твоим.</p></div><div class="world-grid">${names.map(n=>{const list=videosBySeries.get(n)||[];return `<button class="world-card" data-world="${esc(n)}"><img src="${esc(worldArt(n))}" referrerpolicy="no-referrer" alt="" loading="lazy" decoding="async"><div><strong>${esc(n)}</strong><small>${editCount(list.length)} · ${esc(list[0]?.category||'')}</small></div></button>`;}).join('')}</div>`;}
function renderWorld(){const items=videosBySeries.get(selectedWorld)||[];const arts=catalog.art.filter(a=>norm(a.work).includes(norm(selectedWorld))||norm(selectedWorld).includes(norm(a.work)));root.innerHTML=`<div class="page-heading"><span class="eyebrow">WELCOME TO THE FANDOM</span><h1>${esc(selectedWorld)}</h1><p>${editCount(items.length)} по твоей любимой истории.</p></div><button class="primary-button" data-world-feed="${esc(selectedWorld)}">${icon('play')}Смотреть подряд</button>${sectionTitle('В твоём фандоме',items.length)}${items.length?worldEdits(items,selectedWorld):empty('play','Эдиты ещё появятся','Пока можно рассмотреть арты этого мира.','Вся лента','feed')}${arts.length?`${sectionTitle('Арты и атмосфера',arts.length)}${wallpaperGrid(arts)}`:''}`;}
function wallpaperGrid(items){return `<div class="wallpaper-grid ${wallKind==='Постеры'?'portraits':''}">${items.map(a=>`<article class="wallpaper-card ${wallKind==='Постеры'?'portrait':''}"><button class="wallpaper-image" data-art="${a.id}" aria-label="Рассмотреть: ${esc(a.title)}"><img src="${esc(a.src)}" alt="${esc(a.title)}" loading="lazy" width="${a.width}" height="${a.height}"><span class="resolution">${a.width} × ${a.height}</span></button><div class="wallpaper-meta"><span><strong>${esc(a.work)}</strong><small>${a.kind==='wallpaper'?'Обои':a.kind==='portrait'?'Официальный постер':a.kind==='landscape'?'Панорамный арт':'Иллюстрация'}</small></span><button data-save-art="${a.id}" aria-label="Сохранить арт" aria-pressed="${state.artSaved.includes(a.id)}" class="${state.artSaved.includes(a.id)?'saved':''}">${icon(state.artSaved.includes(a.id)?'check':'bookmark')}</button></div></article>`).join('')}</div>`;}
function renderWallpapers(){const items=catalog.art.filter(a=>(wallKind==='Все'||(wallKind==='Обои'?a.kind==='wallpaper':wallKind==='Постеры'?a.kind==='portrait':a.kind==='landscape'||a.kind==='scene'))&&(!query||norm(`${a.work} ${a.character} ${a.title}`).includes(norm(query))));root.innerHTML=`<div class="page-heading"><span class="eyebrow">MAKE IT YOUR REALITY</span><h1>Твой экран. Твоя эстетика.</h1><p>Официальные арты, панорамы и обои. Рассмотри детали, сохрани любимое или поставь фоном Mediatok.</p></div><div class="page-controls"><div class="filter-row">${['Все','Обои','Панорамы','Постеры'].map(k=>`<button class="filter-chip ${wallKind===k?'active':''}" data-wall-kind="${k}">${k}</button>`).join('')}</div>${state.background?'<button class="secondary-button" data-action="reset-background">Сбросить фон сайта</button>':''}</div>${items.length?wallpaperGrid(items):empty('image','Ничего не нашлось','Попробуй другой фильтр.','Все арты','wallpapers')}<div class="section-title"><div><h2>Больше обоев у авторов</h2></div></div><div class="wallpaper-source-links">${catalog.wallpaperLinks.map(l=>`<a class="secondary-button" href="${esc(safeURL(l.sourceUrl||l.url))}" target="_blank" rel="noopener noreferrer">${icon('external')}${esc(l.title||l.work)}</a>`).join('')}</div>`;}
function renderSaved(){
 const all=allVideos();const items=savedTab==='history'?state.recent.map(findVideo).filter(Boolean):all.filter(v=>state[savedTab==='liked'?'liked':'saved'].includes(v.id));
 const arts=catalog.art.filter(a=>state.artSaved.includes(a.id));
 root.innerHTML=`<div class="page-heading"><span class="eyebrow">YOUR PERSONAL CANON</span><h1>Это уже личное.</h1><p>Сохранённые эдиты, любимые арты и история просмотра.</p></div><div class="tab-row"><button class="${savedTab==='videos'?'active':''}" data-saved-tab="videos">Эдиты · ${all.filter(v=>state.saved.includes(v.id)).length}</button><button class="${savedTab==='liked'?'active':''}" data-saved-tab="liked">Лайки · ${all.filter(v=>state.liked.includes(v.id)).length}</button><button class="${savedTab==='art'?'active':''}" data-saved-tab="art">Арты · ${arts.length}</button><button class="${savedTab==='history'?'active':''}" data-saved-tab="history">История · ${state.recent.map(findVideo).filter(Boolean).length}</button></div>${savedTab==='art'?(arts.length?wallpaperGrid(arts):empty('image','Твоя галерея начинается здесь','Сохраняй арты, чтобы быстро к ним возвращаться.','Найти обои','wallpapers')):items.length?videoGrid(items):empty('bookmark',savedTab==='history'?'Тут будут просмотренные эдиты':'Первый пик ещё впереди',savedTab==='history'?'Посмотри эдит хотя бы несколько секунд — он останется в истории.':'Нажми на закладку у эдита или поставь лайк.','Найти эдиты','catalog')}`;
}
function renderProfile(){const mine=[...uploads,...state.links];root.innerHTML=`<div class="profile-cover"><img src="${esc(artById(state.background)?.src||artById('fata-morgana-hero')?.src||worldArt('Subahibi'))}" alt=""></div><section class="profile-info"><span class="profile-avatar">${esc(state.profile.name.charAt(0))}</span><div class="profile-heading"><div><h1>${esc(state.profile.name)}</h1><p>${esc(state.profile.bio)}</p></div><button class="secondary-button" data-action="edit-profile">Редактировать профиль</button></div><div class="profile-stats"><span><strong>${mine.length}</strong>добавлено</span><span><strong>${allVideos().filter(v=>state.saved.includes(v.id)).length}</strong>в коллекции</span><span><strong>${state.characterSaved.length}</strong>любимых героев</span></div></section><div class="profile-shortcuts">${matchMedia('(display-mode: standalone)').matches||navigator.standalone?'':`<button data-action="install-app">${icon('plus')}Установить приложение</button>`}<button data-view="saved">${icon('bookmark')}Моя коллекция</button><button data-view="following">${icon('users')}Мои авторы</button><button data-action="mods">${icon('bolt')}Центр модов</button><button data-action="upload">${icon('plus')}Добавить эдит</button>${state.hidden.length?`<button data-action="reset-hidden">${icon('spark')}Вернуть скрытые · ${state.hidden.length}</button>`:''}</div>${sectionTitle('Мои эдиты',mine.length)}${mine.length?videoGrid(mine):empty('play','Твой монтаж — твоя история','Добавь TikTok, Reels, YouTube или своё видео с устройства.','Найти вдохновение','catalog')}${state.characterSaved.length?`${sectionTitle('Мои любимые герои')}<div class="character-grid">${catalog.characters.filter(c=>state.characterSaved.includes(c.id)).map(c=>`<button class="character-card" data-character="${c.id}"><span class="character-portrait"><img src="${esc(charImg(c))}" alt="" loading="lazy"></span><strong>${esc(c.name)}</strong><small>${esc(c.series)}</small></button>`).join('')}</div>`:''}`;}
function renderFollowing(){const items=allVideos().filter(v=>state.following.includes(channelKey(v)));root.innerHTML=`<div class="page-heading"><span class="eyebrow">YOUR PEOPLE</span><h1>Те, кто понимает.</h1><p>Эдиты авторов, которых ты сохранил в свои подписки.</p></div>${items.length?videoGrid(items):empty('users','Найди своих авторов','Подпишись на автора в ленте — его эдиты появятся здесь.','Открыть ленту','feed')}`;}
function renderView(){renderContext();({home:renderHome,catalog:renderCatalog,characters:renderCharacters,character:renderCharacter,worlds:renderWorlds,world:renderWorld,wallpapers:renderWallpapers,saved:renderSaved,profile:renderProfile,following:renderFollowing}[view]||renderHome)();bindDynamic();}
function bindDynamic(){
 const sortSelect=$('#sort-select');if(sortSelect)sortSelect.addEventListener('change',()=>{sort=sortSelect.value;catalogPage=1;renderCatalog();bindDynamic();setHash();});
 const seriesSelect=$('#series-select');if(seriesSelect)seriesSelect.addEventListener('change',()=>{seriesFilter=seriesSelect.value;catalogPage=1;if(view==='feed'){feed=activeMix?recommendationPool():forYouQueue();activeIndex=0;renderFeed();}else{renderCatalog();bindDynamic();setHash();}});
 const lengthSelect=$('#length-select');if(lengthSelect)lengthSelect.addEventListener('change',()=>{lengthFilter=lengthSelect.value;catalogPage=1;renderCatalog();bindDynamic();setHash();});
}
let lastDuration=0,currentCapabilities=capabilitiesFor('local'),currentPlayerMode='loading',currentEmbedState=null;
function playerStatus(paused=true){const p=providerOf(current()),social=['tiktok','instagram'].includes(p);if(p==='bilibili')return 'Плеер Bilibili';if(currentPlayerMode==='resolving')return 'Подготавливаем видео';if(social&&currentPlayerMode==='native')return 'Плеер Mediatok';if(currentPlayerMode==='embed-api')return currentEmbedState===2?'Пауза':'Плеер Mediatok';if(social&&currentPlayerMode==='embed')return 'Встроенный плеер';return paused?'Пауза':'Сейчас играет';}
function syncEmbedPauseCover(){
 const cover=$('#embed-pause-cover');if(!cover)return;
 const show=started&&currentPlayerMode==='embed-api'&&providerOf(current())==='tiktok'&&currentEmbedState===2;
 const frame=$('#media-host iframe'),button=$('[data-action="resume-embed"]',cover),active=document.activeElement;
 cover.hidden=!show;if(frame)frame.inert=show||(currentPlayerMode==='embed-api'&&providerOf(current())==='tiktok');
 if(!document.hidden&&!dialog.open){if(show&&(active===frame||active?.id==='media-tap'))button?.focus({preventScroll:true});else if(!show&&cover.contains(active))($('#media-tap')||frame)?.focus({preventScroll:true});}
}
function applyPlayerCapabilities(caps){
 currentCapabilities=caps;
 $$('[data-capability]',root).forEach(el=>el.hidden=!caps[el.dataset.capability]);
 const cp=providerOf(current());
 const note=$('#external-control-note');if(note){note.hidden=!caps.externalControls;note.innerHTML=cp==='tiktok'?`${icon('play')}Плеер TikTok`:cp==='bilibili'?`${icon('bilibili')}Плеер Bilibili`:`${icon(platformIcon(current()))}Управление внутри ролика`;}
 const screen=$('#media-screen');if(screen)screen.classList.toggle('native-controls',Boolean(caps.externalControls));
 const format=$('[data-action="format"]',root);if(format)format.hidden=Boolean(caps.externalControls&&cp!=='bilibili');
 const tap=$('#media-tap');if(tap)tap.hidden=!caps.play;
}
function playerControls(item){return `<div class="player-panel"><input class="progress" data-capability="seek" id="watch-progress" type="range" min="0" max="1000" value="0" aria-label="Позиция воспроизведения"><div class="media-controls"><button data-capability="play" id="play-control" data-action="play" aria-label="Воспроизвести">${icon('play')}</button><button data-capability="mute" id="mute-control" data-action="mute" aria-label="${muted?'Включить звук':'Выключить звук'}">${icon(muted?'muted':'volume')}</button><span data-capability="time" class="media-time" id="media-time">0:00 / ${item.durationSeconds?clock(item.durationSeconds):'—'}</span><span id="external-control-note" hidden>${icon('instagram')}Управление внутри ролика</span><span class="controls-space"></span><button data-capability="speed" id="speed-control" data-action="speed" aria-label="Скорость воспроизведения" title="Скорость">${getMods().speed}×</button><button data-action="format" class="format-control" aria-label="Изменить формат экрана" title="Вертикальный или широкий формат">${widePlayer?'16:9':'9:16'}</button><button data-capability="fullscreen" data-action="fullscreen" aria-label="Полный экран" title="Полный экран">${icon('expand')}</button></div></div>`;}
let immersive=false, startTimer, unlockTimer, frameRevealTimer, started=false, feedOrigin='home', lastStartTime=null, tiktokWarmed=false;
const creditCache=new Map();
function warmTikTokPlayer(){
 if(tiktokWarmed||document.hidden||getMods().saver||navigator.connection?.saveData)return;
 const sample=catalog.videos.find(v=>/^\d{16,22}$/.test(v.tiktokId));
 if(!sample)return;
 tiktokWarmed=true;
 setTimeout(()=>{
  if(document.hidden||view==='feed')return;
  const f=document.createElement('iframe');
  f.setAttribute('aria-hidden','true');
  f.tabIndex=-1;
  f.referrerPolicy='strict-origin-when-cross-origin';
  f.style.cssText='position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px;top:0;border:0';
  f.src=`https://www.tiktok.com/player/v1/${sample.tiktokId}?controls=0&autoplay=0&muted=1&rel=0`;
  const cleanup=()=>{f.src='about:blank';f.remove();};
  f.addEventListener('load',()=>setTimeout(cleanup,600),{once:true});
  setTimeout(cleanup,4500);
  document.body.append(f);
 },350);
}
async function enrichTikTokCredit(item){
 const id=item?.tiktokId;if(!/^\d{16,22}$/.test(id))return;
 let info=creditCache.get(id);
 if(info===undefined){
  creditCache.set(id,null);
  try{
   const r=await fetch(`/api/media/tiktok/${id}`,{credentials:'same-origin',signal:AbortSignal.timeout(4000)});
   info=r.ok?await r.json():null;
   creditCache.set(id,info);
  }catch{info=null;}
 }
 if(!info||current()?.tiktokId!==id)return;
 const label=(info.author?.name||info.author?.handle||'').slice(0,100);
 if(label){
  const creator=$('.watch-creator > div > strong',root);if(creator)creator.textContent=label;
  const initial=$('.watch-creator .creator-initial',root);if(initial)initial.textContent=Array.from(label)[0]||'M';
 }
 try{
  const url=new URL(info.sourceUrl);
  if(url.protocol==='https:'&&url.hostname==='www.tiktok.com'){
   const link=$('.watch-creator > div > a',root);if(link)link.href=url.href;
  }
 }catch{}
}
function tiktokWaiting(){
 return providerOf(current())==='tiktok' && currentPlayerMode!=='native' && !started;
}
function unlockTikTokTap(){
 if(started||view!=='feed'||providerOf(current())!=='tiktok')return;
 clearTimeout(unlockTimer);clearTimeout(startTimer);
 $('#media-screen')?.classList.add('tap-to-start');
}
function confirmPlayback(){
 if(started)return;
 started=true;
 clearTimeout(startTimer);clearTimeout(unlockTimer);clearTimeout(frameRevealTimer);
 const screen=$('#media-screen');
 screen?.classList.remove('awaiting-frame','tap-to-start');
 const loading=$('#media-loading');if(loading)loading.hidden=true;
 const fail=$('#media-failure');if(fail)fail.hidden=true;
}
function setImmersive(value){
 immersive=value;
 document.body.classList.toggle('immersive-feed',value);
 clearTimeout(startTimer);clearTimeout(unlockTimer);clearTimeout(frameRevealTimer);
}
function waitForStart(ms){
 clearTimeout(startTimer);
 if((!immersive&&!tiktokWaiting()) || started || view!=='feed')return;
 const id=current()?.id;
 startTimer=setTimeout(()=>{
  if(started || current()?.id!==id || view!=='feed')return;
  if(document.hidden || dialog.open){waitForStart(ms);return;}
  showMediaError('Пока не удалось воспроизвести этот ролик. Можно повторить попытку или открыть оригинал.');
 },ms);
}
document.addEventListener('fullscreenchange',()=>{
 if(!document.fullscreenElement && immersive && root.dataset.nativeFullscreen){
  delete root.dataset.nativeFullscreen;if(!matchMedia('(max-width: 760px)').matches){setImmersive(false);if(!started)renderFeed();}
 }
});
async function toggleImmersive(){
 if(immersive){
  setImmersive(false);
  if(document.fullscreenElement===root)await document.exitFullscreen().catch(()=>{});
  delete root.dataset.nativeFullscreen;
 }else{
  setImmersive(true);
  if(root.requestFullscreen)try{await root.requestFullscreen();root.dataset.nativeFullscreen='1';}catch{}
 }
 if(!started)renderFeed();
}
function prepareNeighbor(){
 if(view!=='feed'||feed.length<2||document.hidden||getMods().saver||navigator.connection?.saveData)return;
 for(const offset of [1,2]){
  if(feed.length<=offset)break;
  const next=feed[(activeIndex+offset)%feed.length];
  if(providerOf(next)==='tiktok'){
   if(/^\d{16,22}$/.test(next.tiktokId)){const im=new Image();im.src=`/api/cover/tiktok/${next.tiktokId}`;}
  }else{
   void prepareNextVideo(next,{bufferMedia:offset===1});
  }
 }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearPreparedVideo();});
document.addEventListener('pointerdown',e=>{
 if(document.hidden||getMods().saver||navigator.connection?.saveData)return;
 const card=e.target.closest?.('[data-video]');
 if(!card)return;
 const item=findVideo(card.dataset.video);
 if(!item)return;
 if(providerOf(item)==='tiktok'){
  warmTikTokPlayer();
  if(/^\d{16,22}$/.test(item.tiktokId)){const im=new Image();im.src=`/api/cover/tiktok/${item.tiktokId}`;}
 }else void prepareNextVideo(item,{bufferMedia:true});
},{passive:true});
const media=createMediaPlayer({
 onCapabilities:applyPlayerCapabilities,
 onMode(info){
 started=false;lastStartTime=null;clearTimeout(unlockTimer);clearTimeout(frameRevealTimer);
 const screen=$('#media-screen');
 screen?.classList.remove('tap-to-start');
 screen?.classList.toggle('awaiting-frame',info.provider==='tiktok'&&info.mode!=='native');
 currentPlayerMode=info.mode;currentEmbedState=null;syncEmbedPauseCover();if(screen)screen.classList.toggle('direct-media',info.mode==='native'&&['tiktok','instagram'].includes(info.provider));const status=$('#player-status');if(status)status.textContent=playerStatus();const loading=$('#media-loading');if(loading)loading.hidden=false;const failure=$('#media-failure');if(failure)failure.hidden=true;},
 onEmbedState(info){if(info.provider!=='tiktok'||currentPlayerMode!=='embed-api')return;currentEmbedState=info.state;if(info.state===1){clearTimeout(frameRevealTimer);frameRevealTimer=setTimeout(confirmPlayback,280);}if(started && info.state===2)$('#media-loading').hidden=true;syncEmbedPauseCover();const status=$('#player-status');if(status)status.textContent=playerStatus();},
 onSource(info){prepareNeighbor();const item=current();if(!item||providerOf(item)!==info.provider)return;const id=String(item.tiktokId||item.instagramId||item.externalId||parseMediaLink(item.url)?.externalId||'');if(id!==info.id)return;const name=typeof info.author?.name==='string'?info.author.name.slice(0,100):'';const handle=typeof info.author?.handle==='string'?info.author.handle.slice(0,64):'';const label=name||handle;if(label){const creator=$('.watch-creator > div > strong',root);if(creator)creator.textContent=label;const initial=$('.watch-creator .creator-initial',root);if(initial)initial.textContent=Array.from(label)[0]||'M';}try{const url=new URL(info.sourceUrl);if(url.protocol==='https:'&&url.hostname===(info.provider==='tiktok'?'www.tiktok.com':'www.instagram.com')){const link=$('.watch-creator > div > a',root);if(link)link.href=url.href;}}catch{/* The existing source link remains available. */}},
 onReady(info){
 prepareNeighbor();
 if(info?.externalControls&&!tiktokWaiting())confirmPlayback();
 const el=$('#media-loading');
 if(el){
  if(tiktokWaiting()){
   el.hidden=false;
   clearTimeout(unlockTimer);
   unlockTimer=setTimeout(unlockTikTokTap,1600);
  }else el.hidden=true;
 }
 const fail=$('#media-failure');if(fail)fail.hidden=true;const status=$('#player-status');if(status)status.textContent=playerStatus(media.isPaused());},
 onState(paused){if(!paused&&!tiktokWaiting())confirmPlayback();const button=$('#play-control');if(button){button.innerHTML=icon(paused?'play':'pause');button.setAttribute('aria-label',paused?'Воспроизвести':'Пауза');}const tap=$('#media-tap');if(tap)tap.setAttribute('aria-label',paused?'Воспроизвести видео':'Поставить видео на паузу');const dot=$('#player-status');if(dot)dot.textContent=playerStatus(paused);},
 onMute(value){muted=value;
 const sound=$('[data-action="immersive-sound"]',root);
 if(sound){sound.innerHTML=icon(value?'muted':'volume');sound.setAttribute('aria-label',value?'Включить звук':'Выключить звук');}
 const button=$('#mute-control');if(button){button.innerHTML=icon(muted?'muted':'volume');button.setAttribute('aria-label',muted?'Включить звук':'Выключить звук');}},
 onTime(t,d){
 if(tiktokWaiting() && t>0.04)confirmPlayback();
 lastDuration=d||current()?.durationSeconds||0;const progress=$('#watch-progress');if(progress){const value=lastDuration?Math.round(t/lastDuration*1000):0;progress.value=value;progress.style.setProperty('--progress',`${value/10}%`);}const stamp=$('#media-time');if(stamp)stamp.textContent=`${clock(t)} / ${lastDuration?clock(lastDuration):'—'}`;if(t>=3)markWatched();},
 onEnd(){if(view!=='feed')return;markWatched();if(getMods().autoScroll)navigate(1);else{media.seek(0);media.play();}},
 onError(message){showMediaError(message);clearTimeout(startTimer);clearTimeout(unlockTimer);clearTimeout(frameRevealTimer);}
});
function feedPosterSrc(item){
 return !hasPoster(item)&&providerOf(item)==='tiktok'&&/^\d{16,22}$/.test(item.tiktokId)
  ? `/api/cover/tiktok/${item.tiktokId}`
  : imgFor(item);
}
function renderFeed(){
 if(!current())setImmersive(false);
 clearTimeout(startTimer);clearTimeout(unlockTimer);clearTimeout(frameRevealTimer);started=false;media.dispose();currentPlayerMode='loading';currentEmbedState=null;watchedCurrent=false;updateNav();renderContext();const item=current();
 if(!item){root.innerHTML=`<section class="watch-page"><div class="watch-filters">${providerRow(true)}</div>${empty('play','В этой подборке пока тихо','Выбери другую платформу или измени фильтры в каталоге.','Весь каталог','catalog')}</section>`;return;}
 const provider=providerOf(item),liked=state.liked.includes(item.id),saved=state.saved.includes(item.id),mix=mixes.find(m=>m.id===activeMix),posterUrl=feedPosterSrc(item),blurFallback=!hasPoster(item)&&provider!=='tiktok';
 currentCapabilities=capabilitiesFor(provider);
 root.innerHTML=`<section class="watch-page"><div class="immersive-tools"><button class="round-tool" data-action="exit-immersive" aria-label="Выйти из полноэкранной ленты">${icon('back')}</button><div class="immersive-pill"><span class="immersive-counter">${number(activeIndex+1)} / ${number(feed.length)}</span><button data-action="shuffle-feed" aria-label="Перемешать ленту">${icon('shuffle')}</button></div><div class="immersive-right-tools"><button class="round-tool" data-action="mods" aria-label="Моды просмотра">${icon('settings')}</button><button class="round-tool" data-action="immersive-sound" aria-label="${muted?'Включить звук':'Выключить звук'}">${icon(muted?'muted':'volume')}</button></div></div><header class="watch-header"><div class="watch-tabs"><button class="active" data-action="for-you-feed">${mix?esc(mix.name):'Для тебя'}</button><button data-view="following">Мои авторы</button><button data-view="catalog">Каталог</button></div><div class="watch-header-actions"><span class="feed-count">${number(activeIndex+1)} <span>/ ${number(feed.length)}</span></span><button data-action="theater" class="round-tool ${theater?'active':''}" aria-label="${theater?'Выйти из кинорежима':'Кинорежим'}" title="Кинорежим">${icon('expand')}</button></div></header><div class="watch-filters">${providerRow(true)}<button class="watch-mix" data-action="shuffle-feed" aria-label="Перемешать ленту">${icon('shuffle')}<span>Микс</span></button></div><div class="watch-canvas"><div class="watch-stage"><div class="screen-wrap"><div class="player-topline"><span class="player-mark">M</span><span id="player-status">Загрузка</span><button data-world="${esc(item.series)}">${esc(item.series||'Мой эдит')}</button></div><div class="media-screen ${provider==='youtube'?'youtube-clean':`${provider}-player`}" id="media-screen"><div class="embed-mount" id="media-host"></div><span class="embed-swipe-edge" aria-hidden="true"></span>${['youtube','tiktok','instagram'].includes(provider)?`<button class="media-tap" id="media-tap" data-action="play" aria-label="Воспроизвести видео"></button>`:''}${provider==='tiktok'?`<div class="embed-pause-cover" id="embed-pause-cover" hidden><img class="blurred-poster" src="${esc(imgFor(item))}" alt=""><span class="embed-pause-shade" aria-hidden="true"></span><div class="embed-pause-content"><span class="embed-pause-brand">Mediatok</span><strong>Пауза</strong><button class="primary-button" data-action="resume-embed" aria-label="Продолжить видео">${icon('play')}Продолжить</button></div></div>`:''}<div class="media-loading" id="media-loading"><img class="media-poster ${blurFallback?'blurred-poster':''}" id="media-poster-img" src="${esc(posterUrl)}" referrerpolicy="no-referrer" data-fallback-src="${esc(imgFor(item))}" alt=""></div><div class="media-failure" id="media-failure" hidden></div></div>${playerControls(item)}</div><div class="watch-actions" aria-label="Действия с эдитом"><button class="watch-action ${liked?'liked':''}" data-action="like" aria-label="Нравится" aria-pressed="${liked}"><span>${icon('heart')}</span><small id="like-label">${liked?'Твой лайк':'Лайк'}</small></button><button class="watch-action" data-action="comments" aria-label="Комментарии"><span>${icon('message')}</span><small>Обсудить</small></button><button class="watch-action ${saved?'saved':''}" data-action="save" aria-label="Сохранить эдит" aria-pressed="${saved}"><span>${icon('bookmark')}</span><small>${saved?'Сохранено':'Сохранить'}</small></button><button class="watch-action" data-action="share" aria-label="Поделиться"><span>${icon('share')}</span><small>Поделиться</small></button><button class="watch-action" data-action="not-interested" aria-label="Не интересно"><span>${icon('close')}</span><small>Не моё</small></button></div><div class="watch-navigation"><button data-action="prev" aria-label="Предыдущий эдит" title="Предыдущий · ↑">${icon('up')}</button><button data-action="next" aria-label="Следующий эдит" title="Следующий · ↓">${icon('down')}</button></div></div><div class="watch-details" id="watch-details"><div class="watch-caption"><div class="eyebrow"><button class="caption-world-chip" data-world="${esc(item.series)}">✦ ${esc(item.series||'Мой эдит')}</button><span>·</span><span>${esc(item.category)}</span></div><h1>${esc(cleanTitle(item.title))}</h1></div><div class="watch-creator"><span class="creator-initial">${esc(videoChannel(item).charAt(0))}</span><div><strong>${esc(videoChannel(item))}</strong>${item.url?`<a href="${esc(safeURL(item.url))}" target="_blank" rel="noopener noreferrer">${provider==='tiktok'?'Оригинал':`${icon(platformIcon(item))}${esc(providerLabel(provider))}`} ${icon('external')}</a>`:'<small>Твой эдит · на этом устройстве</small>'}</div>${!item.local&&item.channelUrl?`<button class="follow-button" data-action="follow" aria-pressed="${state.following.includes(channelKey(item))}">${state.following.includes(channelKey(item))?'Вы подписаны':'Подписаться'}</button>`:''}<button class="caption-mods" data-action="mods" aria-label="Моды просмотра">${icon('settings')}</button></div></div></div><div class="feed-hint"><kbd>↑</kbd><kbd>↓</kbd> листать <kbd>Space</kbd> пауза <kbd>M</kbd> звук <button data-action="shortcuts">Все клавиши</button></div></section>`;
 const posterImg=$('#media-poster-img');
 if(posterImg)posterImg.addEventListener('error',()=>{if(posterImg.dataset.fallbackDone)return;posterImg.dataset.fallbackDone='1';posterImg.classList.add('blurred-poster');posterImg.src=posterImg.dataset.fallbackSrc;},{once:true});
 applyPlayerCapabilities(currentCapabilities);
 $('#watch-progress').addEventListener('input',event=>{if(currentCapabilities.seek&&lastDuration)media.seek(Number(event.target.value)/1000*lastDuration);});
 $('#media-screen').addEventListener('click',event=>{if(event.target.tagName==='VIDEO')media.toggle();});
 lastDuration=item.durationSeconds||0;
 mountCurrent();
 applyModsUI(getMods());bindSwipe();setHash();if(!started)waitForStart(14000);
}
function mountCurrent(){
 if(!current()||!$('#media-host'))return;
 const item=current(),isTT=providerOf(item)==='tiktok';
 $('#media-failure').classList.remove('deferred');$('#media-failure').hidden=true;
 $('#media-loading').hidden=false;
 media.mount($('#media-host'),item,{...getMods(),muted},isTT?{officialOnly:true}:{});
 if(isTT)void enrichTikTokCredit(item);
 void syncFeedCommentCount(item);
}
function showMediaError(message){currentEmbedState=null;syncEmbedPauseCover();const provider=providerOf(current());const el=$('#media-failure');if(!el)return;$('#media-loading').hidden=true;el.classList.remove('deferred');el.hidden=false;$('#player-status').textContent='Не загрузилось';el.innerHTML=`${icon('play')}<strong>Оригинал у автора</strong><p>${esc(message||'Этот ролик сейчас недоступен во встроенном плеере.')}</p>${current()?.url?`<a class="primary-button" href="${esc(safeURL(current().url))}" target="_blank" rel="noopener noreferrer">${icon('external')}Открыть ${provider==='instagram'?'в Instagram':`на ${providerLabel(provider)}`}</a>`:''}<button class="secondary-button" data-action="next">Следующий эдит</button><button class="text-button" data-action="retry">Попробовать снова</button>`;}
function openVideo(id,pool){
 const item=findVideo(id);if(!item)return;id=item.id;
 let currentPool=pool;
 if(pool){providerFilter='all';query='';category='Все';seriesFilter='';lengthFilter='all';unseenOnly=false;activeMix='';$('#search').value='';syncSearchClear();}
 else if(view==='world'||view==='character'){
  providerFilter='all';query='';category='Все';seriesFilter=item.series;lengthFilter='all';unseenOnly=false;activeMix='';$('#search').value='';syncSearchClear();
  currentPool=videosBySeries.get(seriesFilter)||[];
 }else if(view==='feed')currentPool=feed;
 else if(view==='home')currentPool=forYouQueue(recommendationPool(),homePicks??undefined);
 else{activeMix='';currentPool=ordered(allVideos().filter(matches));}
 const list=currentPool.some(v=>v.id===id)?currentPool:[item,...currentPool];
 go('feed',{id,pool:list,keepFilter:true});
}
function navigate(step){if(view!=='feed'||!feed.length)return;activeIndex=(activeIndex+step+feed.length)%feed.length;renderFeed();}
function updateFeedActions(){if(view!=='feed'||!current())return;const v=current();const like=$('[data-action="like"]',root),save=$('[data-action="save"]',root);if(like){const on=state.liked.includes(v.id);like.classList.toggle('liked',on);like.setAttribute('aria-pressed',String(on));$('small',like).textContent=on?'Твой лайк':'Лайк';}if(save){const on=state.saved.includes(v.id);save.classList.toggle('saved',on);save.setAttribute('aria-pressed',String(on));$('small',save).textContent=on?'Сохранено':'Сохранить';}const follow=$('.follow-button');if(follow){const on=state.following.includes(channelKey(v));follow.textContent=on?'Вы подписаны':'Подписаться';follow.setAttribute('aria-pressed',String(on));}}
function applyModsUI(mods){document.body.classList.toggle('clear-mode',mods.clearMode);document.body.classList.toggle('reduced-motion',mods.reducedMotion);$$('[data-toggle-mod]').forEach(b=>b.setAttribute('aria-checked',String(mods[b.dataset.toggleMod])));if($('#speed-control'))$('#speed-control').textContent=`${mods.speed}×`;if($('.watch-actions'))$('.watch-actions').inert=mods.clearMode;if($('.watch-details'))$('.watch-details').inert=mods.clearMode;}
function applyMods(mods){if(mods.saver)clearPreparedVideo();const colors={lime:['#ccff45','204,255,69'],lilac:['#bca4ff','188,164,255'],cyan:['#7be6ef','123,230,239']};document.documentElement.style.setProperty('--accent',colors[mods.accent][0]);document.documentElement.style.setProperty('--accent-rgb',colors[mods.accent][1]);applyModsUI(mods);media.applySettings({...mods,muted});}
function spawnHeart(clientX,clientY){
 const screen=$('#media-screen');if(!screen)return;
 const rect=screen.getBoundingClientRect();
 const burst=document.createElement('span');
 burst.className='double-tap-heart';
 burst.style.left=`${clientX-rect.left}px`;
 burst.style.top=`${clientY-rect.top}px`;
 burst.innerHTML=icon('heart');
 screen.append(burst);
 setTimeout(()=>burst.remove(),750);
}
function bindSwipe(){
 const surface=$('.watch-canvas');
 if(!surface)return;
 let start=null,lastTap={at:0,x:0,y:0};
 surface.addEventListener('touchstart',event=>{
  start=null;
  if(event.touches.length!==1)return;
  const target=event.target;
  if(!target.closest('#media-screen,#watch-details') ||
     target.closest('a,input,button:not(#media-tap)'))return;
  const finger=event.changedTouches[0];
  start={id:finger.identifier,x:finger.clientX,y:finger.clientY,at:Date.now(),inScreen:Boolean(target.closest('#media-screen'))};
 },{passive:true});
 surface.addEventListener('touchcancel',()=>{start=null;},{passive:true});
 surface.addEventListener('touchend',event=>{
  if(!start)return;
  const finger=Array.from(event.changedTouches).find(t=>t.identifier===start.id);
  if(!finger)return;
  const dx=finger.clientX-start.x,dy=finger.clientY-start.y,dt=Date.now()-start.at,inScreen=start.inScreen;
  start=null;
  if(inScreen && dt<260 && Math.hypot(dx,dy)<18){
   const now=Date.now();
   if(now-lastTap.at<300 && Math.hypot(finger.clientX-lastTap.x,finger.clientY-lastTap.y)<44){
    lastTap={at:0,x:0,y:0};
    if(event.cancelable)event.preventDefault();
    if(current()){
     if(!state.liked.includes(canonicalVideoId(current().id))){toggle('liked',current().id);updateFeedActions();}
     spawnHeart(finger.clientX,finger.clientY);
    }
    return;
   }
   lastTap={at:now,x:finger.clientX,y:finger.clientY};
   return;
  }
  if(Math.abs(dy)<44 || Math.abs(dy)<Math.abs(dx)*1.2)return;
  if(event.cancelable)event.preventDefault();
  navigate(dy<0?1:-1);
 },{passive:false});
}
function dialogHeader(title){return `<div class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2><button data-action="close-dialog" aria-label="Закрыть">${icon('close')}</button></div>`;}
function showDialog(html,wide=false,sheetClass=''){if(!dialog.open)dialogResume=view==='feed'&&(currentCapabilities.externalControls||!media.isPaused());media.pause();dialog.classList.toggle('wide-dialog',wide);dialog.classList.toggle('comments-sheet',sheetClass==='comments');$('#dialog-content').innerHTML=html;dialog.setAttribute('aria-labelledby','dialog-title');if(!dialog.open)dialog.showModal();}
let commentDraftCleanup=null;
dialog.addEventListener('close',()=>{dialog.classList.remove('comments-sheet');$('#dialog-content').onclick=null;if(commentDraftCleanup){commentDraftCleanup();commentDraftCleanup=null;}if(dialogResume&&view==='feed'&&!document.hidden)media.resume();uploadFile=null;});dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();});
function showArt(id){const a=artById(id);if(!a)return;showDialog(`${dialogHeader(a.work)}<img class="wallpaper-preview" src="${esc(a.src)}" alt="${esc(a.title)}"><div class="wallpaper-actions"><button class="primary-button" data-background="${a.id}">${icon('image')}Поставить фоном сайта</button><button class="secondary-button" data-save-art="${a.id}">${icon('bookmark')}${state.artSaved.includes(a.id)?'В коллекции':'В коллекцию'}</button><a class="secondary-button" href="${esc(safeURL(a.sourceDownload?a.assetUrl:a.sourceUrl))}" target="_blank" rel="noopener noreferrer">${icon('external')}${a.sourceDownload?'Официальный файл':'Открыть источник'}</a></div><p class="wallpaper-credit">${a.width} × ${a.height} · ${esc(a.attribution)}<br>Официальный арт. Права на изображение принадлежат его авторам.</p>`,true);}
function applyBackground(){const a=artById(state.background);document.documentElement.style.setProperty('--wallpaper',a?`url("${a.src}")`:'none');}
const archiveShardCache=new Map(),liveCommentsCache=new Map(),translationCache=new Map();
const AVATAR_GRADIENTS=[
 'linear-gradient(135deg,#7a4dff,#b983ff)',
 'linear-gradient(135deg,#e0458b,#ff85b3)',
 'linear-gradient(135deg,#2a7de1,#6ee2f5)',
 'linear-gradient(135deg,#d96b27,#f7b267)',
 'linear-gradient(135deg,#1f9d78,#6ef2c5)',
 'linear-gradient(135deg,#6143b6,#a799ff)',
 'linear-gradient(135deg,#b83b5e,#f08a5d)',
 'linear-gradient(135deg,#3a5ba0,#8ab6ff)',
];
const BILI_EMOTE_PACK=[
 {code:'[星星眼]',label:'Восторг',src:'/assets/bilibili/emotes/354a3483864a.png'},
 {code:'[doge]',label:'Доге',src:'/assets/bilibili/emotes/4e1b92b575a6.png'},
 {code:'[笑哭]',label:'До слёз',src:'/assets/bilibili/emotes/2196ed2de7f2.png'},
 {code:'[打call]',label:'Топ!',src:'/assets/bilibili/emotes/569f0be5f91b.png'},
 {code:'[诡秘之主_这是礼帽]',label:'Повелитель тайн',src:'/assets/bilibili/emotes/3a999771f023.png'},
 {code:'[跪了]',label:'Преклоняюсь',src:'/assets/bilibili/emotes/c69f593c00d8.png'},
 {code:'[吃瓜]',label:'Попкорн',src:'/assets/bilibili/emotes/0a7330552266.png'},
 {code:'[爱心]',label:'Сердечко',src:'/assets/bilibili/emotes/0ddf14921b8e.png'},
 {code:'[保卫萝卜_笔芯]',label:'Сердце',src:'/assets/bilibili/emotes/99e8836f30a0.png'},
 {code:'[酸了]',label:'Завидую',src:'/assets/bilibili/emotes/014cd8b20e3a.png'},
 {code:'[热词系列_爷青回]',label:'Ностальгия',src:'/assets/bilibili/emotes/eec99d7f2717.png'},
 {code:'[热词系列_知识增加]',label:'Мозг вырос',src:'/assets/bilibili/emotes/64940f1f3365.png'},
 {code:'[不问天_飞吻]',label:'Чмок',src:'/assets/bilibili/emotes/df87fab5622c.png'},
 {code:'[微笑]',label:'Улыбка',src:'/assets/bilibili/emotes/8f7d240d9af4.png'},
 {code:'[虎年]',label:'Тигр',src:'/assets/bilibili/emotes/b437634d9c2a.png'},
];
const BILI_EMOTE_MAP=Object.fromEntries(BILI_EMOTE_PACK.map(e=>[e.code,e.src]));
const MEDIATOK_STICKERS=[
 {id:'peak',img:'/assets/art/lord-of-mysteries-cover.jpg',label:'АБСОЛЮТНЫЙ ПИК'},
 {id:'genius',img:'/assets/art/monster-cover.jpg',label:'ГЕНИЙ 200 IQ'},
 {id:'base',img:'/assets/art/reverend-insanity-cover.jpg',label:'БАЗА 🐐'},
 {id:'glass',img:'/assets/art/rezero-key.webp',label:'СТЕКЛО 😭'},
 {id:'masterpiece',img:'/assets/art/subahibi-cover.jpg',label:'ШЕДЕВР ✦'},
 {id:'goosebumps',img:'/assets/art/umineko-cover.jpg',label:'МУРАШКИ ⚡'},
 {id:'elpsy',img:'/assets/art/steins-gate-cover.jpg',label:'EL PSY CONGROO'},
 {id:'will',img:'/assets/art/vagabond-cover.jpg',label:'СВОЯ ВОЛЯ'},
 {id:'cinema',img:'/assets/art/fata-morgana-cover.jpg',label:'КИНО 🎬'},
 {id:'vibe',img:'/assets/art/mushoku-key.jpg',label:'ВАЙБ 💜'},
 {id:'mood',img:'/assets/art/omori-cover.jpg',label:'НАСТРОЕНИЕ 🌙'},
 {id:'disco',img:'/assets/art/disco-wallpaper-1.jpg',label:'10 ИЗ 10 👑'},
];
let commentMediaDbPromise;
const commentPhotoUrls=new Map();
function getCommentMediaDB(){
 if(!commentMediaDbPromise)commentMediaDbPromise=new Promise((resolve,reject)=>{
  if(!window.indexedDB){reject(new Error('no-idb'));return;}
  const req=indexedDB.open('kent-comment-media',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('photos',{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
 return commentMediaDbPromise;
}
async function saveCommentPhotoBlob(blob){
 const id=`ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
 const db=await getCommentMediaDB();
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('photos','readwrite');
  tx.objectStore('photos').put({id,blob,at:Date.now()});
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
 const url=URL.createObjectURL(blob);
 commentPhotoUrls.set(id,url);
 return {id,url};
}
async function loadCommentPhotoUrl(id){
 if(commentPhotoUrls.has(id))return commentPhotoUrls.get(id);
 try{
  const db=await getCommentMediaDB();
  const rec=await new Promise((resolve,reject)=>{
   const tx=db.transaction('photos','readonly');
   const req=tx.objectStore('photos').get(id);
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  if(rec?.blob){const url=URL.createObjectURL(rec.blob);commentPhotoUrls.set(id,url);return url;}
 }catch{}
 return '';
}
async function deleteCommentPhotos(ids){
 if(!Array.isArray(ids)||!ids.length)return;
 try{
  const db=await getCommentMediaDB();
  const tx=db.transaction('photos','readwrite'),store=tx.objectStore('photos');
  for(const id of ids){
   store.delete(id);
   const u=commentPhotoUrls.get(id);if(u){URL.revokeObjectURL(u);commentPhotoUrls.delete(id);}
  }
 }catch{}
}
function compressCommentImage(file){
 return new Promise((resolve,reject)=>{
  if(!file||!file.type.startsWith('image/')){reject(new Error('Выбери картинку (PNG, JPG, WebP или GIF).'));return;}
  if(file.size>12*1024*1024){reject(new Error('Фото больше 12 МБ. Выбери файл поменьше.'));return;}
  if(file.type==='image/gif'&&file.size<=3*1024*1024){resolve(file);return;}
  const url=URL.createObjectURL(file),img=new Image();
  img.onload=()=>{
   URL.revokeObjectURL(url);
   const max=720,scale=Math.min(1,max/Math.max(img.naturalWidth||1,img.naturalHeight||1));
   const w=Math.max(1,Math.round((img.naturalWidth||1)*scale)),h=Math.max(1,Math.round((img.naturalHeight||1)*scale));
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
   canvas.getContext('2d').drawImage(img,0,0,w,h);
   canvas.toBlob(b=>b?resolve(b):canvas.toBlob(b2=>b2?resolve(b2):reject(new Error('Не удалось обработать фото.')),'image/jpeg',.82),'image/webp',.82);
  };
  img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Не удалось прочитать изображение.'));};
  img.src=url;
 });
}
function hydrateCommentPhotos(container){
 if(!container)return;
 $$('img[data-idb-photo]',container).forEach(img=>{
  const pid=img.dataset.idbPhoto;if(!pid||img.src)return;
  loadCommentPhotoUrl(pid).then(url=>{
   if(!url||!img.isConnected)return;
   img.src=url;
   const btn=img.closest('[data-photo-id]');
   if(btn)btn.dataset.zoomSrc=url;
  });
 });
}
function stripEmoteTokens(s){
 return String(s||'').replace(/\[[^\]\s]{1,24}\]/g,'').replace(/@[\p{L}\p{N}_.]{1,40}/gu,'').trim();
}
function needsTranslation(text){
 const plain=stripEmoteTokens(text);
 if(!plain)return false;
 if(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(plain))return true;
 if(/[А-Яа-яЁё]/.test(plain))return false;
 return (plain.match(/[A-Za-z]/g)||[]).length>=4;
}
async function translateBatch(texts){
 const unique=[],maskedList=[],masksByIdx=[];
 for(const raw of texts){
  if(!raw||translationCache.has(raw)||!needsTranslation(raw)||unique.includes(raw))continue;
  const tokens=[];
  const masked=raw.replace(/\[[^\]\s]{1,24}\]/g,m=>{const i=tokens.length;tokens.push(m);return `[[${i}]]`;});
  unique.push(raw);maskedList.push(masked);masksByIdx.push(tokens);
 }
 for(let i=0;i<unique.length;i+=35){
  const slice=maskedList.slice(i,i+35);
  const res=await fetch('/api/translate',{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({texts:slice}),
   signal:AbortSignal.timeout(9000),
  });
  if(!res.ok)throw new Error('translate_failed');
  const data=await res.json();
  const out=Array.isArray(data?.translations)?data.translations:[];
  for(let j=0;j<slice.length;j++){
   const raw=unique[i+j],tokens=masksByIdx[i+j];
   const restored=String(out[j]||slice[j]).replace(/\[\[\s*(\d+)\s*\]\]/g,(_,n)=>tokens[Number(n)]||'').trim();
   if(restored)translationCache.set(raw,restored);
  }
 }
}
function avatarGlyph(name){
 const s=String(name||'').trim();
 const m=/[\p{L}\p{N}\p{Extended_Pictographic}]/u.exec(s);
 return (m?m[0]:Array.from(s)[0]||'M').toUpperCase();
}
function avatarStyle(name){
 let h=0;const s=String(name||'');
 for(let i=0;i<s.length;i++)h=((h<<5)-h+s.charCodeAt(i))|0;
 return AVATAR_GRADIENTS[Math.abs(h)%AVATAR_GRADIENTS.length];
}
function timeAgo(ts){
 if(!ts)return 'сейчас';
 const sec=Math.max(0,Math.floor((Date.now()-ts)/1000));
 if(sec<45)return 'только что';
 if(sec<3600)return `${Math.floor(sec/60)} мин назад`;
 if(sec<86400)return `${Math.floor(sec/3600)} ч назад`;
 if(sec<172800)return 'вчера';
 if(sec<25920000)return new Date(ts).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
 return new Date(ts).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'});
}
function isSafeMediaImg(src){
 return typeof src==='string'&&(src.startsWith('/assets/')||/^https:\/\/i[0-2]\.hdslb\.com\/bfs\//.test(src));
}
function isSafeAvatarImg(src){
 return typeof src==='string'&&/^https:\/\/(?:yt3\.ggpht\.com|yt3\.googleusercontent\.com|lh3\.googleusercontent\.com)\//.test(src);
}
function formatCommentBody(raw,emotes){
 const text=String(raw||'');
 if(!text.trim())return {html:'',emoteOnly:false};
 const map={...BILI_EMOTE_MAP,...(emotes&&typeof emotes==='object'?emotes:{})};
 const tokens=text.match(/\[[^\]\s]{1,24}\]/g)||[];
 const validTokens=tokens.filter(t=>isSafeMediaImg(map[t]));
 const onlyEmotes=validTokens.length>0&&validTokens.length===tokens.length&&!text.replace(/\[[^\]\s]{1,24}\]/g,'').trim();
 if(onlyEmotes){
  const big=validTokens.length===1?' comment-emote-solo':'';
  const imgs=validTokens.slice(0,8).map(t=>`<img class="comment-emote comment-emote-big${big}" src="${esc(map[t])}" referrerpolicy="no-referrer" alt="${esc(t)}" loading="lazy">`).join('');
  return {html:`<div class="comment-emote-row">${imgs}</div>`,emoteOnly:true};
 }
 let html=esc(text).replace(/\[[^\]\s]{1,24}\]/g,m=>{
  const src=map[m];
  return isSafeMediaImg(src)?`<img class="comment-emote" src="${esc(src)}" referrerpolicy="no-referrer" alt="${esc(m)}" loading="lazy">`:m;
 });
 html=html.replace(/(^|\s)(@[\p{L}\p{N}_.]{1,40})/gu,'$1<span class="comment-mention">$2</span>');
 return {html,emoteOnly:false};
}
function biliCommentShard(bvid){
 let h=0;const s=String(bvid||'');
 for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))&31;
 return `bili/${h.toString(32)}`;
}
async function loadArchiveShard(shard){
 if(archiveShardCache.has(shard))return archiveShardCache.get(shard);
 const req=fetch(`/comment-archive/${shard}.json`,{signal:AbortSignal.timeout(4000)})
  .then(r=>r.ok?r.json():null).catch(()=>null);
 archiveShardCache.set(shard,req);
 return req;
}
async function readComments(provider,id,item,opts={}){
 const order=opts.order==='time'?'time':'relevance';
 const pageToken=opts.pageToken||'';
 const cacheKey=provider==='youtube'?`${provider}:${id}:${order}`:`${provider}:${id}`;
 if(!pageToken&&liveCommentsCache.has(cacheKey))return liveCommentsCache.get(cacheKey);
 if(provider==='youtube'){
  const qs=new URLSearchParams({order});
  if(pageToken)qs.set('pageToken',pageToken);
  const response=await fetch(`/api/comments/youtube/${encodeURIComponent(id)}?${qs}`,{signal:AbortSignal.timeout(9000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
   const err=new Error(data?.error||'source_unavailable');
   err.code=data?.error||'source_unavailable';
   throw err;
  }
  const list=Array.isArray(data?.comments)?data.comments:[];
  const prev=pageToken?liveCommentsCache.get(cacheKey):null;
  const merged=prev?[...prev.comments,...list.filter(c=>!prev.comments.some(x=>x.id===c.id))]:list;
  const res={
   comments:merged,
   total:Math.max(Number(prev?.total)||0,Number(data?.total)||0,merged.length),
   nextPageToken:data?.nextPageToken||null,
   disabled:Boolean(data?.disabled),
   order,
   provider:'youtube',
   live:true,
  };
  liveCommentsCache.set(cacheKey,res);
  return res;
 }
 if(provider==='bilibili'){
  const richShard=await loadArchiveShard(biliCommentShard(id));
  const rich=richShard?.[id];
  if(rich&&Array.isArray(rich.c)&&rich.c.length){
   const res={comments:rich.c,total:Number(rich.t)||rich.c.length,archived:true,provider:'bilibili'};
   liveCommentsCache.set(cacheKey,res);
   return res;
  }
  const archive=await loadArchiveShard('bilibili');
  if(Array.isArray(archive?.[id])&&archive[id].length){
   const res={comments:archive[id],total:archive[id].length,archived:true,provider:'bilibili'};
   liveCommentsCache.set(cacheKey,res);
   return res;
  }
  const aid=item?.bilibiliAid;
  if(aid&&/^\d{1,18}$/.test(String(aid))){
   const response=await fetch(`/api/comments/bilibili/${encodeURIComponent(String(aid))}`,{signal:AbortSignal.timeout(7000)});
   if(response.ok){
    const data=await response.json();
    const list=Array.isArray(data?.comments)?data.comments:[];
    const res={comments:list,total:Number(data?.total)||list.length,provider:'bilibili',live:true};
    liveCommentsCache.set(cacheKey,res);
    return res;
   }
  }
  const res={comments:[],total:0,provider:'bilibili'};
  liveCommentsCache.set(cacheKey,res);
  return res;
 }
 const archive=await loadArchiveShard(id.slice(-2));
 if(Array.isArray(archive?.[id])){
  const res={comments:archive[id],total:archive[id].length,archived:true,provider:'tiktok'};
  liveCommentsCache.set(cacheKey,res);
  return res;
 }
 const response=await fetch(`/api/comments/tiktok/${encodeURIComponent(id)}`,{signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error('Comments unavailable');
 const data=await response.json();
 liveCommentsCache.set(cacheKey,data);
 return data;
}
async function syncFeedCommentCount(item){
 if(!item||view!=='feed')return;
 const key=canonicalVideoId(item.id),localCount=currentComments(key).length;
 const provider=providerOf(item);
 const id=provider==='tiktok'?(item.tiktokId||item.externalId):provider==='bilibili'?(item.bilibiliId||item.externalId):provider==='youtube'?(item.youtubeId||item.externalId):'';
 let remoteCount=0;
 if(provider==='tiktok'&&/^\d{16,22}$/.test(id)){
  const ck=`tiktok:${id}`;
  if(liveCommentsCache.has(ck))remoteCount=liveCommentsCache.get(ck)?.total||liveCommentsCache.get(ck)?.comments?.length||0;
  else{
   const shard=await loadArchiveShard(id.slice(-2));
   if(Array.isArray(shard?.[id]))remoteCount=shard[id].length;
  }
 }else if(provider==='bilibili'&&/^BV[0-9A-Za-z]{10}$/.test(id)){
  const ck=`bilibili:${id}`;
  if(liveCommentsCache.has(ck))remoteCount=liveCommentsCache.get(ck)?.total||liveCommentsCache.get(ck)?.comments?.length||0;
  else{
   const richShard=await loadArchiveShard(biliCommentShard(id));
   if(richShard?.[id]?.c?.length)remoteCount=Number(richShard[id].t)||richShard[id].c.length;
   else{
    const shard=await loadArchiveShard('bilibili');
    if(Array.isArray(shard?.[id]))remoteCount=shard[id].length;
   }
  }
 }else if(provider==='youtube'&&/^[A-Za-z0-9_-]{11}$/.test(id)){
  const ck=`youtube:${id}:relevance`;
  if(liveCommentsCache.has(ck))remoteCount=liveCommentsCache.get(ck)?.total||liveCommentsCache.get(ck)?.comments?.length||0;
 }
 if(current()?.id!==item.id)return;
 const total=localCount+remoteCount;
 const label=$('[data-action="comments"] small',root);
 if(label)label.textContent=total>0?(total>=1000?compactCount(total):number(total)):'Обсудить';
}
function renderCommentCard({cid,rawId='',author,avatar='',text='',textRu='',likes=0,emotes=null,sticker=null,pictures=null,photoIds=null,replies=null,rcount=0,canExpandReplies=false,isMe=false,at=0,deleteIdx=-1,showRu=false}){
 const liked=state.commentLikes.includes(cid);
 const baseLikes=Number(likes)||0,shownLikes=baseLikes+(liked?1:0);
 const translatable=needsTranslation(text);
 const translatedText=textRu||translationCache.get(text)||'';
 const activeText=(showRu&&translatedText)?translatedText:text;
 const body=formatCommentBody(activeText,emotes);
 const stickerHtml=sticker&&typeof sticker.img==='string'&&sticker.img.startsWith('/assets/')
  ?`<div class="comment-sticker-card"><img src="${esc(sticker.img)}" alt="${esc(sticker.label||'Стикер')}" loading="lazy"><span>${esc(sticker.label||'')}</span></div>`:'';
 const staticPics=Array.isArray(pictures)?pictures.filter(isSafeMediaImg):[];
 const localPids=Array.isArray(photoIds)?photoIds.filter(p=>typeof p==='string'&&p):[];
 const photosHtml=(staticPics.length||localPids.length)?`<div class="comment-photos">${
  staticPics.map(src=>`<button type="button" class="comment-photo-btn" data-zoom-src="${esc(src)}" aria-label="Открыть фото"><img src="${esc(src)}" referrerpolicy="no-referrer" alt="Фото в комментарии" loading="lazy"></button>`).join('')+
  localPids.map(pid=>`<button type="button" class="comment-photo-btn" data-photo-id="${esc(pid)}" aria-label="Открыть фото"><img data-idb-photo="${esc(pid)}" alt="Фото в комментарии" loading="lazy"></button>`).join('')
 }</div>`:'';
 const subList=Array.isArray(replies)&&replies.length?replies:[];
 const remainingReplies=Math.max(0,(Number(rcount)||0)-subList.length);
 const repliesHtml=(subList.length||(canExpandReplies&&remainingReplies>0))?`<div class="comment-replies">${subList.map(sr=>{
  const sTr=translationCache.get(sr.text)||'';
  const sActive=(showRu&&sTr)?sTr:(sr.text||'');
  const sBody=formatCommentBody(sActive,sr.emotes);
  const sLikes=Number(sr.likes)||0;
  const sAv=isSafeAvatarImg(sr.avatar)?`<img class="avatar-img" src="${esc(sr.avatar)}" referrerpolicy="no-referrer" alt="" loading="lazy">`:'';
  return `<div class="comment-reply-item"><span class="reply-avatar" style="background:${avatarStyle(sr.author)}">${esc(avatarGlyph(sr.author))}${sAv}</span><div class="reply-body"><div class="reply-meta"><strong>${esc(sr.author)}</strong>${sr.at?`<time>${esc(timeAgo(sr.at))}</time>`:''}${sLikes?`<span class="reply-likes">♥ ${compactCount(sLikes)}</span>`:''}</div><p class="reply-text">${sBody.html}</p></div></div>`;
 }).join('')}${remainingReplies>0?(canExpandReplies&&rawId?`<button type="button" class="reply-expand-btn" data-expand-replies="${esc(rawId)}">Показать ещё ${number(remainingReplies)} ${plural(remainingReplies,['ответ','ответа','ответов'])}</button>`:`<span class="reply-more-count">Ещё ${number(remainingReplies)} ${plural(remainingReplies,['ответ','ответа','ответов'])} в ветке</span>`):''}</div>`:'';
 const avImg=isSafeAvatarImg(avatar)?`<img class="avatar-img" src="${esc(avatar)}" referrerpolicy="no-referrer" alt="" loading="lazy">`:'';
 return `<article class="comment-card ${isMe?'comment-mine':''}"><span class="comment-avatar" style="background:${isMe?'linear-gradient(135deg,#d9bfff,#8d67e8)':avatarStyle(author)}">${esc(avatarGlyph(author))}${avImg}</span><div class="comment-body"><div class="comment-meta"><strong>${esc(author)}</strong>${isMe?'<span class="comment-me-badge">Вы</span>':''}${at?`<time>${esc(timeAgo(at))}</time>`:''}${showRu&&translatedText?'<span class="comment-tr-tag">Перевод</span>':''}</div>${body.html?(body.emoteOnly?body.html:`<p class="comment-text">${body.html}</p>`):''}${stickerHtml}${photosHtml}<div class="comment-actions"><button type="button" data-reply-author="${esc(author)}">Ответить</button>${translatable?`<button type="button" class="comment-tr-btn ${showRu&&translatedText?'active':''}" data-toggle-tr="${esc(cid)}">${icon('globe')}${showRu&&translatedText?'Оригинал':'Перевести'}</button>`:''}${isMe&&deleteIdx>=0?`<button type="button" class="comment-delete" data-delete-comment="${deleteIdx}">Удалить</button>`:''}</div>${repliesHtml}</div><button type="button" class="comment-like ${liked?'liked':''}" data-like-comment="${esc(cid)}" data-base-likes="${baseLikes}" aria-label="Нравится комментарий" aria-pressed="${liked}">${icon('heart')}${shownLikes?`<small>${compactCount(shownLikes)}</small>`:''}</button></article>`;
}
function commentSkeleton(){
 return `<div class="comment-skeletons" aria-hidden="true">${[1,2,3].map(()=>`<div class="comment-skeleton"><span class="sk-av"></span><div class="sk-lines"><span class="sk-name"></span><span class="sk-text"></span></div></div>`).join('')}</div>`;
}
function commentEmptyState(sub='Оставь первую мысль, стикер или фото об этом эдите — всё сохранится в твоей коллекции.'){
 return `<div class="comments-empty"><span>${icon('message')}</span><strong>Пока без комментариев</strong><p>${esc(sub)}</p></div>`;
}
const QUICK_REACTIONS=['🔥 Пик','💜 В самое сердце','⚡ Мурашки','🎬 Монтаж бог','😭 Стекло','🐐 База'];
function showComments(){
 const item=current();if(!item)return;
 const key=canonicalVideoId(item.id),provider=providerOf(item);
 const id=provider==='tiktok'?(item.tiktokId||item.externalId||parseMediaLink(item.url)?.externalId)
  :provider==='bilibili'?(item.bilibiliId||item.externalId||parseMediaLink(item.url)?.externalId)
  :provider==='youtube'?(item.youtubeId||item.externalId||parseMediaLink(item.url)?.youtubeId):'';
 let ytOrder='relevance';
 const currentCacheKey=()=>id?(provider==='youtube'?`${provider}:${id}:${ytOrder}`:`${provider}:${id}`):'';
 const url=safeURL(item.url);
 const initCache=currentCacheKey()&&liveCommentsCache.get(currentCacheKey());
 let sourceList=initCache?.comments||[];
 let sourceTotal=Number(initCache?.total)||sourceList.length;
 let nextPageToken=initCache?.nextPageToken||null;
 let commentsDisabled=Boolean(initCache?.disabled);
 let loadingMore=false,translateAllActive=false;
 const translatedIds=new Set();
 const seedPretranslated=list=>{
  for(let i=0;i<list.length;i++){
   const c=list[i];
   if(c?.textRu){
    translationCache.set(c.text,c.textRu);
    translatedIds.add(`${provider}:${id}:${c.id||i}`);
   }
  }
 };
 seedPretranslated(sourceList);
 let pendingPhotos=[],pendingSticker=null,pickerOpen=false,pickerTab='stickers',translatingAll=false;
 commentDraftCleanup=()=>{pendingPhotos.forEach(p=>URL.revokeObjectURL(p.previewUrl));pendingPhotos=[];};
 const localItems=()=>currentComments(key).map((c,idx)=>({...c,idx})).reverse();
 const allForeignTexts=()=>{
  const out=[];
  for(let i=0;i<sourceList.length;i++){
   const c=sourceList[i],cid=`${provider}:${id}:${c.id||i}`;
   if(needsTranslation(c.text))out.push({cid,text:c.text,isSub:false});
   if(Array.isArray(c.replies)){
    for(const sr of c.replies){
     if(needsTranslation(sr.text))out.push({cid,text:sr.text,isSub:true});
    }
   }
  }
  for(const c of localItems()){
   const cid=`my:${key}:${c.at||c.idx}`;
   if(needsTranslation(c.text))out.push({cid,text:c.text,isSub:false});
  }
  return out;
 };
 const syncTranslateBtn=()=>{
  const btn=$('#translate-all-btn');if(!btn)return;
  const foreign=allForeignTexts();
  btn.hidden=!foreign.length;
  if(!foreign.length)return;
  const topForeign=foreign.filter(f=>!f.isSub);
  const allShown=(topForeign.length?topForeign:foreign).every(f=>translatedIds.has(f.cid)&&translationCache.has(f.text));
  btn.classList.toggle('active',allShown);
  btn.disabled=translatingAll;
  btn.innerHTML=`${icon('globe')}<span>${translatingAll?'Переводим…':allShown?'Оригинал':'Перевести'}</span>`;
 };
 const renderMine=()=>{
  const html=localItems().map(c=>{
   const cid=`my:${key}:${c.at||c.idx}`;
   return renderCommentCard({cid,author:state.profile.name,text:c.text||'',sticker:c.sticker||null,photoIds:c.photoIds||null,isMe:true,at:c.at,deleteIdx:c.idx,showRu:translatedIds.has(cid)});
  }).join('');
  return html;
 };
 const renderSource=list=>{
  const cards=list.map((c,i)=>{
   const cid=`${provider}:${id}:${c.id||i}`;
   const canExpand=provider==='youtube'&&Boolean(c.id)&&((Number(c.rcount)||0)>(c.replies?.length||0)||Boolean(c.repliesNextToken));
   return renderCommentCard({cid,rawId:c.id||'',author:c.author,avatar:c.avatar||'',text:c.text||'',textRu:c.textRu||'',likes:c.likes||0,at:c.at||0,emotes:c.emotes||null,pictures:c.pictures||null,replies:c.replies||null,rcount:c.rcount||0,canExpandReplies:canExpand,showRu:translatedIds.has(cid)});
  }).join('');
  let footer='';
  if(provider==='youtube'&&nextPageToken){
   const totalLbl=Math.max(sourceTotal,list.length);
   footer=`<button type="button" class="comments-load-more" id="load-more-comments" ${loadingMore?'disabled':''}>${loadingMore?'Загружаем ещё…':`Загрузить ещё комментарии <small>(${number(list.length)} из ${number(totalLbl)})</small>`}</button>`;
  }else if(sourceTotal>list.length&&url){
   footer=`<div class="comments-more-note"><span>Показаны топ-${list.length} из ${number(sourceTotal)} комментариев</span><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Все на ${esc(providerLabel(provider))} ${icon('external')}</a></div>`;
  }
  return cards+footer;
 };
 const repaintComments=()=>{
  const localBox=$('#local-comments'),sourceBox=$('#source-comments');
  if(localBox){localBox.innerHTML=renderMine();hydrateCommentPhotos(localBox);}
  if(sourceBox&&sourceList.length){sourceBox.innerHTML=renderSource(sourceList);}
  syncTranslateBtn();
 };
 const renderAttachPreview=()=>{
  const box=$('#comment-attach-preview');if(!box)return;
  if(!pendingPhotos.length&&!pendingSticker){box.hidden=true;box.innerHTML='';return;}
  box.hidden=false;
  box.innerHTML=pendingPhotos.map((p,i)=>`<div class="attach-chip"><img src="${esc(p.previewUrl)}" alt=""><button type="button" data-remove-photo="${i}" aria-label="Убрать фото">${icon('close')}</button></div>`).join('')+
   (pendingSticker?`<div class="attach-chip attach-sticker"><img src="${esc(pendingSticker.img)}" alt=""><span>${esc(pendingSticker.label)}</span><button type="button" data-remove-sticker aria-label="Убрать стикер">${icon('close')}</button></div>`:'');
 };
 const renderPickerGrid=()=>{
  const grid=$('#sticker-picker-grid');if(!grid)return;
  $$('[data-picker-tab]').forEach(b=>b.classList.toggle('active',b.dataset.pickerTab===pickerTab));
  if(pickerTab==='stickers'){
   grid.className='sticker-grid stickers-mode';
   grid.innerHTML=MEDIATOK_STICKERS.map(s=>`<button type="button" class="sticker-option" data-pick-sticker="${esc(s.id)}"><img src="${esc(s.img)}" alt="${esc(s.label)}" loading="lazy"><span>${esc(s.label)}</span></button>`).join('');
  }else{
   grid.className='sticker-grid emotes-mode';
   grid.innerHTML=BILI_EMOTE_PACK.map(e=>`<button type="button" class="emote-option" data-pick-emote="${esc(e.code)}" title="${esc(e.label)}"><img src="${esc(e.src)}" alt="${esc(e.label)}" loading="lazy"><small>${esc(e.label)}</small></button>`).join('');
  }
 };
 const setPicker=open=>{
  pickerOpen=open;
  const tray=$('#sticker-picker'),btn=$('#sticker-toggle-btn'),reacts=$('.comment-reactions');
  if(tray)tray.hidden=!open;
  if(btn){btn.classList.toggle('active',open);btn.setAttribute('aria-expanded',String(open));}
  if(reacts)reacts.hidden=open;
  if(open)renderPickerGrid();
 };
 const updateTotal=(emptyMsg)=>{
  const n=currentComments(key).length+Math.max(sourceList.length,sourceTotal);
  const formatted=n>=1000?compactCount(n):(n?number(n):'0');
  const badge=$('#comments-badge');if(badge)badge.textContent=formatted;
  const rail=$('[data-action="comments"] small',root);if(rail)rail.textContent=n>0?formatted:'Обсудить';
  const emptyBox=$('#comments-empty-slot');
  if(emptyBox)emptyBox.innerHTML=(!currentComments(key).length&&!sourceList.length)?commentEmptyState(emptyMsg):'';
  syncTranslateBtn();
 };
 const posterUrl=feedPosterSrc(item);
 const initTotal=currentComments(key).length+Math.max(sourceList.length,sourceTotal);
 const ytSortBar=provider==='youtube'&&id?`<div class="comments-sort-bar" role="tablist" aria-label="Сортировка комментариев"><button type="button" class="${ytOrder==='relevance'?'active':''}" data-yt-order="relevance">Популярные</button><button type="button" class="${ytOrder==='time'?'active':''}" data-yt-order="time">Сначала новые</button></div>`:'';
 showDialog(`
  <div class="dialog-header comments-header">
   <div class="comments-title-wrap"><h2 id="dialog-title">Комментарии</h2><span class="comments-badge" id="comments-badge">${initTotal>=1000?compactCount(initTotal):number(initTotal)}</span></div>
   <div class="comments-header-right">
    <button type="button" class="comments-translate-btn" id="translate-all-btn" hidden>${icon('globe')}<span>Перевести</span></button>
    <button data-action="close-dialog" aria-label="Закрыть">${icon('close')}</button>
   </div>
  </div>
  <div class="comments-context">
   <img src="${esc(posterUrl)}" referrerpolicy="no-referrer" data-fallback-src="${esc(imgFor(item))}" alt="" id="comments-ctx-img">
   <div class="comments-context-info">
    <span class="comments-fandom">✦ ${esc(item.series||'Эдит')}${provider==='bilibili'?' · Bilibili':provider==='youtube'?' · YouTube':''}</span>
    <strong>${esc(cleanTitle(item.title))}</strong>
   </div>
   ${url?`<a class="comments-source-pill" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Источник ${icon('external')}</a>`:''}
  </div>
  ${ytSortBar}
  <div class="comment-list" id="comment-list">
   <div id="local-comments">${renderMine()}</div>
   <div id="source-comments" aria-live="polite">${initCache?renderSource(sourceList):(id?commentSkeleton():'')}</div>
   <div id="comments-empty-slot">${!id&&!currentComments(key).length?commentEmptyState():(initCache&&!sourceList.length&&!currentComments(key).length?commentEmptyState(commentsDisabled?'Автор отключил комментарии под этим видео на YouTube.':undefined):'')}</div>
  </div>
  <div class="comments-composer-wrap">
   <div class="comment-attach-preview" id="comment-attach-preview" hidden></div>
   <div class="sticker-picker" id="sticker-picker" hidden>
    <div class="sticker-picker-tabs">
     <button type="button" class="active" data-picker-tab="stickers">Стикеры Mediatok</button>
     <button type="button" data-picker-tab="emotes">Эмоуты Bilibili</button>
    </div>
    <div class="sticker-grid" id="sticker-picker-grid"></div>
   </div>
   <div class="comment-reactions" aria-label="Быстрые реакции">${QUICK_REACTIONS.map(r=>`<button type="button" class="reaction-chip" data-reaction="${esc(r)}">${esc(r)}</button>`).join('')}</div>
   <form class="comment-form" id="comment-form">
    <label class="composer-tool" title="Прикрепить фото или мем"><input type="file" id="comment-photo-input" accept="image/*" multiple hidden>${icon('image')}</label>
    <button type="button" class="composer-tool" id="sticker-toggle-btn" aria-label="Стикеры и эмоуты" aria-expanded="false" title="Стикеры и эмоуты">${icon('smile')}</button>
    <input class="comment-input" id="comment-input" maxlength="500" placeholder="Комментарий, стикер или фото…" aria-label="Личный комментарий" autocomplete="off">
    <button class="comment-send" type="submit" aria-label="Отправить">${icon('send')}</button>
   </form>
  </div>
  <div class="comment-lightbox" id="comment-lightbox" hidden>
   <button type="button" class="lightbox-close" data-close-lightbox aria-label="Закрыть фото">${icon('close')}</button>
   <img id="comment-lightbox-img" referrerpolicy="no-referrer" alt="Фото из комментария">
  </div>`,false,'comments');
 const ctxImg=$('#comments-ctx-img');
 if(ctxImg)ctxImg.addEventListener('error',()=>{if(ctxImg.dataset.done)return;ctxImg.dataset.done='1';ctxImg.src=ctxImg.dataset.fallbackSrc;},{once:true});
 const source=$('#source-comments'),listEl=$('#comment-list'),input=$('#comment-input'),photoInput=$('#comment-photo-input');
 if(listEl)listEl.addEventListener('error',e=>{if(e.target?.classList?.contains('avatar-img'))e.target.remove();},true);
 hydrateCommentPhotos($('#local-comments'));
 syncTranslateBtn();
 const addDraftFiles=files=>{
  const list=Array.from(files||[]).filter(f=>f&&f.type.startsWith('image/'));
  if(!list.length)return;
  for(const file of list){
   if(pendingPhotos.length>=3){toast('Можно прикрепить до 3 фото за раз');break;}
   if(file.size>12*1024*1024){toast('Картинка больше 12 МБ');continue;}
   pendingPhotos.push({file,previewUrl:URL.createObjectURL(file)});
  }
  renderAttachPreview();
 };
 if(photoInput)photoInput.addEventListener('change',e=>{addDraftFiles(e.target.files);e.target.value='';});
 if(input)input.addEventListener('paste',e=>{
  const files=Array.from(e.clipboardData?.items||[]).filter(it=>it.type.startsWith('image/')).map(it=>it.getAsFile()).filter(Boolean);
  if(files.length){e.preventDefault();addDraftFiles(files);}
 });
 const submitComment=async(overrideSticker=null)=>{
  const text=(input?.value||'').trim();
  const sticker=overrideSticker||pendingSticker;
  const photos=[...pendingPhotos];
  if(!text&&!sticker&&!photos.length)return;
  const sendBtn=$('.comment-send');if(sendBtn)sendBtn.disabled=true;
  try{
   const photoIds=[];
   for(const p of photos){
    const compressed=await compressCommentImage(p.file);
    const saved=await saveCommentPhotoBlob(compressed);
    photoIds.push(saved.id);
   }
   photos.forEach(p=>URL.revokeObjectURL(p.previewUrl));
   pendingPhotos=[];pendingSticker=null;
   const entry={text,at:Date.now()};
   if(sticker)entry.sticker={id:sticker.id,img:sticker.img,label:sticker.label};
   if(photoIds.length)entry.photoIds=photoIds;
   state.comments[key]=[...currentComments(key),entry];
   persist();
   if(input)input.value='';
   renderAttachPreview();
   setPicker(false);
   repaintComments();
   updateTotal();
   if(listEl)listEl.scrollTo({top:0,behavior:'smooth'});
  }catch(err){
   toast(err?.message||'Не удалось сохранить фото в комментарии.');
  }finally{
   if(sendBtn)sendBtn.disabled=false;
  }
 };
 const autoTranslateBilibili=async()=>{
  if(provider!=='bilibili'||!sourceList.length)return;
  const foreign=allForeignTexts();
  const need=foreign.filter(f=>!translationCache.has(f.text));
  if(!need.length){
   foreign.forEach(f=>translatedIds.add(f.cid));
   if(source?.isConnected)repaintComments();
   return;
  }
  translatingAll=true;syncTranslateBtn();
  try{
   const firstWave=need.filter(f=>!f.isSub).slice(0,8);
   if(firstWave.length){
    await translateBatch(firstWave.map(f=>f.text));
    firstWave.forEach(f=>{if(translationCache.has(f.text))translatedIds.add(f.cid);});
    if(source?.isConnected)repaintComments();
   }
   const rest=foreign.filter(f=>!translationCache.has(f.text));
   if(rest.length&&source?.isConnected){
    await translateBatch(rest.map(f=>f.text));
    foreign.forEach(f=>{if(translationCache.has(f.text))translatedIds.add(f.cid);});
   }
  }catch{/* Keep original Chinese comments if translator temporarily unavailable. */}
  finally{
   translatingAll=false;
   if(source?.isConnected)repaintComments();
  }
 };
 const fetchSourcePage=async(pageToken='')=>{
  if(!id||!source?.isConnected)return;
  const reqOrder=ytOrder;
  if(!pageToken){
   source.innerHTML=commentSkeleton();
   const emptyBox=$('#comments-empty-slot');if(emptyBox)emptyBox.innerHTML='';
  }else{
   loadingMore=true;
   const btn=$('#load-more-comments');if(btn){btn.disabled=true;btn.textContent='Загружаем ещё…';}
  }
  try{
   const res=await readComments(provider,id,item,{order:reqOrder,pageToken});
   if(!source?.isConnected||ytOrder!==reqOrder)return;
   sourceList=Array.isArray(res.comments)?res.comments:[];
   sourceTotal=Number(res.total)||sourceList.length;
   nextPageToken=res.nextPageToken||null;
   commentsDisabled=Boolean(res.disabled);
   loadingMore=false;
   seedPretranslated(sourceList);
   if(translateAllActive){
    const need=allForeignTexts().filter(f=>!translationCache.has(f.text));
    if(need.length){
     translatingAll=true;syncTranslateBtn();
     await translateBatch(need.slice(0,50).map(f=>f.text)).catch(()=>{});
     allForeignTexts().forEach(f=>{if(translationCache.has(f.text))translatedIds.add(f.cid);});
     translatingAll=false;
    }
   }
   source.innerHTML=renderSource(sourceList);
   updateTotal(commentsDisabled?'Автор отключил комментарии под этим видео на YouTube.':undefined);
   if(!pageToken)void autoTranslateBilibili();
  }catch(err){
   loadingMore=false;
   if(!source?.isConnected)return;
   if(pageToken){
    source.innerHTML=renderSource(sourceList);
    toast('Не удалось загрузить следующую страницу комментариев');
    return;
   }
   sourceList=[];sourceTotal=0;nextPageToken=null;source.innerHTML='';
   const msg=err?.code==='missing_api_key'
    ?'Для загрузки всех комментариев YouTube нужно подключить ключ YOUTUBE_API_KEY в Cloudflare Workers.'
    :err?.code==='quota_exceeded'
    ?'Дневная квота YouTube API исчерпана — обновится завтра. Ты всё равно можешь оставить свой комментарий!'
    :'Внешние комментарии сейчас недоступны, но ты можешь оставить заметку, стикер или фото.';
   updateTotal(msg);
  }
 };
 if(id&&!initCache)void fetchSourcePage('');
 else if(initCache&&provider==='bilibili')void autoTranslateBilibili();
 $('#dialog-content').onclick=async e=>{
  const closeLb=e.target.closest('[data-close-lightbox]');
  if(closeLb||e.target.id==='comment-lightbox'){const lb=$('#comment-lightbox');if(lb)lb.hidden=true;return;}
  const ytOrderBtn=e.target.closest('[data-yt-order]');
  if(ytOrderBtn&&provider==='youtube'){
   const nextOrder=ytOrderBtn.dataset.ytOrder==='time'?'time':'relevance';
   if(nextOrder===ytOrder)return;
   ytOrder=nextOrder;
   $$('[data-yt-order]').forEach(b=>b.classList.toggle('active',b.dataset.ytOrder===ytOrder));
   const hit=liveCommentsCache.get(currentCacheKey());
   if(hit){
    sourceList=hit.comments||[];sourceTotal=Number(hit.total)||sourceList.length;
    nextPageToken=hit.nextPageToken||null;commentsDisabled=Boolean(hit.disabled);
    source.innerHTML=renderSource(sourceList);updateTotal();
   }else void fetchSourcePage('');
   return;
  }
  if(e.target.closest('#load-more-comments')&&nextPageToken&&!loadingMore){
   void fetchSourcePage(nextPageToken);
   return;
  }
  const expandBtn=e.target.closest('[data-expand-replies]');
  if(expandBtn&&provider==='youtube'){
   const parentId=expandBtn.dataset.expandReplies;
   const target=sourceList.find(c=>c.id===parentId);
   if(!target)return;
   expandBtn.disabled=true;expandBtn.textContent='Загружаем ответы…';
   try{
    const qs=new URLSearchParams();
    if(target.repliesNextToken)qs.set('pageToken',target.repliesNextToken);
    const r=await fetch(`/api/comments/youtube-replies/${encodeURIComponent(parentId)}${qs.toString()?`?${qs}`:''}`,{signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw new Error('failed');
    const data=await r.json();
    const incoming=Array.isArray(data?.replies)?data.replies:[];
    const prev=target.repliesLoadedAll?(target.replies||[]):[];
    const merged=[...prev,...incoming.filter(x=>!prev.some(p=>p.id===x.id))];
    target.replies=merged;
    target.repliesLoadedAll=true;
    target.repliesNextToken=data?.nextPageToken||null;
    if(!target.repliesNextToken)target.rcount=merged.length;
    if(translateAllActive){
     const need=merged.filter(sr=>needsTranslation(sr.text)&&!translationCache.has(sr.text)).map(sr=>sr.text);
     if(need.length)await translateBatch(need).catch(()=>{});
     translatedIds.add(`${key}:src:${target.id}`);
    }
    if(source?.isConnected)repaintComments();
   }catch{
    toast('Не удалось загрузить ветку ответов');
    if(source?.isConnected)repaintComments();
   }
   return;
  }
  const zoomBtn=e.target.closest('.comment-photo-btn');
  if(zoomBtn){
   let src=zoomBtn.dataset.zoomSrc;
   if(!src&&zoomBtn.dataset.photoId)src=await loadCommentPhotoUrl(zoomBtn.dataset.photoId);
   const lb=$('#comment-lightbox'),lbImg=$('#comment-lightbox-img');
   if(src&&lb&&lbImg){lbImg.src=src;lb.hidden=false;}
   return;
  }
  const trAllBtn=e.target.closest('#translate-all-btn');
  if(trAllBtn&&!translatingAll){
   const foreign=allForeignTexts();if(!foreign.length)return;
   const topForeign=foreign.filter(f=>!f.isSub);
   const allShown=(topForeign.length?topForeign:foreign).every(f=>translatedIds.has(f.cid)&&translationCache.has(f.text));
   if(allShown){
    translateAllActive=false;
    foreign.forEach(f=>translatedIds.delete(f.cid));
    repaintComments();
    return;
   }
   translateAllActive=true;
   translatingAll=true;syncTranslateBtn();
   try{
    await translateBatch(foreign.map(f=>f.text));
    foreign.forEach(f=>translatedIds.add(f.cid));
   }catch{
    toast('Переводчик временно не ответил. Попробуй чуть позже.');
   }finally{
    translatingAll=false;
    if($('#comment-list')?.isConnected)repaintComments();
   }
   return;
  }
  const trOneBtn=e.target.closest('[data-toggle-tr]');
  if(trOneBtn){
   const cid=trOneBtn.dataset.toggleTr;
   const matches=allForeignTexts().filter(f=>f.cid===cid);
   if(!matches.length)return;
   const primary=matches.find(f=>!f.isSub)||matches[0];
   if(translatedIds.has(cid)&&translationCache.has(primary.text)){
    translatedIds.delete(cid);repaintComments();return;
   }
   const missing=matches.filter(f=>!translationCache.has(f.text)).map(f=>f.text);
   if(missing.length){
    trOneBtn.textContent='Переводим…';trOneBtn.disabled=true;
    try{await translateBatch(missing);}
    catch{toast('Не удалось перевести комментарий');repaintComments();return;}
   }
   translatedIds.add(cid);
   if($('#comment-list')?.isConnected)repaintComments();
   return;
  }
  const togglePicker=e.target.closest('#sticker-toggle-btn');
  if(togglePicker){setPicker(!pickerOpen);return;}
  const tabBtn=e.target.closest('[data-picker-tab]');
  if(tabBtn){pickerTab=tabBtn.dataset.pickerTab;renderPickerGrid();return;}
  const pickSticker=e.target.closest('[data-pick-sticker]');
  if(pickSticker){
   const s=MEDIATOK_STICKERS.find(x=>x.id===pickSticker.dataset.pickSticker);
   if(!s)return;
   if(!input?.value.trim()&&!pendingPhotos.length){await submitComment(s);}
   else{pendingSticker=s;renderAttachPreview();setPicker(false);input?.focus();}
   return;
  }
  const pickEmote=e.target.closest('[data-pick-emote]');
  if(pickEmote&&input){
   input.value=`${input.value}${pickEmote.dataset.pickEmote}`;
   input.focus();
   return;
  }
  const rmPhoto=e.target.closest('[data-remove-photo]');
  if(rmPhoto){
   const idx=Number(rmPhoto.dataset.removePhoto);
   const [removed]=pendingPhotos.splice(idx,1);
   if(removed)URL.revokeObjectURL(removed.previewUrl);
   renderAttachPreview();return;
  }
  if(e.target.closest('[data-remove-sticker]')){pendingSticker=null;renderAttachPreview();return;}
  const likeBtn=e.target.closest('[data-like-comment]');
  if(likeBtn){
   const cid=likeBtn.dataset.likeComment;
   const base=Number(likeBtn.dataset.baseLikes)||0;
   toggle('commentLikes',cid);
   const on=state.commentLikes.includes(cid);
   const totalLikes=base+(on?1:0);
   likeBtn.classList.toggle('liked',on);
   likeBtn.setAttribute('aria-pressed',String(on));
   likeBtn.innerHTML=`${icon('heart')}${totalLikes?`<small>${compactCount(totalLikes)}</small>`:''}`;
   return;
  }
  const replyBtn=e.target.closest('[data-reply-author]');
  if(replyBtn&&input){
   const tag=`@${replyBtn.dataset.replyAuthor.replace(/\s+/g,'_')} `;
   if(!input.value.startsWith(tag))input.value=tag+input.value;
   input.focus();
   return;
  }
  const delBtn=e.target.closest('[data-delete-comment]');
  if(delBtn){
   const idx=Number(delBtn.dataset.deleteComment);
   const prev=currentComments(key),removed=prev[idx];
   if(removed?.photoIds)void deleteCommentPhotos(removed.photoIds);
   const next=prev.filter((_,i)=>i!==idx);
   if(next.length)state.comments[key]=next;else delete state.comments[key];
   persist();
   repaintComments();
   updateTotal();
   return;
  }
  const reactBtn=e.target.closest('[data-reaction]');
  if(reactBtn&&input){
   const val=reactBtn.dataset.reaction;
   input.value=input.value.trim()?`${input.value.trim()} ${val}`:val;
   input.focus();
  }
 };
 $('#comment-form').addEventListener('submit',async event=>{
  event.preventDefault();
  await submitComment();
 });
}
function showShare(){const item=current();if(!item)return;if(item.local){toast('Поделись исходным видеофайлом: этот эдит хранится на твоём устройстве.');return;}const url=new URL(item.userAdded?item.url:`${location.origin}/`);if(!item.userAdded)url.hash=`view=feed&v=${item.id}`;const canNativeShare=typeof navigator.share==='function';showDialog(`${dialogHeader('Отправь тому, кто поймёт')}<p class="dialog-subtitle">${esc(cleanTitle(item.title))}</p><div class="share-field"><input id="share-url" value="${esc(url.href)}" readonly aria-label="Ссылка на эдит"><button data-action="copy-link" aria-label="Копировать">${icon('link')}</button></div><div class="share-buttons">${canNativeShare?`<button class="primary-button full" data-action="native-share">${icon('share')}Поделиться…</button>`:''}<button class="${canNativeShare?'secondary-button':'primary-button'} full" data-action="copy-link">Скопировать ссылку</button></div>`);}
async function nativeShare(){const item=current(),input=$('#share-url');if(!item||!input||!navigator.share)return;try{await navigator.share({title:`${item.series||'MEDIATOK'} — эдит`,text:cleanTitle(item.title),url:input.value});dialog.close();}catch{}}
async function copyLink(){const input=$('#share-url');if(!input)return;try{await navigator.clipboard.writeText(input.value);toast('Ссылка скопирована');}catch{input.select();const ok=document.execCommand('copy');toast(ok?'Ссылка скопирована':'Выдели и скопируй ссылку');}}
function showUpload(mode='link'){
 uploadFile=null;
 showDialog(`${dialogHeader('Весь твой медиаток — здесь')}<div class="add-tabs"><button data-add-mode="link" class="${mode==='link'?'active':''}">TikTok · Bilibili · Reels · YouTube</button><button data-add-mode="file" class="${mode==='file'?'active':''}">С устройства</button></div>${mode==='file'?`<div class="upload-drop" id="upload-drop">${icon('upload')}<strong id="upload-filename">Выбери эдит или перетащи сюда</strong><span>MP4, WebM, MOV · до 80 МБ</span><input id="upload-input" type="file" accept="video/*" aria-label="Выбрать видео"></div>`:`<label for="upload-url">Ссылки на ролики</label><textarea class="text-field media-link-input" id="upload-url" rows="4" maxlength="24000" placeholder="https://www.bilibili.com/video/BV…&#10;https://www.tiktok.com/@автор/video/…&#10;https://www.instagram.com/reel/…/&#10;https://youtu.be/…" spellcheck="false" autocomplete="off"></textarea><p class="link-help">До 50 ссылок за раз, каждая с новой строки. Поддерживаются Bilibili (BV…), TikTok, Reels и YouTube.</p><div id="link-preview" class="link-preview" aria-live="polite"></div>`}<label for="upload-caption">Название эдита <span class="optional-label">необязательно</span></label><input class="text-field" id="upload-caption" maxlength="200" placeholder="Этот персонаж — абсолютный пик"><label for="upload-series">Произведение / персонаж</label><input class="text-field" id="upload-series" maxlength="80" placeholder="Например, Subahibi"><p class="upload-note">${mode==='file'?'Видео сохранится':'Ссылки сохранятся'} в твоём браузере и появятся в личной ленте.</p><p class="form-error" id="upload-error" hidden></p><button class="primary-button upload-submit" data-action="${mode==='file'?'save-upload':'save-link'}" ${mode==='file'?'disabled':''}>Добавить в мою ленту</button>`);
 if(mode!=='file'){$('#upload-url').addEventListener('input',previewMediaLinks);return;}
 const pick=file=>{if(!file)return;uploadFile=file;$('#upload-filename').textContent=file.name;$('.upload-submit').disabled=false;$('#upload-error').hidden=true;};
 $('#upload-input').addEventListener('change',e=>pick(e.target.files[0]));const drop=$('#upload-drop');drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('dragging');});drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('dragging');pick(e.dataTransfer.files[0]);});
}
function linkLines(){return ($('#upload-url')?.value||'').split(/\r?\n/).map((value,index)=>({value:value.trim(),line:index+1})).filter(x=>x.value);}
function previewMediaLinks(){const lines=linkLines(),counts={};for(const line of lines){const parsed=parseMediaLink(line.value);if(parsed)counts[parsed.provider]=(counts[parsed.provider]||0)+1;}const known=Object.values(counts).reduce((a,b)=>a+b,0);$('#link-preview').innerHTML=Object.entries(counts).map(([p,n])=>`<span>${icon(p==='tiktok'?'bolt':p)}${esc(platformTitle(p))} · ${n}</span>`).join('')+(lines.length>known?`<small>Проверь ${lines.length-known} ${plural(lines.length-known,['ссылку','ссылки','ссылок'])}</small>`:'');const caption=$('#upload-caption');caption.disabled=lines.length>1;caption.placeholder=lines.length>1?'Для подборки названия формируются автоматически':'Этот персонаж — абсолютный пик';$('#upload-error').hidden=true;}
function uploadError(text){const el=$('#upload-error');if(el){el.hidden=false;el.textContent=text;}const button=$('.upload-submit');if(button){button.disabled=false;button.textContent='Добавить в мою ленту';}}
function saveLink(){
 const lines=linkLines();if(!lines.length){uploadError('Вставь хотя бы одну ссылку на Bilibili, TikTok, Reel или видео YouTube.');return;}
 if(lines.length>50){uploadError('За один раз можно добавить до 50 ссылок. Раздели подборку на несколько частей.');return;}
 const entries=lines.map(line=>({...line,parsed:parseMediaLink(line.value)}));const invalid=entries.filter(x=>!x.parsed);
 if(invalid.length){const short=invalid.some(x=>/https?:\/\/(?:vm|vt)\.tiktok\.com\//i.test(x.value));uploadError(`Проверь строки ${invalid.map(x=>x.line).join(', ')}. ${short?'Для короткой ссылки TikTok открой ролик в браузере и скопируй полный адрес вида tiktok.com/@автор/video/123… .':'Нужен адрес отдельного ролика Bilibili (video/BV…), TikTok, Reels или YouTube. Ссылки на профиль и подборку не подходят.'}`);return;}
 const existing=new Map(allVideos().map(v=>[mediaKey(v),v])),added=[],selected=[];
 const caption=$('#upload-caption').value.trim(),series=$('#upload-series').value.trim()||'Моя подборка',known=catalog.videos.find(v=>norm(v.series)===norm(series));
 for(const {parsed} of entries){const key=mediaKey(parsed);if(existing.has(key)){selected.push(existing.get(key));continue;}const item={...parsed,id:`link-${parsed.provider}-${parsed.externalId}`,title:entries.length===1&&caption?caption:`${series} · ${platformTitle(parsed.provider)} ${parsed.externalId.slice(-6)}`,series:known?.series||series,character:known?.series||series,category:known?.category||'Мои эдиты',tags:[series],channel:parsed.channel||'Добавлено тобой',channelUrl:parsed.channelUrl||'',poster:parsed.provider==='youtube'?`https://i.ytimg.com/vi/${parsed.youtubeId}/hqdefault.jpg`:null,durationSeconds:null,userAdded:true,addedAt:new Date().toISOString()};existing.set(key,item);added.push(item);selected.push(item);}
 if(added.length){state.links.unshift(...added);persist();}
 dialogResume=false;dialog.close();openVideo((added[0]||selected[0]).id,allVideos());
 const duplicates=entries.length-added.length;toast(added.length?`Добавлено ${editCount(added.length)}${duplicates?` · уже есть: ${duplicates}`:''}`:'Эти ролики уже есть в твоём медиатоке');
}

let dbPromise;
function getDB() {
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    if(!window.indexedDB){reject(new Error('В этом браузере недоступно локальное хранилище видео.'));return;}
    const request=indexedDB.open('kent-videos',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('videos',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  return dbPromise;
}
async function dbAction(method,value) {
  const db=await getDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('videos',method==='getAll'?'readonly':'readwrite'),store=tx.objectStore('videos');
    const request=value===undefined?store[method]():store[method](value);
    let result;request.onsuccess=()=>{result=request.result;};
    tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
}
function thumbnail(file) {
  return new Promise((resolve,reject)=>{
    const video=document.createElement('video'),url=URL.createObjectURL(file);
    video.preload='auto';video.muted=true;video.playsInline=true;
    let settled=false;
    const done=(value,error)=>{if(settled)return;settled=true;clearTimeout(timer);video.removeAttribute('src');video.load();URL.revokeObjectURL(url);error?reject(error):resolve(value);};
    const timer=setTimeout(()=>done('',new Error('Не удалось прочитать видео. Попробуй MP4 с кодеком H.264.')),12000);
    video.onerror=()=>done('',new Error('Браузер не поддерживает этот формат. Попробуй MP4 с кодеком H.264.'));
    const capture=()=>{try{const canvas=document.createElement('canvas');const ratio=480/video.videoWidth;canvas.width=480;canvas.height=Math.round(video.videoHeight*ratio);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);done(canvas.toDataURL('image/jpeg',.75));}catch{done('');}};
    video.onloadeddata=()=>{if(video.duration>.15){video.currentTime=Math.min(.3,video.duration/3);}else capture();};video.onseeked=capture;video.src=url;
  });
}

async function saveUpload(){if(!uploadFile)return;const file=uploadFile;if(file.size>80*1024*1024){uploadError('Файл больше 80 МБ. Выбери видео поменьше.');return;}if(!file.type.startsWith('video/')&&!/\.(mp4|mov|webm|m4v)$/i.test(file.name)){uploadError('Нужен видеофайл MP4, WebM или MOV.');return;}const title=$('#upload-caption').value.trim()||file.name.replace(/\.[^.]+$/,''),series=$('#upload-series').value.trim()||'Моя история';$('.upload-submit').disabled=true;$('.upload-submit').textContent='Готовим твой эдит…';try{const poster=await thumbnail(file);const item={id:`local-${crypto.randomUUID()}`,title,caption:title,series,character:series,category:'Мои эдиты',tags:[series],local:true,blob:file,poster,created:Date.now(),channel:state.profile.name};await dbAction('put',item);uploads.unshift({...item,src:URL.createObjectURL(file)});dialogResume=false;dialog.close();openVideo(item.id,allVideos());toast('Твой эдит уже в ленте');}catch(e){uploadError(e.name==='QuotaExceededError'?'В браузере не хватает места. Удали старый ролик или выбери меньший файл.':e.message||'Не удалось сохранить видео.');}}
function showEditProfile(){showDialog(`${dialogHeader('Твоя личная эра')}<form class="profile-form" id="profile-form"><label for="profile-name">Имя</label><input class="text-field" id="profile-name" value="${esc(state.profile.name)}" required maxlength="28"><label for="profile-bio">Пара слов о твоём медиатоке</label><textarea class="text-field" id="profile-bio" rows="3" maxlength="160">${esc(state.profile.bio)}</textarea><button class="primary-button" type="submit">Сохранить</button></form>`);$('#profile-form').addEventListener('submit',e=>{e.preventDefault();const name=$('#profile-name').value.trim();if(!name)return;state.profile={name,bio:$('#profile-bio').value.trim()};persist();dialog.close();updateNav();if(view==='profile')renderProfile();toast('Профиль обновлён');});}
function confirmRemove(id){const item=findPersonalVideo(id);if(!item||(!item.local&&!item.userAdded))return;const shared=canonicalVideoId(id)!==id;showDialog(`${dialogHeader('Убрать этот эдит?')}<p class="dialog-subtitle">${esc(item.title)}</p><p class="upload-note">${shared?'Ссылка исчезнет из раздела «Мои эдиты». Ролик, лайки и сохранения останутся в Mediatok.':'Он исчезнет из твоей личной ленты в этом браузере. Исходный файл или видео у автора останется.'}</p><button class="primary-button full" data-confirm-remove="${esc(id)}">Убрать из моих эдитов</button>`);}
async function removeItem(id){const item=findPersonalVideo(id);if(!item)return;const key=mediaKey(item),canonicalId=canonicalVideoId(id);try{if(item.local){await dbAction('delete',id);uploads=uploads.filter(v=>v.id!==id);URL.revokeObjectURL(item.src);}else state.links=state.links.filter(v=>v.id!==id);const retained=mediaLibrary().hasKey(key);if(!retained){const removed=new Set([id,canonicalId]);for(const field of ['saved','liked','seen','recent','hidden'])state[field]=state[field].filter(value=>!removed.has(value));if(removed.has(state.lastVideo))state.lastVideo='';for(const value of removed)delete state.comments[value];}persist();dialogResume=false;dialog.close();go('profile');toast(retained?'Личная ссылка убрана. Ролик остался в Mediatok.':'Эдит убран из твоей ленты');}catch{toast('Не удалось убрать видео. Попробуй ещё раз.');}}
function showAbout(){showDialog(`${dialogHeader('Твоя сторона интернета')}<div class="about-logo">mediatok.</div><div class="about-copy"><p>Место для эдитов, персонажей и историй, которые остаются с тобой. Собрано для SultanKent.</p><p>В каталоге ${editCount(catalog.videos.length)} по ${worldNames().length} произведениям, ${catalog.characters.length} карточек персонажей и ${catalog.art.length} официальных артов, постеров и обоев. У каждого материала есть источник.</p><p>Короткие эдиты, китайские Bilibili MAD, Instagram Reels и YouTube собраны в общей ленте с указанием автора и ссылкой на оригинал. Китайские и англоязычные комментарии переводятся на русский в один тап, а к любому эдиту можно оставить свой комментарий, стикер или фото.</p><p>Часть метаданных TikTok получена из <a href="https://huggingface.co/datasets/datasocial/tiktok-5.6B-videos" target="_blank" rel="noopener noreferrer">TikTok Videos · DataSocial</a> по лицензии <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC 4.0</a> и <a href="https://huggingface.co/datasets/EinzzCookie/tiktok-videos-users-info" target="_blank" rel="noopener noreferrer">EinzzCookie / TikTrack</a> (MIT). Для этой личной подборки удалены повторы и выполнен отбор по темам. Видеофайлы воспроизводятся с исходных платформ.</p><p>Твои загрузки, добавленные ссылки, профиль, комментарии, фото и коллекции сохраняются в этом браузере. Это личное пространство, без общей базы пользователей. Очистка данных сайта удалит локальные записи.</p><p>Арты принадлежат их авторам и издателям. Кнопка источника ведёт на официальную страницу; там же доступны авторские наборы обоев. <a href="/sources.json" target="_blank" rel="noopener">Полный список источников</a>.</p></div>`);}
function showShortcuts(){showDialog(`${dialogHeader('Управляй своей лентой')}<div class="shortcut-list"><div><span>Переключить эдит</span><span><kbd>↑</kbd> <kbd>↓</kbd></span></div><div><span>Пауза</span><kbd>Space</kbd></div><div><span>Звук</span><kbd>M</kbd></div><div><span>Лайк</span><kbd>L</kbd></div><div><span>Чистый просмотр</span><kbd>C</kbd></div><div><span>Поиск</span><kbd>/</kbd></div><div><span>Закрыть окно</span><kbd>Esc</kbd></div></div><p class="upload-note">В Reels управление работает внутри Instagram-плеера. На телефоне используй кнопки рядом с роликом или свайп по его подписи.</p>`);}
function syncSearchClear(){const clear=$('#search-clear'),inp=$('#search');if(clear&&inp)clear.hidden=!inp.value.length;}
function doSearch(value){providerFilter='all';query=value.trim();$('#search').value=query;syncSearchClear();category='Все';seriesFilter='';lengthFilter='all';unseenOnly=false;activeMix='';go('catalog',{keepFilter:true,replace:view==='catalog'});}
function refreshSaveButtons(id){id=canonicalVideoId(id);$$(`[data-save-video="${CSS.escape(id)}"]`).forEach(b=>{const on=state.saved.includes(id);b.classList.toggle('saved',on);b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',on?'Убрать из коллекции':'Сохранить эдит');});updateFeedActions();}
document.addEventListener('click',async e=>{const el=e.target.closest('button,a');if(!el)return;if(el.matches('.brand')){e.preventDefault();go('home');return;}if(el.dataset.view){if(dialog.open){dialogResume=false;dialog.close();}go(el.dataset.view);return;}if(el.dataset.mix){openMix(el.dataset.mix);return;}if(el.dataset.page){catalogPage=Math.max(1,Number(el.dataset.page));renderCatalog();bindDynamic();setHash('push');window.scrollTo({top:0,behavior:'instant'});return;}if(el.dataset.video){if(dialog.open){dialogResume=false;dialog.close();}openVideo(el.dataset.video);return;}if(el.dataset.provider){providerFilter=el.dataset.provider;catalogPage=1;if(view==='feed'){feed=activeMix?recommendationPool():forYouQueue();activeIndex=0;renderFeed();}else renderView();setHash();return;}if(el.dataset.category){category=el.dataset.category;seriesFilter='';activeMix='';shown=24;catalogPage=1;if(view==='feed'){feed=activeMix?recommendationPool():forYouQueue();activeIndex=0;renderFeed();}else renderView();setHash();return;}if(el.dataset.character){if(dialog.open){dialogResume=false;dialog.close();}go('character',{character:el.dataset.character});return;}if(el.dataset.world){go('world',{world:el.dataset.world});return;}if(el.dataset.catalogWorld){providerFilter='all';query='';category='Все';seriesFilter=el.dataset.catalogWorld;lengthFilter='all';unseenOnly=false;$('#search').value='';go('catalog',{keepFilter:true});return;}if(el.dataset.worldFeed){providerFilter='all';const list=catalog.videos.filter(v=>v.series===el.dataset.worldFeed);query='';category='Все';seriesFilter=el.dataset.worldFeed;lengthFilter='all';unseenOnly=false;$('#search').value='';go('feed',{pool:list,keepFilter:true});return;}if(el.dataset.search){doSearch(el.dataset.search);return;}if(el.dataset.saveVideo){toggle('saved',el.dataset.saveVideo);refreshSaveButtons(el.dataset.saveVideo);toast(state.saved.includes(el.dataset.saveVideo)?'Эдит в твоей коллекции':'Убрано из коллекции');if(view==='saved')renderSaved();return;}if(el.dataset.saveCharacter){toggle('characterSaved',el.dataset.saveCharacter);renderCharacter();toast(state.characterSaved.includes(el.dataset.saveCharacter)?'Твой любимый герой':'Герой убран из любимых');return;}if(el.dataset.art){showArt(el.dataset.art);return;}if(el.dataset.saveArt){toggle('artSaved',el.dataset.saveArt);$$('[data-save-art]').filter(b=>b.dataset.saveArt===el.dataset.saveArt).forEach(b=>{b.setAttribute('aria-pressed',String(state.artSaved.includes(el.dataset.saveArt)));if(b.closest('.wallpaper-meta'))b.innerHTML=icon(state.artSaved.includes(el.dataset.saveArt)?'check':'bookmark');else b.innerHTML=icon('bookmark')+(state.artSaved.includes(el.dataset.saveArt)?'В коллекции':'В коллекцию');});toast(state.artSaved.includes(el.dataset.saveArt)?'Арт в твоей коллекции':'Арт убран из коллекции');if(view==='saved')renderSaved();return;}if(el.dataset.background){state.background=el.dataset.background;persist();applyBackground();dialog.close();toast('Новая атмосфера установлена');return;}if(el.dataset.wallKind){wallKind=el.dataset.wallKind;renderWallpapers();return;}if(el.dataset.savedTab){savedTab=el.dataset.savedTab;renderSaved();return;}if(el.dataset.toggleMod){const key=el.dataset.toggleMod;setMod(key,!getMods()[key]);return;}if(el.dataset.addMode){showUpload(el.dataset.addMode);return;}if(el.dataset.removeUpload){confirmRemove(el.dataset.removeUpload);return;}if(el.dataset.confirmRemove){removeItem(el.dataset.confirmRemove);return;}
const action=el.dataset.action;
if(action==='exit-immersive'){
 if(document.fullscreenElement===root){delete root.dataset.nativeFullscreen;await document.exitFullscreen().catch(()=>{});}
 go(feedOrigin||'home',{replace:true,keepFilter:true});return;
}
if(action==='fullscreen'||action==='theater'){await toggleImmersive();return;}
if(action==='immersive-sound'){$('#mute-control')?.click();el.innerHTML=icon(muted?'muted':'volume');el.setAttribute('aria-label',muted?'Включить звук':'Выключить звук');return;}
if(action==='install-app'){location.assign('/install.html');return;}if(action==='start-home-feed')go('feed',{keepFilter:true});if(action==='refresh-home'&&view==='home'){refreshHome();$('[data-action="refresh-home"]')?.focus({preventScroll:true});toast('Подборка обновилась');}if(action==='format'){widePlayer=!widePlayer;updateNav();el.textContent=widePlayer?'16:9':'9:16';}if(action==='random-feed'){go('feed',{pool:shuffled(allVideos().filter(v=>!state.hidden.includes(v.id)))});}if(action==='shuffle-feed'){feed=shuffled(feed);activeIndex=0;renderFeed();toast('Новая последовательность эдитов');}if(action==='for-you-feed'){go('feed');}if(action==='play-results'){const matched=allVideos().filter(matches);const pool=sort==='popular'?ordered(matched):shuffled(matched);go('feed',{pool,keepFilter:true});}if(action==='toggle-unseen'){unseenOnly=!unseenOnly;catalogPage=1;if(view==='feed'){feed=activeMix?recommendationPool():forYouQueue();activeIndex=0;renderFeed();}else{renderCatalog();bindDynamic();}setHash();}if(action==='not-interested'&&current()){const id=current().id;state.hidden=[...new Set([...state.hidden,id])];persist();feed=feed.filter(v=>v.id!==id);activeIndex=Math.min(activeIndex,Math.max(0,feed.length-1));renderFeed();toast('Этот эдит скрыт из рекомендаций');}if(action==='reset-hidden'){state.hidden=[];persist();if(view==='profile')renderProfile();toast('Скрытые эдиты возвращены в рекомендации');}if(action==='reload')location.reload();if(action==='mods')openMods();if(action==='next')navigate(1);if(action==='prev')navigate(-1);if(action==='shuffle'&&feed.length>1){activeIndex=(activeIndex+1+Math.floor(Math.random()*(feed.length-1)))%feed.length;renderFeed();}if(action==='resume-embed'&&currentPlayerMode==='embed-api'&&currentEmbedState===2){await media.resume();return;}if(action==='play'&&currentCapabilities.play){media.toggle();}if(action==='mute'&&currentCapabilities.mute){muted=!muted;media.setMuted(muted);const b=$('#mute-control');if(b){b.innerHTML=icon(muted?'muted':'volume');b.setAttribute('aria-label',muted?'Включить звук':'Выключить звук');}}if(action==='speed'&&currentCapabilities.speed){const rates=[.5,.75,1,1.25,1.5,2];setMod('speed',rates[(rates.indexOf(getMods().speed)+1)%rates.length]);toast(`Скорость ${getMods().speed}×`);}if(action==='like'&&current()){toggle('liked',current().id);updateFeedActions();}if(action==='save'&&current()){toggle('saved',current().id);updateFeedActions();toast(state.saved.includes(current().id)?'Эдит в твоей коллекции':'Убрано из коллекции');}if(action==='follow'&&current()&&channelKey(current())){toggle('following',channelKey(current()));updateFeedActions();toast(state.following.includes(channelKey(current()))?'Автор в твоих подписках':'Подписка отменена');}if(action==='comments')showComments();if(action==='share')showShare();if(action==='native-share')nativeShare();if(action==='copy-link')copyLink();if(action==='upload')showUpload();if(action==='save-upload')saveUpload();if(action==='save-link')saveLink();if(action==='close-dialog')dialog.close();if(action==='edit-profile')showEditProfile();if(action==='about')showAbout();if(action==='shortcuts')showShortcuts();if(action==='retry')mountCurrent();if(action==='more'){const y=scrollY;shown+=18;renderCatalog();bindDynamic();window.scrollTo({top:y,behavior:'instant'});}if(action==='bili-live-search'){void runLiveBilibiliSearch(el);return;}if(action==='reset-background'){state.background='';persist();applyBackground();renderWallpapers();toast('Основная тема возвращена');}});
$('#search-clear')?.addEventListener('click',()=>{clearTimeout(searchTimer);$('#search').value='';syncSearchClear();if(query){query='';catalogPage=1;if(view==='catalog'){renderCatalog();bindDynamic();setHash();}else renderView();}$('#search').focus();});
$('#search-form').addEventListener('submit',e=>{e.preventDefault();clearTimeout(searchTimer);doSearch($('#search').value);$('#search').blur();});$('#search').addEventListener('input',()=>{syncSearchClear();clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if($('#search').value.trim())doSearch($('#search').value);else if(view==='catalog'){query='';catalogPage=1;renderCatalog();bindDynamic();setHash();}},300);});
document.addEventListener('keydown',e=>{if(e.target.closest('input,textarea,select,[contenteditable="true"]')||document.querySelector('dialog[open]'))return;if(e.key==='Escape'&&immersive){$('[data-action="exit-immersive"]')?.click();return;}if(e.key==='Escape'&&theater){theater=false;updateNav();return;}if(e.key==='/'){e.preventDefault();$('#search').focus();return;}if(view!=='feed')return;if(e.key==='ArrowDown'){e.preventDefault();navigate(1);}if(e.key==='ArrowUp'){e.preventDefault();navigate(-1);}if(e.code==='Space'&&currentCapabilities.play&&!e.target.closest('button')){e.preventDefault();media.toggle();}if(e.key.toLowerCase()==='m')$('[data-action="mute"]')?.click();if(e.key.toLowerCase()==='l')$('[data-action="like"]')?.click();if(e.key.toLowerCase()==='c')setMod('clearMode',!getMods().clearMode);});
root.addEventListener('wheel',event=>{
 if(view!=='feed'||event.ctrlKey||dialog.open||!event.target.closest('.watch-stage')||
    event.target.closest('input,select')||Math.abs(event.deltaX)>Math.abs(event.deltaY))return;
 event.preventDefault();
 const now=performance.now();
 if(now-wheelAt>150){wheelAccum=0;wheelHandled=false;}
 wheelAt=now;
 if(wheelHandled)return;
 wheelAccum+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?innerHeight:1);
 if(Math.abs(wheelAccum)>=45){wheelHandled=true;navigate(wheelAccum>0?1:-1);}
},{passive:false});
function routeFromHash(){
 const init=!location.hash&&window.__INITIAL_ROUTE__;if(init){delete window.__INITIAL_ROUTE__;preserveCleanPath=true;}
 const p=init?new URLSearchParams(init):new URLSearchParams(location.hash.slice(1));query=p.get('q')||'';category=categories.includes(p.get('cat'))?p.get('cat'):'Все';seriesFilter=p.get('series')||'';providerFilter=['youtube','tiktok','bilibili','instagram','local'].includes(p.get('source'))?p.get('source'):'all';$('#search').value=query;syncSearchClear();activeMix=p.get('mix')||'';lengthFilter=['30','60','long'].includes(p.get('length'))?p.get('length'):'all';unseenOnly=p.get('unseen')==='1';sort=['popular','curated','short','name'].includes(p.get('sort'))?p.get('sort'):'popular';
 const id=canonicalVideoId(p.get('v')),route=p.get('view'),mix=mixes.find(m=>m.id===activeMix);
 if(id&&findVideo(id)){const pool=activeMix?recommendationPool():[findVideo(id),...forYouQueue(recommendationPool().filter(v=>v.id!==id))];if(!pool.some(v=>v.id===id))pool.unshift(findVideo(id));go('feed',{id,pool,replace:true,keepFilter:true});return;}
 if(route==='character'&&charById(p.get('c')))go('character',{character:p.get('c'),replace:true,keepFilter:true});
 else if(route==='world'&&p.get('world'))go('world',{world:p.get('world'),replace:true,keepFilter:true});
 else go(route&&routeNames[route]?route:'home',{replace:true,keepFilter:true,page:p.get('page')});
}
function restoreRoute(){if(catalog.videos.length&&location.hash!==handledHash)routeFromHash();}
window.addEventListener('hashchange',restoreRoute);
window.addEventListener('popstate',restoreRoute);
window.addEventListener('pageshow',e=>{if(e.persisted&&view==='home'&&catalog.videos.length)refreshHome();});
function attachMetrics(metrics){
 if(!metrics||!catalog.videos.length)return false;
 for(const video of catalog.videos){
  const row=video.tiktokId&&metrics[video.tiktokId];if(row)video.metrics=row;
 }
 return true;
}
function expandBilibiliPic(raw){
 const s=String(raw||'');
 const m=/^([0-2]):(.+)$/.exec(s);
 if(m)return `https://i${m[1]}.hdslb.com/bfs/archive/${m[2]}@480w_300h_1c.webp`;
 if(/^https:\/\/i[0-2]\.hdslb\.com\/bfs\//.test(s))return s;
 return '';
}
function mergeBilibiliRecords(records){
 if(!Array.isArray(records)||!records.length)return 0;
 const existing=new Set(catalog.videos.map(v=>v.bilibiliId).filter(Boolean));
 let added=0;
 for(const rec of records){
  if(!rec||!/^BV[0-9A-Za-z]{10}$/.test(rec.bilibiliId||'')||existing.has(rec.bilibiliId))continue;
  existing.add(rec.bilibiliId);
  catalog.videos.push(rec);
  added++;
 }
 if(added){
  indexCatalog();
  renderSidebar();
  scheduleSearchPrep();
 }
 return added;
}
let biliCatalogPromise=null,biliCatalogLoaded=false;
const liveBiliPages=new Map();
async function loadBilibiliCatalog(){
 if(biliCatalogLoaded)return;
 if(!biliCatalogPromise){
  biliCatalogPromise=fetch('/bilibili-catalog.json',{signal:AbortSignal.timeout(12000)})
   .then(r=>r.ok?r.json():null)
   .then(pack=>{
    biliCatalogLoaded=true;
    if(!pack||!Array.isArray(pack.items))return 0;
    const sArr=Array.isArray(pack.series)?pack.series:[],cArr=Array.isArray(pack.categories)?pack.categories:[];
    const built=[];
    for(const r of pack.items){
     const bvid=String(r[0]||'');
     if(!/^BV[0-9A-Za-z]{10}$/.test(bvid))continue;
     const series=sArr[r[3]]||'Аниме',cat=cArr[r[4]]||'Аниме',author=String(r[5]||'Bilibili UP'),mid=Number(r[6])||0;
     const dur=Number(r[7])||null,poster=expandBilibiliPic(r[8]),views=Number(r[9])||0,favs=Number(r[10])||0;
     built.push({
      id:`bilibili-${bvid}`,provider:'bilibili',externalId:bvid,bilibiliId:bvid,bilibiliAid:Number(r[1])||0,
      url:`https://www.bilibili.com/video/${bvid}/`,title:String(r[2]||`${series} · Bilibili MAD`),
      series,character:series,category:cat,channel:author,channelUrl:mid?`https://space.bilibili.com/${mid}`:'',
      poster:poster||null,durationSeconds:dur,tags:[series,'Bilibili','MAD'],
      metrics:views?{views,plays:views,likes:favs*2,shares:favs,bookmarks:favs}:undefined,
     });
    }
    return mergeBilibiliRecords(built);
   }).catch(()=>{biliCatalogLoaded=true;return 0;});
 }
 return biliCatalogPromise;
}
async function runLiveBilibiliSearch(btn){
 const q=query.trim();if(!q)return;
 const nextPage=(liveBiliPages.get(q.toLowerCase())||0)+1;
 if(nextPage>5){toast('Показаны все 5 страниц живого поиска Bilibili по этому запросу.');return;}
 if(btn){btn.disabled=true;btn.innerHTML=`${icon('bilibili')}Ищем на Bilibili…`;}
 try{
  const res=await fetch(`/api/bilibili/search?q=${encodeURIComponent(q)}&page=${nextPage}`,{signal:AbortSignal.timeout(9000)});
  if(!res.ok)throw new Error('search_failed');
  const data=await res.json();
  const list=Array.isArray(data?.items)?data.items:[];
  liveBiliPages.set(q.toLowerCase(),nextPage);
  const built=list.map(x=>({
   id:`bilibili-${x.bvid}`,provider:'bilibili',externalId:x.bvid,bilibiliId:x.bvid,bilibiliAid:Number(x.aid)||0,
   url:`https://www.bilibili.com/video/${x.bvid}/`,title:String(x.title||q),
   series:q,character:q,category:'Аниме',channel:String(x.author||'Bilibili UP'),
   channelUrl:x.mid?`https://space.bilibili.com/${x.mid}`:'',poster:x.poster||null,
   durationSeconds:x.durationSeconds||null,tags:[q,'Bilibili','MAD'],keywords:`${q} bilibili`,
   metrics:x.play?{plays:x.play,likes:(x.fav||0)*2,bookmarks:x.fav||0}:undefined,
  }));
  const added=mergeBilibiliRecords(built);
  ensureSearchPrepared();
  if(added){
   catalogPage=1;
   renderCatalog();bindDynamic();
   toast(`Добавлено ${editCount(added)} с Bilibili по запросу «${q}»`);
  }else toast('Новых эдитов на этой странице Bilibili не нашлось');
 }catch{
  toast('Не удалось подключиться к живому поиску Bilibili');
  if(view==='catalog'){renderCatalog();bindDynamic();}
 }
}
function refreshBadgesAfterBiliLoad(){
 const badge=$('.catalog-badge',root);
 if(badge)badge.innerHTML=`${icon('spark')}${editCount(catalog.videos.length)}`;
 const biliCount=allVideos().filter(v=>providerOf(v)==='bilibili').length;
 $$('.provider-chip[data-provider="bilibili"] small').forEach(el=>{el.textContent=number(biliCount);});
 $$('.provider-chip[data-provider="all"] small').forEach(el=>{el.textContent=number(allVideos().length);});
 if(view==='catalog'||view==='world'||view==='worlds'||view==='character'){
  renderView();
 }
}
async function boot(){
  try{
    const metricsRequest=fetch('/recommendation-metrics.json',{signal:AbortSignal.timeout(4000)})
      .then(r=>r.ok?r.json():null).catch(()=>null);
    const uploadsRequest=dbAction('getAll').catch(()=>[]);
    const response=await fetch('/catalog.json');
    if(!response.ok)throw new Error('catalog');
    catalog=await response.json();
    let metricsApplied=false;
    const earlyMetrics=await Promise.race([metricsRequest,new Promise(r=>setTimeout(()=>r(null),60))]);
    if(earlyMetrics)metricsApplied=attachMetrics(earlyMetrics);
    else metricsRequest.then(m=>{if(!metricsApplied&&attachMetrics(m)){homePicks=null;if(['catalog','world','character'].includes(view))renderView();}});
    indexCatalog();
    const mods=initMods(applyMods);applyMods(mods);applyBackground();renderSidebar();
    const earlyUploads=await Promise.race([uploadsRequest,new Promise(r=>setTimeout(()=>r(null),30))]);
    const applyUploads=records=>{
      if(!Array.isArray(records)||!records.length)return false;
      uploads=records.sort((a,b)=>(b.created||0)-(a.created||0)).map(v=>({...v,title:v.title||v.caption||'Мой эдит',series:v.series||'Моя история',character:v.character||'Мой эдит',category:v.category||'Мои эдиты',tags:v.tags||[],src:URL.createObjectURL(v.blob)}));
      videoLibraryCache=null;mediaLibrary();
      return true;
    };
    if(earlyUploads)applyUploads(earlyUploads);
    else uploadsRequest.then(records=>{if(applyUploads(records)&&view!=='feed')renderView();});
    const initStr=!location.hash&&window.__INITIAL_ROUTE__?window.__INITIAL_ROUTE__:location.hash.slice(1);
    const needsBiliNow=/(?:^|&)(?:v=bilibili-|source=bilibili|q=)/.test(initStr);
    if(needsBiliNow)await loadBilibiliCatalog();
    routeFromHash();
    scheduleSearchPrep();
    if(!needsBiliNow)loadBilibiliCatalog().then(n=>{if(n)refreshBadgesAfterBiliLoad();});
  }catch(error){
    root.innerHTML=`<div class="load-error"><div class="empty-state">${icon('compass')}<h3>Не удалось загрузить медиаток</h3><p>Проверь подключение и обнови страницу.</p><button class="primary-button" data-action="reload">Попробовать снова</button></div></div>`;
    console.error('Mediatok catalog initialization failed',error);
  }
}
boot();
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
