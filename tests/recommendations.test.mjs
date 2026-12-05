import { readFileSync } from "node:fs";
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {buildRecommendations,createRecommendationEngine} from '../public/recommendations.mjs';
const now=Date.UTC(2026,11,5), day=86400000;
let seed=12345678;
const rng=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
const catalog=Array.from({length:18413},(_,i)=>({id:`${i<16991?'tiktok':i<17256?'instagram':'youtube'}-${i}`,source:i<16991?'tiktok':i<17256?'instagram':'youtube',fandom:`Fandom ${i%142}`,author:`Author ${i%600}`,views:i*21,likes:i*2,publishedAt:now-(i%120)*day}));
const storage=new Map(), adapter={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const engine=createRecommendationEngine({storage:adapter});
const a=engine.refresh(catalog,{now,rng});
assert.equal(a.videos.length,24);assert.deepEqual(a.counts,{popular:17,fresh:5,discovery:2});
assert.equal(new Set(a.videos.map(v=>v.id)).size,24);
assert.equal(a.available,18413);
const b=createRecommendationEngine({storage:adapter}).refresh(catalog,{now:now+100,rng});
assert.equal(b.videos.filter(v=>a.videos.some(x=>x.id===v.id)).length,0);
const c=buildRecommendations(catalog,{now,rng,source:'instagram',watched:a.videos.map(v=>v.id),hidden:['instagram-17000']});
assert(c.videos.every(v=>v.source==='instagram'&&v.id!=='instagram-17000'&&!a.videos.some(x=>x.id===v.id)));
const d=buildRecommendations([{id:'a',source:'tiktok'},{id:'b',source:'tiktok'}],{now,rng});
assert.deepEqual(d.counts,{popular:0,fresh:0,discovery:2});
const e=buildRecommendations([{id:'a',url:'https://www.tiktok.com/@x/video/123456'},{id:'b',url:'https://www.tiktok.com/@x/video/123456?x=1'},{id:'c',source:'instagram',unavailable:true}],{now,rng});
assert.equal(e.videos.length,1);assert.equal(e.available,1);
const f=buildRecommendations(catalog.slice(0,500),{now,rng,watched:catalog.slice(0,300).map(x=>x.id),filter:v=>v.fandom!=='Fandom 0'});
assert(f.videos.every(v=>Number(v.id.split('-')[1])>=300&&v.fandom!=='Fandom 0'));
assert.equal(buildRecommendations([],{}).videos.length,0);
assert.equal(buildRecommendations(catalog,{limit:0}).videos.length,0);
const start=performance.now();
for(let i=0;i<5;i++)buildRecommendations(catalog,{now,rng,limit:24});
console.log('PASS: 8 scenarios, 18,413 synthetic records; mean ms per refresh:',Math.round((performance.now()-start)/5));

{
const catalog = JSON.parse(readFileSync(new URL('../public/catalog.json', import.meta.url), 'utf8')).videos;
const archiveMetrics = JSON.parse(readFileSync(new URL('../public/recommendation-metrics.json', import.meta.url), 'utf8'));
const originalKeys = new Set(catalog.map(v => v.tiktokId).filter(Boolean));
assert.equal(Object.keys(archiveMetrics).length, 4732);
assert(Object.keys(archiveMetrics).every(k=> originalKeys.has(k)));
for (const v of catalog) if (v.tiktokId && archiveMetrics[v.tiktokId]) v.metrics=archiveMetrics[v.tiktokId];
const archiveNow=Date.parse('2026-12-05T02:33:00Z');
const a=buildRecommendations(catalog,{limit:12,now:archiveNow});
const b=buildRecommendations(catalog,{limit:12,now:archiveNow,recent:a.recent});
assert.equal(a.counts.popular,8);
assert.equal(a.counts.fresh,0);
assert.equal(a.metricsAvailable,4732);
assert(b.videos.every(v=>!a.videos.some(w=>v.id===w.id)));
assert(a.videos.some(v=>v.provider!=='tiktok'));
for (const source of ['tiktok','instagram','youtube']) {
 const batch=buildRecommendations(catalog,{source,limit:12,now:archiveNow});
 assert.equal(batch.videos.length,12);
 assert(batch.videos.every(v=>v.provider===source));
 if(source!=='tiktok')assert.equal(batch.counts.popular,0);
}
}
