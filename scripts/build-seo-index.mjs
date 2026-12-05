import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const catalogPath = path.join(root, "public/catalog.json");
const metricsPath = path.join(root, "public/recommendation-metrics.json");
const worldsMetaPath = path.join(root, "scripts/ingestion/worlds.json");

const rawCatalogSize = readFileSync(catalogPath).length;
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const normText = (s) => String(s || "").toLocaleLowerCase("ru").replaceAll("ё", "е");

catalog.videos = catalog.videos.map((v) => {
  const out = { id: v.id, provider: v.provider };
  if (v.tiktokId) out.tiktokId = v.tiktokId;
  if (v.youtubeId) out.youtubeId = v.youtubeId;
  if (v.instagramId) out.instagramId = v.instagramId;
  if (v.bilibiliId) out.bilibiliId = v.bilibiliId;
  if (v.category) out.category = v.category;
  if (v.series) out.series = v.series;
  if (v.character && v.character !== v.series) out.character = v.character;
  if (v.title) out.title = v.title;
  if (v.channel) out.channel = v.channel;
  if (v.channelUrl) out.channelUrl = v.channelUrl;
  if (v.url) out.url = v.url;
  if (v.poster) out.poster = v.poster;
  if (v.thumbnail && v.thumbnail !== v.poster) out.thumbnail = v.thumbnail;
  if (typeof v.durationSeconds === "number" && v.durationSeconds > 0) {
    out.durationSeconds = Math.round(v.durationSeconds * 10) / 10;
  }
  if (v.creatorKnown === false) out.creatorKnown = false;
  if (v.postedAt) out.postedAt = v.postedAt.replace(/\+00:00$/, "Z");
  if (v.coverArt) out.coverArt = v.coverArt;
  if (v.coverLabel && v.coverLabel !== "Обложка фандома") out.coverLabel = v.coverLabel;
  if (Array.isArray(v.tags) && v.tags.length) {
    const base = normText(`${v.title || ""} ${v.series || ""} ${v.character || ""} ${v.category || ""}`);
    const extra = v.tags.filter((t) => t && t !== "медиаток" && !base.includes(normText(t)));
    if (extra.length) out.tags = extra;
  }
  if (v.keywords) out.keywords = v.keywords;
  return out;
});

writeFileSync(catalogPath, JSON.stringify(catalog), "utf8");
const minCatalogSize = readFileSync(catalogPath).length;

const rawMetricsSize = readFileSync(metricsPath).length;
const metrics = JSON.parse(readFileSync(metricsPath, "utf8"));
for (const row of Object.values(metrics)) {
  if (row && typeof row === "object") delete row.measuredAt;
}
writeFileSync(metricsPath, JSON.stringify(metrics), "utf8");
const minMetricsSize = readFileSync(metricsPath).length;

console.log(
  `catalog.json: ${(rawCatalogSize / 1048576).toFixed(2)} MB -> ${(minCatalogSize / 1048576).toFixed(2)} MB | metrics: ${(rawMetricsSize / 1024).toFixed(0)} KB -> ${(minMetricsSize / 1024).toFixed(0)} KB`
);

const worldsMeta = JSON.parse(readFileSync(worldsMetaPath, "utf8"));
const worldCharsMap = new Map(worldsMeta.map((w) => [w.series, w.characters || []]));

const RU_ALIASES = {
  "Reverend Insanity": "Преподобный Гу / Мастер Гу",
  "Lord of the Mysteries": "Повелитель Тайн",
  "Subahibi": "Чудесные дни (Subarashiki Hibi)",
  "Umineko": "Когда плачут чайки",
  "Higurashi": "Когда плачут цикады",
  "The House in Fata Morgana": "Фата Моргана",
  "Mushoku Tensei": "Реинкарнация безработного",
  "Re:Zero": "Жизнь с нуля в альтернативном мире",
  "Jujutsu Kaisen": "Магическая битва",
  "Berserk": "Берсерк",
  "Attack on Titan": "Атака титанов",
  "Chainsaw Man": "Человек-бензопила",
  "Death Note": "Тетрадь смерти",
  "Demon Slayer": "Клинок, рассекающий демонов",
  "Blue Lock": "Синяя тюрьма",
  "Tokyo Ghoul": "Токийский гуль",
  "Vagabond": "Бродяга",
  "Monster": "Монстр",
  "Vinland Saga": "Сага о Винланде",
  "Steins;Gate": "Врата Штейна",
  "Omniscient Reader's Viewpoint": "Всеведущий читатель",
  "One Piece": "Ван-Пис",
  "Naruto": "Наруто",
  "Bleach": "Блич",
  "Dragon Ball": "Драгонболл",
  "Hunter x Hunter": "Хантер х Хантер",
  "My Hero Academia": "Моя геройская академия",
  "Code Geass": "Код Гиас",
  "Neon Genesis Evangelion": "Евангелион",
  "Bungo Stray Dogs": "Великий из бродячих псов",
  "Classroom of the Elite": "Класс превосходства",
  "Land of the Lustrous": "Страна самоцветов",
  "Usogui": "Пожиратель лжи",
  "Breaking Bad": "Во все тяжкие",
  "Better Call Saul": "Лучше звоните Солу",
  "Fight Club": "Бойцовский клуб",
  "The Mentalist": "Менталист",
  "Dexter": "Декстер",
  "The Boys": "Пацаны",
  "True Detective": "Настоящий детектив",
  "Mr. Robot": "Мистер Робот",
  "American Psycho": "Американский психопат",
  "Peaky Blinders": "Острые козырьки",
  "Hannibal": "Ганнибал",
  "Dune": "Дюна",
  "Disco Elysium": "Диско Элизиум",
  "Red Dead Redemption 2": "RDR 2",
  "The Last of Us": "Одни из нас",
  "Resident Evil": "Обитель зла",
};

