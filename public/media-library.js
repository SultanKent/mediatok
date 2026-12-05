// Canonical provider IDs keep personal references and public catalog entries together.
const ID_FIELDS=['liked','saved','seen','recent','hidden'];
const sameList=(a,b)=>a.length===b.length&&a.every((value,index)=>value===b[index]);
const cleanAliases=value=>new Map(Object.entries(value&&typeof value==='object'&&!Array.isArray(value)?value:{}).filter(([from,to])=>typeof to==='string'&&from!==to));
function follow(id,aliases){const visited=new Set();let target=id;while(aliases.has(target)&&!visited.has(target)){visited.add(target);target=aliases.get(target);}return visited.has(target)?id:target;}

export function createMediaLibrary({uploads=[],links=[],publicVideos=[],aliases={}},keyOf){
 const keys=new Map(),key=item=>{if(!keys.has(item))keys.set(item,keyOf(item));return keys.get(item);};
 const canonicalByKey=new Map();
 // Public metadata wins, while uploaded files keep their separate local namespace.
 for(const item of [...publicVideos,...uploads,...links])if(!canonicalByKey.has(key(item)))canonicalByKey.set(key(item),item);
 const items=[],seen=new Set();
 for(const original of [...uploads,...links,...publicVideos]){const item=canonicalByKey.get(key(original)),identity=key(item);if(!seen.has(identity)){seen.add(identity);items.push(item);}}
 const byId=new Map(items.map(item=>[item.id,item]));
 const previous=cleanAliases(aliases),next=new Map(previous);
 for(const link of links){
  const target=canonicalByKey.get(key(link)).id,oldTarget=follow(link.id,previous);
  // A surviving personal reference also restores an older canonical ID if a
  // catalog entry later disappears, without throwing away saved IDs.
  if(oldTarget!==target&&!byId.has(oldTarget))next.set(oldTarget,target);
  if(link.id===target)next.delete(link.id);else next.set(link.id,target);
 }
 for(const item of uploads)next.delete(item.id);
 const resolve=id=>{if(typeof id!=='string'||byId.has(id))return id;const target=follow(id,next);return byId.has(target)?target:id;};
 return {items,aliases:Object.fromEntries(next),resolve,get:id=>byId.get(resolve(id)),hasKey:key=>canonicalByKey.has(key)};
}

export function migrateMediaState(state,library){
 let changed=false;
 for(const field of ID_FIELDS){const previous=Array.isArray(state[field])?state[field]:[],next=[...new Set(previous.map(library.resolve))];if(!sameList(previous,next)){state[field]=next;changed=true;}}
 const last=library.resolve(state.lastVideo);if(last!==state.lastVideo){state.lastVideo=last;changed=true;}
 const before=state.videoAliases||{},after=library.aliases;
 if(Object.keys(before).length!==Object.keys(after).length||Object.entries(after).some(([id,target])=>before[id]!==target)){state.videoAliases=after;changed=true;}
 const original=state.comments&&typeof state.comments==='object'?state.comments:{},comments=Object.create(null);let moved=false;
 for(const [id,values] of Object.entries(original)){
  let target=Array.isArray(values)?library.resolve(id):id;
  // Malformed legacy values are preserved rather than overwritten during migration.
  if(target!==id&&Object.hasOwn(original,target)&&!Array.isArray(original[target]))target=id;
  if(Array.isArray(values))comments[target]=[...(Array.isArray(comments[target])?comments[target]:[]),...values];else comments[target]=values;
  if(target!==id)moved=true;
 }
 if(moved){for(const values of Object.values(comments))if(Array.isArray(values))values.sort((a,b)=>(Number(a?.at)||0)-(Number(b?.at)||0));state.comments=comments;changed=true;}
 return changed;
}
