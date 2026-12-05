const BILI_HDRS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Referer: "https://www.bilibili.com/",
};

const HDSLB_BFS = /^(?:https?:)?\/\/(i[0-2]\.hdslb\.com\/bfs\/[A-Za-z0-9._/-]+)$/;

export type BiliSubReply = {
  id: string;
  author: string;
  text: string;
  likes?: number;
  emotes?: Record<string, string>;
};

export type BiliLiveComment = {
  id: string;
  author: string;
  text: string;
  likes?: number;
  emotes?: Record<string, string>;
  pictures?: string[];
  replies?: BiliSubReply[];
  rcount?: number;
};

export type BiliCommentsResult = {
  comments: BiliLiveComment[];
  total: number;
};

export type BiliSearchItem = {
  bvid: string;
  aid: number;
  title: string;
  author: string;
  mid: number;
  durationSeconds: number | null;
  poster: string;
  play: number;
  fav: number;
};

type CacheEntry<T> = { value: T; expires: number };
const commentCache = new Map<string, CacheEntry<BiliCommentsResult>>();
const searchCache = new Map<string, CacheEntry<BiliSearchItem[]>>();
const MAX_CACHE = 256;

function cacheGet<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    map.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number) {
  if (map.size >= MAX_CACHE) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, { value, expires: Date.now() + ttlMs });
}

function safeHdslbUrl(raw: unknown, suffix = ""): string {
  const m = HDSLB_BFS.exec(String(raw || "").trim());
  return m ? `https://${m[1]}${suffix}` : "";
}

function decodeJsString(raw: string): string {
  try {
    return JSON.parse(raw);
  } catch {
    return raw.slice(1, -1);
  }
}

