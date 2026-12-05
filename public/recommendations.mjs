/** Mediatok recommendations, dependency-free ES module. Input catalog is read-only. */
const DAY = 86_400_000;
const CACHE_KEY = 'mediatok.recommendations.v1';
const SOURCES = {tt:'tiktok',tiktok:'tiktok',ig:'instagram',instagram:'instagram',reels:'instagram',reel:'instagram',yt:'youtube',youtube:'youtube',shorts:'youtube',bili:'bilibili',bilibili:'bilibili'};
const text = v => typeof v === 'string' ? v.trim() : '';
function num(...values) {
  for (const v of values) {
    if ((typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v)) && Number(v) >= 0) return Number(v);
  }
  return null;
}
function timestamp(...values) {
  for (const v of values) {
    if (v == null || v === '') continue;
    const numeric = typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v));
    const n = numeric ? Number(v) * (Number(v) < 1e11 ? 1000 : 1) : Date.parse(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}
function normalize(v) {
  const url = text(v.url || v.originalUrl || v.sourceUrl || v.permalink);
  const platform=text(v.provider || v.platform || v.source).toLowerCase();
  let source = v.local ? 'local' : (SOURCES[platform] || platform);
  let canonical = '';
  if (source === 'tiktok' && v.tiktokId) canonical = String(v.tiktokId);
  else if (source === 'youtube' && v.youtubeId) canonical = String(v.youtubeId);
  else if (source === 'instagram' && v.instagramId) canonical = String(v.instagramId);
  else if (source === 'bilibili' && v.bilibiliId) canonical = String(v.bilibiliId);
  else if (url) try {
    const u = new URL(url), host = u.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtube.com') || host === 'youtube.com') {
      source = 'youtube'; canonical = host === 'youtu.be' ? u.pathname.split('/')[1] : u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1];
    } else if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
      source = 'tiktok'; canonical = u.pathname.match(/\/(?:video|player\/v1|embed\/v2)\/(\d+)/)?.[1];
    } else if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
      source = 'instagram'; canonical = u.pathname.match(/\/(?:reel|reels|p)\/([^/]+)/)?.[1];
    } else if (host === 'bilibili.com' || host.endsWith('.bilibili.com')) {
      source = 'bilibili'; canonical = u.pathname.match(/\/video\/(BV[0-9A-Za-z]{10})/)?.[1];
    }
  } catch {}
  const native = canonical || v.externalId || v.tiktokId || v.instagramId || v.youtubeId || v.bilibiliId || v.videoId || v.nativeId || v.postId || v.shortcode || v.id;
  if (native == null || native === '') return null;
  const nativeKey = String(native).replace(/^(tiktok|instagram|youtube|ig|yt)[-:]/i, '');
  const metrics = v.metrics || v.stats || v.statistics || {};
  const views = num(v.views,v.viewCount,v.view_count,v.playCount,v.play_count,metrics.views,metrics.viewCount,metrics.view_count,metrics.playCount,metrics.play_count);
  const likes = num(v.likeCount,v.like_count,v.diggCount,v.digg_count,v.likes,metrics.likeCount,metrics.like_count,metrics.diggCount,metrics.digg_count,metrics.likes);
  const shares = num(v.shareCount,v.share_count,metrics.shareCount,metrics.share_count,metrics.shares);
  const comments = num(v.commentCount,v.comment_count,metrics.commentCount,metrics.comment_count,metrics.comments);
  const publishedAt = timestamp(v.publishedAt,v.published_at,v.createdAt,v.createTime,v.create_time,v.postedAt);
  const fandom = text(v.fandom?.name || v.fandom || v.fandomId || v.series || v.titleId) || 'unknown';
  const author = text(v.author?.name || v.author?.username || v.author || v.username || v.creator || v.channel) || '';
  return {original:v, key:`${source || 'unknown'}:${nativeKey}`, id:String(v.id ?? native), source:source || 'unknown', fandom, author, views, likes, shares, comments, publishedAt,
    popularity:null, weight:1};
}
function percentile(sorted, value) {
  let lo=0, hi=sorted.length;
  while (lo<hi) { const m=(lo+hi)>>>1; if(sorted[m]<=value)lo=m+1;else hi=m; }
  return sorted.length ? lo/sorted.length : 0;
}
function prepare(catalog, filter) {
  const seen = new Set(), candidates=[];
  for (const v of catalog || []) {
    if (!v || v.hidden || v.deleted || v.unavailable || v.available === false || (filter && !filter(v))) continue;
    const c=normalize(v); if (!c || seen.has(c.key)) continue;
    seen.add(c.key); candidates.push(c);
  }
  const groups=new Map();
  for(const c of candidates) {
    if(!groups.has(c.source)) groups.set(c.source,[]);
    groups.get(c.source).push(c);
  }
  const fields=[['views',.55],['likes',.30],['shares',.10],['comments',.05]];
  for(const group of groups.values()) {
    const distributions=fields.map(([f,w])=>[f,w,group.map(c=>c[f]).filter(n=>n!==null).sort((a,b)=>a-b)]);
    for(const c of group) {
      let score=0, total=0;
      for(const [f,w,dist] of distributions) if(c[f]!==null) {
        score+=w*(c[f]===0?0:percentile(dist,c[f]));total+=w;
      }
      if(total) c.popularity=score/total;
    }
  }
  return candidates;
}
const toSet = v => new Set((Array.isArray(v) || v instanceof Set ? [...v] : []).map(String));
function known(set,c){return set.has(c.key)||set.has(c.id);}
function cleanRecent(recent, now) {
  return (Array.isArray(recent)?recent:[]).filter(r=>r && typeof r.key==='string' && Number.isFinite(r.at) && r.at<=now && r.at>=now-7*DAY).slice(-720);
}
function makeSlots(n,rng){
  const p=Math.round(n*.7), f=Math.min(n-p,Math.round(n*.2));
  const slots=[...Array(p).fill('popular'),...Array(f).fill('fresh'),...Array(n-p-f).fill('discovery')];
  // Popular leads, with other categories interleaved rather than grouped.
  for(let i=slots.length-1;i>1;i--){const j=1+Math.floor(rng()*i);[slots[i],slots[j]]=[slots[j],slots[i]];}
  return slots;
}
/** Options: limit (<=120), recent [{key,at}], watched/hidden IDs or keys,
 * favorites (fandoms), source, filter (existing UI predicates), now, rng (test only).
 * Returns original video objects, truthful selection categories, and next recent state.
 * 'popular' requires actual metric data; 'fresh' requires a known publication date.
 */