const CYR = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

function slugify(input) {
  const lower = input.toLowerCase().trim();
  let out = "";
  for (const ch of lower) {
    out += CYR[ch] !== undefined ? CYR[ch] : ch;
  }
  return out
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "world";
}

const bySeries = new Map();
for (const v of catalog.videos) {
  const s = v.series || "Разное";
  let rec = bySeries.get(s);
  if (!rec) {
    rec = {
      series: s,
      category: v.category || "Аниме",
      count: 0,
      cover: null,
      latestAt: "",
      samples: [],
      providers: new Set(),
    };
    bySeries.set(s, rec);
  }
  rec.count++;
  rec.providers.add(v.provider);
  if (!rec.cover && v.coverArt) rec.cover = v.coverArt;
  if (v.postedAt && v.postedAt > rec.latestAt) rec.latestAt = v.postedAt;
  if (rec.samples.length < 6 && v.title) {
    const clean = v.title.replace(/\s+/g, " ").replace(/#\S+/g, "").replace(/\|\|/g, "·").trim().slice(0, 90);
    if (clean.length > 4 && !rec.samples.includes(clean)) rec.samples.push(clean);
  }
}

// Prefer high-res art covers where available
for (const a of catalog.art || []) {
  if (a.work && bySeries.has(a.work) && a.file) {
    bySeries.get(a.work).cover = `/assets/art/${a.file}`;
  }
}

const usedSlugs = new Set();
const worlds = [...bySeries.values()]
  .filter((w) => w.count >= 2)
  .sort((a, b) => b.count - a.count)
  .map((w) => {
    let slug = slugify(w.series);
    let n = 2;
    while (usedSlugs.has(slug)) slug = `${slugify(w.series)}-${n++}`;
    usedSlugs.add(slug);
    return {
      slug,
      series: w.series,
      ruTitle: RU_ALIASES[w.series] || null,
      category: w.category,
      count: w.count,
      cover: w.cover || "/assets/mediatok-512.png",
      latestAt: w.latestAt ? w.latestAt.slice(0, 10) : "2026-12-01",
      characters: worldCharsMap.get(w.series) || [],
      samples: w.samples.slice(0, 4),
      providers: [...w.providers],
    };
  });

const characters = (catalog.characters || []).map((c) => {
  const count = catalog.videos.filter((v) => v.character === c.name || v.series === c.series).length;
  const art = (catalog.art || []).find((a) => a.id === c.artId);
  const cover = art?.file ? `/assets/art/${art.file}` : bySeries.get(c.series)?.cover || "/assets/mediatok-512.png";
  const worldSlug = worlds.find((w) => w.series === c.series)?.slug || null;
  return {
    id: c.id,
    name: c.name,
    originalName: c.originalName || null,
    series: c.series,
    worldSlug,
    category: c.category || "Аниме",
    description: c.description || "",
    keywords: c.keywords || [],
    count,
    cover,
  };
});

const seoIndex = {
  totalVideos: catalog.videos.length,
  totalWorlds: worlds.length,
  totalCharacters: characters.length,
  worlds,
  characters,
};

const outPath = path.join(root, "lib/seo-index.json");
writeFileSync(outPath, JSON.stringify(seoIndex), "utf8");
console.log(`seo-index.json: ${(readFileSync(outPath).length / 1024).toFixed(1)} KB (${worlds.length} worlds, ${characters.length} characters)`);