function decodeHtml(s: unknown): string {
  return String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parseDuration(str: unknown): number {
  if (typeof str === "number" && Number.isFinite(str)) return Math.round(str);
  const parts = String(str || "")
    .split(":")
    .map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export async function fetchBilibiliComments(aid: string): Promise<BiliCommentsResult> {
  if (!/^\d{1,18}$/.test(aid)) return { comments: [], total: 0 };
  const cached = cacheGet(commentCache, aid);
  if (cached) return cached;

  const url = `https://api.bilibili.com/x/v2/reply/main?type=1&oid=${encodeURIComponent(aid)}&mode=3&ps=20&next=0`;
  const res = await fetch(url, { headers: BILI_HDRS, signal: AbortSignal.timeout(5500) });
  if (!res.ok) throw new Error(`bili_reply_${res.status}`);
  const payload = (await res.json()) as {
    code?: number;
    data?: { cursor?: { all_count?: number }; top_replies?: unknown[]; replies?: unknown[] };
  };
  if (payload?.code !== 0) throw new Error(`bili_reply_code_${payload?.code}`);

  const rawList = [
    ...(Array.isArray(payload.data?.top_replies) ? payload.data.top_replies : []),
    ...(Array.isArray(payload.data?.replies) ? payload.data.replies : []),
  ];
  const seen = new Set<string>();
  const comments: BiliLiveComment[] = [];

  type RawRec = {
    rpid?: number | string;
    rpid_str?: string;
    like?: number;
    rcount?: number;
    member?: { uname?: string };
    content?: {
      message?: string;
      emote?: Record<string, { url?: string }>;
      pictures?: Array<{ img_src?: string }>;
    };
    replies?: RawRec[];
  };

  const mapEmotes = (em?: Record<string, { url?: string }>) => {
    const out: Record<string, string> = {};
    if (em && typeof em === "object") {
      for (const [k, v] of Object.entries(em)) {
        if (!/^\[[^\]\s]{1,24}\]$/.test(k)) continue;
        const emUrl = safeHdslbUrl(v?.url);
        if (emUrl) out[k] = emUrl;
      }
    }
    return Object.keys(out).length ? out : undefined;
  };

  for (const r of rawList) {
    if (!r || typeof r !== "object") continue;
    const rec = r as RawRec;
    const id = String(rec.rpid_str || rec.rpid || "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const author = String(rec.member?.uname || "Bilibili").trim().slice(0, 60);
    const text = String(rec.content?.message || "").trim().slice(0, 500);
    const emotes = mapEmotes(rec.content?.emote);

    const pictures: string[] = [];
    if (Array.isArray(rec.content?.pictures)) {
      for (const p of rec.content.pictures.slice(0, 3)) {
        const picUrl = safeHdslbUrl(p?.img_src, "@480w.webp");
        if (picUrl) pictures.push(picUrl);
      }
    }

    if (!text && !pictures.length) continue;
    const item: BiliLiveComment = { id, author, text };
    const likes = Number(rec.like) || 0;
    if (likes > 0) item.likes = likes;
    if (emotes) item.emotes = emotes;
    if (pictures.length) item.pictures = pictures;
    if (Array.isArray(rec.replies) && rec.replies.length) {
      const subs: BiliSubReply[] = [];
      for (const sr of rec.replies.slice(0, 2)) {
        const sid = String(sr?.rpid_str || sr?.rpid || "");
        const stext = String(sr?.content?.message || "").trim().slice(0, 420);
        if (!sid || !stext) continue;
        const sub: BiliSubReply = {
          id: sid,
          author: String(sr?.member?.uname || "Bilibili").trim().slice(0, 50),
          text: stext,
        };
        const slikes = Number(sr?.like) || 0;
        if (slikes > 0) sub.likes = slikes;
        const sem = mapEmotes(sr?.content?.emote);
        if (sem) sub.emotes = sem;
        subs.push(sub);
      }
      if (subs.length) item.replies = subs;
      const rcount = Number(rec.rcount) || subs.length;
      if (rcount > subs.length) item.rcount = rcount;
    }
    comments.push(item);
    if (comments.length >= 20) break;
  }

  const total = Number(payload.data?.cursor?.all_count) || comments.length;
  const result = { comments, total };
  cacheSet(commentCache, aid, result, 180_000);
  return result;
}

export function extractPiniaSearchItems(html: string): BiliSearchItem[] {
  const marker = "window.__pinia=(function(";
  const s0 = html.indexOf(marker);
  if (s0 < 0) return [];
  const endScript = html.indexOf("</script>", s0);
  if (endScript < 0) return [];
  const chunk = html.slice(s0 + marker.length, endScript).replace(/;\s*$/, "");
  const paramEnd = chunk.indexOf("){");
  if (paramEnd < 0) return [];
  const params = chunk
    .slice(0, paramEnd)
    .split(",")
    .map((x) => x.trim());

  const callSplit = chunk.lastIndexOf("}(");
  if (callSplit < 0) return [];
  const body = chunk.slice(paramEnd + 2, callSplit);
  let rawArgs = chunk.slice(callSplit + 2);
  if (rawArgs.endsWith("))")) rawArgs = rawArgs.slice(0, -2);
  else if (rawArgs.endsWith(")")) rawArgs = rawArgs.slice(0, -1);

  let jsonArgs = "[";
  for (let i = 0; i < rawArgs.length; i++) {
    const ch = rawArgs[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < rawArgs.length) {
        if (rawArgs[j] === "\\") j += 2;
        else if (rawArgs[j] === '"') {
          j++;
          break;
        } else j++;
      }
      jsonArgs += rawArgs.slice(i, j);
      i = j - 1;
      continue;
    }
    if (rawArgs.startsWith("void 0", i)) {
      jsonArgs += "null";
      i += 5;
      continue;
    }
    if (rawArgs.startsWith("undefined", i)) {
      jsonArgs += "null";
      i += 8;
      continue;
    }
    if (rawArgs.startsWith("NaN", i)) {
      jsonArgs += "null";
      i += 2;
      continue;
    }
    if (rawArgs.startsWith("-Infinity", i)) {
      jsonArgs += "null";
      i += 8;
      continue;
    }
    if (rawArgs.startsWith("Infinity", i)) {
      jsonArgs += "null";
      i += 7;
      continue;
    }
    jsonArgs += ch;
  }
  jsonArgs += "]";

  let args: unknown[];
  try {
    args = JSON.parse(jsonArgs) as unknown[];
  } catch {
    return [];
  }
  const env = new Map<string, unknown>();
  for (let i = 0; i < params.length; i++) env.set(params[i], args[i]);

  const stIdx = body.indexOf("searchTypeResponse:{");
  if (stIdx < 0) return [];
  const resIdx = body.indexOf("result:[", stIdx);
  if (resIdx < 0) return [];

  let depth = 0;
  const arrStart = resIdx + 7;
  let arrEnd = arrStart;
  for (let i = arrStart; i < body.length; i++) {
    const c = body[i];
    if (c === '"') {
      i++;
      while (i < body.length) {
        if (body[i] === "\\") i += 2;
        else if (body[i] === '"') break;
        else i++;
      }
      continue;
    }
    if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) {
        arrEnd = i + 1;
        break;
      }
    }
  }
  const arrSrc = body.slice(arrStart, arrEnd);

  const objs: string[] = [];
  let od = 0;
  let oStart = -1;
  for (let i = 0; i < arrSrc.length; i++) {
    const c = arrSrc[i];
    if (c === '"') {
      i++;
      while (i < arrSrc.length) {
        if (arrSrc[i] === "\\") i += 2;
        else if (arrSrc[i] === '"') break;
        else i++;
      }
      continue;
    }
    if (c === "{") {
      if (od === 0) oStart = i;
      od++;
    } else if (c === "}") {
      od--;
      if (od === 0 && oStart >= 0) {
        objs.push(arrSrc.slice(oStart, i + 1));
        oStart = -1;
      }
    }
  }

  const readField = (src: string, key: string): unknown => {
    const re = new RegExp(`(?:^|[{,])${key}:("(?:\\\\.|[^"\\\\])*"|-?\\d+(?:\\.\\d+)?|[A-Za-z_$][A-Za-z0-9_$]*)`);
    const m = re.exec(src);
    if (!m) return undefined;
    const tok = m[1];
    if (tok.startsWith('"')) return decodeJsString(tok);
    if (/^-?\d/.test(tok)) return Number(tok);
    if (tok === "true") return true;
    if (tok === "false") return false;
    if (tok === "null") return null;
    return env.get(tok);
  };

  const out: BiliSearchItem[] = [];
  const seen = new Set<string>();
  for (const obj of objs) {
    const bvid = String(readField(obj, "bvid") || "");
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid) || seen.has(bvid)) continue;
    seen.add(bvid);
    const aid = Number(readField(obj, "aid")) || 0;
    const title = decodeHtml(readField(obj, "title")).slice(0, 140);
    const author = String(readField(obj, "author") || "Bilibili UP").slice(0, 50);
    const mid = Number(readField(obj, "mid")) || 0;
    const dur = parseDuration(readField(obj, "duration"));
    const poster = safeHdslbUrl(readField(obj, "pic"), "@480w_300h_1c.webp");
    const play = Number(readField(obj, "play")) || 0;
    const fav = Number(readField(obj, "favorites")) || 0;
    if (!title || !poster) continue;
    out.push({ bvid, aid, title, author, mid, durationSeconds: dur || null, poster, play, fav });
  }
  return out;
}

export async function searchBilibiliVideos(query: string, page = 1): Promise<BiliSearchItem[]> {
  const clean = query.trim().slice(0, 80);
  const pg = Math.max(1, Math.min(5, Math.floor(Number(page) || 1)));
  if (!clean) return [];
  const cacheKey = `${clean.toLowerCase()}#${pg}`;
  const cached = cacheGet(searchCache, cacheKey);
  if (cached) return cached;

  const url = `https://search.bilibili.com/video?keyword=${encodeURIComponent(clean)}&order=click&duration=1&page=${pg}`;
  const res = await fetch(url, {
    headers: { ...BILI_HDRS, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error(`bili_search_${res.status}`);
  const html = await res.text();
  const items = extractPiniaSearchItems(html);
  cacheSet(searchCache, cacheKey, items, 180_000);
  return items;
}