export function buildRecommendations(catalog, options={}) {
  const now=options.now ?? Date.now(), rng=options.rng || Math.random;
  const limit=Math.max(0,Math.min(120,Math.floor(Number(options.limit ?? 24)||0)));
  const watched=toSet(options.watched), hidden=toSet(options.hidden), favorites=toSet(options.favorites);
  const recent=cleanRecent(options.recent,now), recentSet=new Set(recent.map(r=>r.key));
  const source=SOURCES[text(options.source).toLowerCase()] || text(options.source).toLowerCase();
  const candidates=prepare(catalog, options.filter).filter(c=>!known(hidden,c) && (!source || source==='all' || source===c.source));
  const n=Math.min(limit,candidates.length), used=new Set(), chosen=[], reasons=[];
  const fandoms=new Map(), authors=new Map(), platforms=new Map();
  const totals={popular:0,fresh:0,discovery:0};
  for(const c of candidates) {
    const isWatched=known(watched,c), isRecent=recentSet.has(c.key);
    c.tier=(isWatched?2:0)+(isRecent?1:0);
    c.popular=c.popularity!==null && c.popularity>=.70;
    c.fresh=c.publishedAt!==null && c.publishedAt<=now && now-c.publishedAt<=30*DAY;
    c.weight=(.55+(c.popularity??.15)*2.4)*(favorites.has(c.fandom)?1.65:1);
  }
  const tiers=Array.from({length:4},()=>[]);
  for(const c of candidates)tiers[c.tier].push(c);
  let tierIndex=0;
  for(const slot of makeSlots(n,rng)) {
    while(tierIndex<4 && !tiers[tierIndex].some(c=>!used.has(c.key)))tierIndex++;
    if(tierIndex>=4)break;
    const available=tiers[tierIndex].filter(c=>!used.has(c.key));
    let pool=slot==='popular'?available.filter(c=>c.popular):slot==='fresh'?available.filter(c=>c.fresh):available;
    let actual=slot;
    if(!pool.length){pool=available;actual='discovery';}
    if(actual==='discovery' && platforms.size){
      const floor=Math.min(...new Set(available.map(c=>platforms.get(c.source)||0)));
      const underrepresented=pool.filter(c=>(platforms.get(c.source)||0)===floor);
      if(underrepresented.length) pool=underrepresented;
    }
    let winner=null, best=Infinity;
    // Exponential race samples according to positive weight, without replacement.
    for(const c of pool) {
      const age=c.fresh?1+(1-(now-c.publishedAt)/(30*DAY)):.0;
      const consecutive=chosen.length && chosen.at(-1).fandom===c.fandom ? .3 : 1;
      const diversity=consecutive/(1+.8*(fandoms.get(c.fandom)||0))/(1+.65*(c.author?authors.get(c.author)||0:0))/(1+.22*(platforms.get(c.source)||0));
      const base=actual==='discovery'?(.85+(c.popularity??.1)*.6)*(favorites.has(c.fandom)?1.3:1):c.weight;
      const w=base*diversity*(actual==='fresh'?age:1);
      const draw=-Math.log(Math.max(Number.MIN_VALUE,Math.min(.9999999999999999,rng())))/w;
      if(draw<best){best=draw;winner=c;}
    }
    if(!winner)break;
    used.add(winner.key);chosen.push(winner);reasons.push(actual);totals[actual]++;
    fandoms.set(winner.fandom,(fandoms.get(winner.fandom)||0)+1);
    if(winner.author)authors.set(winner.author,(authors.get(winner.author)||0)+1);
    platforms.set(winner.source,(platforms.get(winner.source)||0)+1);
  }
  const nextRecent=[...recent.filter(r=>!used.has(r.key)),...chosen.map(c=>({key:c.key,at:now}))].slice(-720);
  return {videos:chosen.map(c=>c.original), reasons, counts:totals, recent:nextRecent,
    available:candidates.length, metricsAvailable:candidates.filter(c=>c.popularity!==null).length,
    recentDateAvailable:candidates.filter(c=>c.fresh).length};
}
/** Call .refresh only on entering/reloading Home/For You or an explicit refresh.
 * Keep result stable during playback, pagination and ordinary UI re-renders. */
export function createRecommendationEngine({storage,storageKey=CACHE_KEY}={}) {
  if(storage===undefined) {try{storage=globalThis.localStorage;}catch{storage=null;}}
  let memory=[];
  try{const saved=JSON.parse(storage?.getItem(storageKey) || '[]');if(Array.isArray(saved))memory=saved;}catch{}
  return {refresh(catalog,options={}) {
    const result=buildRecommendations(catalog,{...options,recent:memory});
    memory=result.recent;
    try{storage?.setItem(storageKey,JSON.stringify(memory));}catch{}
    return result;
  },reset(){memory=[];try{storage?.removeItem(storageKey);}catch{}}};
}
