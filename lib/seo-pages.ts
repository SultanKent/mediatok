import seoData from "./seo-index.json";

export const SITE_URL = "https://mediatok.svyatye.workers.dev";
export const NOVELS_URL = "https://svyatye-raby.svyatye.workers.dev";
export const INDEXNOW_KEY = "68189mediatok9f4c2a1b8e7d3056a12";

type WorldItem = (typeof seoData.worlds)[number];
type CharItem = (typeof seoData.characters)[number];

const worldBySlug = new Map<string, WorldItem>(seoData.worlds.map((w) => [w.slug, w]));
const charById = new Map<string, CharItem>(seoData.characters.map((c) => [c.id, c]));

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function pluralEdits(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} эдит`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} эдита`;
  return `${n} эдитов`;
}

function safeJson(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

function injectIntoTemplate(
  template: string,
  opts: {
    title: string;
    description: string;
    canonicalPath: string;
    ogImage?: string;
    jsonLd: Record<string, unknown>;
    initialRoute?: Record<string, string>;
    bodyHtml: string;
  },
): string {
  const canonical = `${SITE_URL}${opts.canonicalPath}`;
  const image = opts.ogImage?.startsWith("http")
    ? opts.ogImage
    : `${SITE_URL}${opts.ogImage || "/assets/mediatok-512.png"}`;

  const headExtras = [
    `<link rel="canonical" href="${esc(canonical)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="MEDIATOK">`,
    `<meta property="og:locale" content="ru_RU">`,
    `<meta property="og:title" content="${esc(opts.title)}">`,
    `<meta property="og:description" content="${esc(opts.description)}">`,
    `<meta property="og:url" content="${esc(canonical)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(opts.title)}">`,
    `<meta name="twitter:description" content="${esc(opts.description)}">`,
    `<meta name="twitter:image" content="${esc(image)}">`,
    `<script type="application/ld+json">${safeJson(opts.jsonLd)}</script>`,
    opts.initialRoute
      ? `<script>window.__INITIAL_ROUTE__=${safeJson(opts.initialRoute)};</script>`
      : "",
  ].join("");

  return template
    .replace(
      /<meta name="description" content="[^"]*">/,
      `<meta name="description" content="${esc(opts.description)}">`,
    )
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(opts.title)}</title>`)
    .replace("</head>", `${headExtras}</head>`)
    .replace(
      /<main id="app-view" tabindex="-1">[\s\S]*?<\/main>/,
      `<main id="app-view" tabindex="-1">${opts.bodyHtml}</main>`,
    );
}

export function renderRobotsTxt(): Response {
  const body = [
    "User-Agent: *",
    "Allow: /",
    "Disallow: /api/",
    "",
    `Host: ${SITE_URL}`,
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}

export function renderSitemapXml(): Response {
  const urls: { loc: string; lastmod?: string; priority: string; freq: string }[] = [
    { loc: `${SITE_URL}/`, lastmod: "2026-12-05", priority: "1.0", freq: "daily" },
    { loc: `${SITE_URL}/feed`, lastmod: "2026-12-05", priority: "0.9", freq: "daily" },
    { loc: `${SITE_URL}/worlds`, lastmod: "2026-12-05", priority: "0.9", freq: "weekly" },
    { loc: `${SITE_URL}/characters`, lastmod: "2026-12-05", priority: "0.85", freq: "weekly" },
    { loc: `${SITE_URL}/wallpapers`, lastmod: "2026-12-05", priority: "0.8", freq: "monthly" },
  ];
  for (const w of seoData.worlds) {
    urls.push({
      loc: `${SITE_URL}/world/${w.slug}`,
      lastmod: w.latestAt || "2026-12-01",
      priority: w.count >= 40 ? "0.85" : "0.75",
      freq: "weekly",
    });
  }
  for (const c of seoData.characters) {
    urls.push({
      loc: `${SITE_URL}/character/${encodeURIComponent(c.id)}`,
      lastmod: "2026-12-01",
      priority: "0.75",
      freq: "monthly",
    });
  }
  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...urls.map(
      (u) =>
        `<url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}<changefreq>${u.freq}</changefreq><priority>${u.priority}</priority></url>`,
    ),
    `</urlset>`,
  ].join("\n");
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}

export function renderSeoPage(pathname: string, template: string): string | null {
  if (pathname === "/" || pathname === "/index.html") {
    const topWorlds = seoData.worlds.slice(0, 24);
    const topChars = seoData.characters.slice(0, 12);
    const title = "MEDIATOK — эдиты по аниме, манге, новеллам, кино и играм";
    const description = `Смотри ${seoData.totalVideos.toLocaleString("ru-RU")} лучших эдитов из TikTok, Reels и YouTube в одной ленте без лишнего шума: ${seoData.totalWorlds} фандомов — Берсерк, Преподобный Гу, Повелитель Тайн, Магическая битва, Re:Zero, Монстр и другие.`;
    const bodyHtml = `<section class="seo-ssr" style="padding:24px;max-width:1080px">
      <h1>MEDIATOK — эдиты по аниме, манге, визуальным новеллам, кино и играм</h1>
      <p>${esc(description)}</p>
      <p><a href="/feed">Открыть вертикальную ленту эдитов</a> · <a href="/worlds">Все фандомы (${seoData.totalWorlds})</a> · <a href="/characters">Персонажи (${seoData.totalCharacters})</a> · <a href="/wallpapers">Обои и арты</a> · <a href="${NOVELS_URL}/" target="_blank" rel="noopener">Читать новеллы · Святые Рабы</a></p>
      <h2>Популярные фандомы</h2>
      <ul>${topWorlds.map((w) => `<li><a href="/world/${esc(w.slug)}">${esc(w.series)}${w.ruTitle ? ` (${esc(w.ruTitle)})` : ""} — ${pluralEdits(w.count)}</a></li>`).join("")}</ul>
      <h2>Персонажи</h2>
      <ul>${topChars.map((c) => `<li><a href="/character/${encodeURIComponent(c.id)}">${esc(c.name)} (${esc(c.series)})</a></li>`).join("")}</ul>
    </section>`;
    return injectIntoTemplate(template, {
      title,
      description,
      canonicalPath: "/",
      ogImage: "/assets/art/subahibi-hero.jpg",
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "MEDIATOK",
        alternateName: "МедиаТок — каталог эдитов по фандомам",
        url: SITE_URL,
        inLanguage: "ru-RU",
        description,
      },
      bodyHtml,
    });
  }

  if (pathname === "/feed") {
    const title = "Лента эдитов онлайн — TikTok, Reels и YouTube · MEDIATOK";
    const description = `Бесконечная вертикальная лента из ${seoData.totalVideos.toLocaleString("ru-RU")} отборных эдитов по аниме, манге, веб-новеллам, играм и сериалам.`;
    return injectIntoTemplate(template, {
      title,
      description,
      canonicalPath: "/feed",
      ogImage: "/assets/art/monster-hero.jpg",
      initialRoute: { view: "feed" },
      jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: title, url: `${SITE_URL}/feed`, description },
      bodyHtml: `<section class="seo-ssr" style="padding:24px"><h1>${esc(title)}</h1><p>${esc(description)}</p><p><a href="/worlds">Выбрать фандом</a> · <a href="/">На главную</a></p></section>`,
    });
  }

  if (pathname === "/worlds") {
    const title = `Все фандомы и миры (${seoData.totalWorlds}) — эдиты · MEDIATOK`;
    const description = `Полный список ${seoData.totalWorlds} фандомов в каталоге MEDIATOK: аниме, манга, китайские и японские новеллы, кино, сериалы и игры.`;
    const bodyHtml = `<section class="seo-ssr" style="padding:24px;max-width:1080px">
      <h1>Все фандомы MEDIATOK (${seoData.totalWorlds})</h1>
      <p>${esc(description)}</p>
      <ul>${seoData.worlds.map((w) => `<li><a href="/world/${esc(w.slug)}">${esc(w.series)}${w.ruTitle ? ` (${esc(w.ruTitle)})` : ""}</a> — ${esc(w.category)}, ${pluralEdits(w.count)}</li>`).join("")}</ul>
    </section>`;
    return injectIntoTemplate(template, {
      title,
      description,
      canonicalPath: "/worlds",
      initialRoute: { view: "worlds" },
      jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: title, url: `${SITE_URL}/worlds`, description },
      bodyHtml,
    });
  }

  if (pathname === "/characters") {
    const title = `Персонажи аниме, манги и новелл (${seoData.totalCharacters}) — эдиты · MEDIATOK`;
    const description = "Подборки лучших эдитов по культовым персонажам: Фань Юань, Клейн Моретти, Гатс, Миямото Мусаси, Йохан Либерт, Субару Нацуки, Рудеус Грейрат и другие.";
    const bodyHtml = `<section class="seo-ssr" style="padding:24px;max-width:1080px">
      <h1>Персонажи MEDIATOK</h1>
      <p>${esc(description)}</p>
      <ul>${seoData.characters.map((c) => `<li><a href="/character/${encodeURIComponent(c.id)}">${esc(c.name)}${c.originalName ? ` (${esc(c.originalName)})` : ""}</a> — ${esc(c.series)}: ${esc(c.description)}</li>`).join("")}</ul>
    </section>`;
    return injectIntoTemplate(template, {
      title,
      description,
      canonicalPath: "/characters",
      initialRoute: { view: "characters" },
      jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: title, url: `${SITE_URL}/characters`, description },
      bodyHtml,
    });
  }

  if (pathname === "/wallpapers") {
    const title = "Обои и арты по аниме, манге и визуальным новеллам · MEDIATOK";
    const description = "Коллекция атмосферных обоев, ключевых артов и сцен по Subahibi, Umineko, Fata Morgana, Monster, Vagabond, Reverend Insanity и другим тайтлам.";
    return injectIntoTemplate(template, {
      title,
      description,
      canonicalPath: "/wallpapers",
      ogImage: "/assets/art/vagabond-hero.jpg",
      initialRoute: { view: "wallpapers" },
      jsonLd: { "@context": "https://schema.org", "@type": "ImageGallery", name: title, url: `${SITE_URL}/wallpapers`, description },
      bodyHtml: `<section class="seo-ssr" style="padding:24px"><h1>${esc(title)}</h1><p>${esc(description)}</p><p><a href="/worlds">Все фандомы</a></p></section>`,
    });
  }

  if (pathname.startsWith("/world/")) {
    const slug = decodeURIComponent(pathname.slice("/world/".length)).replace(/\/+$/, "");
    const world = worldBySlug.get(slug);
    if (!world) return null;
    const displayName = world.ruTitle ? `${world.series} (${world.ruTitle})` : world.series;
    const title = `Эдиты по ${displayName} — смотреть онлайн (${pluralEdits(world.count)}) · MEDIATOK`;
    const charsNote = world.characters.length ? ` Персонажи: ${world.characters.join(", ")}.` : "";
    const description = `Смотреть лучшие эдиты по «${displayName}» (${world.category}) из TikTok, Reels и YouTube в одной ленте — ${pluralEdits(world.count)} в подборке MEDIATOK.${charsNote}`;
    const related = seoData.worlds.filter((w) => w.category === world.category && w.slug !== world.slug).slice(0, 8);
    const bodyHtml = `<section class="seo-ssr" style="padding:24px;max-width:960px">
      <p><a href="/">MEDIATOK</a> / <a href="/worlds">Фандомы</a> / ${esc(world.category)}</p>
      <h1>Эдиты по ${esc(displayName)}</h1>
      <p>${esc(description)}</p>
      ${world.characters.length ? `<p><strong>Герои фандома:</strong> ${esc(world.characters.join(" · "))}</p>` : ""}
      ${world.samples.length ? `<h2>Из подборки (${pluralEdits(world.count)})</h2><ul>${world.samples.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
      ${world.category === "Новеллы" ? `<p>Любишь веб-новеллы? Читай переводы на русском на сайте команды <a href="${NOVELS_URL}/" target="_blank" rel="noopener">«Святые Рабы»</a>.</p>` : ""}
      ${related.length ? `<h2>Похожие миры (${esc(world.category)})</h2><ul>${related.map((r) => `<li><a href="/world/${esc(r.slug)}">${esc(r.series)}${r.ruTitle ? ` (${esc(r.ruTitle)})` : ""} — ${pluralEdits(r.count)}</a></li>`).join("")}</ul>` : ""}
    </section>`;
    return injectIntoTemplate(template, {
      title,
      description,
      canonicalPath: `/world/${world.slug}`,
      ogImage: world.cover,
      initialRoute: { view: "world", world: world.series },
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: `Эдиты по ${displayName}`,
        url: `${SITE_URL}/world/${world.slug}`,
        inLanguage: "ru-RU",
        description,
        about: { "@type": "CreativeWorkSeries", name: world.series, ...(world.ruTitle ? { alternateName: world.ruTitle } : {}) },
      },
      bodyHtml,
    });
  }

  if (pathname.startsWith("/character/")) {
    const id = decodeURIComponent(pathname.slice("/character/".length)).replace(/\/+$/, "");
    const char = charById.get(id);
    if (!char) return null;
    const fullName = char.originalName ? `${char.name} (${char.originalName})` : char.name;
    const title = `${fullName} — эдиты из ${char.series} · MEDIATOK`;
    const description = `${char.description ? `${char.description} ` : ""}Смотреть эдиты с персонажем ${fullName} (${char.series}) онлайн в ленте MEDIATOK.`;
    const bodyHtml = `<section class="seo-ssr" style="padding:24px;max-width:960px">
      <p><a href="/">MEDIATOK</a> / <a href="/characters">Персонажи</a>${char.worldSlug ? ` / <a href="/world/${esc(char.worldSlug)}">${esc(char.series)}</a>` : ""}</p>
      <h1>${esc(fullName)}</h1>
      <p>${esc(description)}</p>
      <p><a href="/characters">Все персонажи</a>${char.worldSlug ? ` · <a href="/world/${esc(char.worldSlug)}">Все эдиты по ${esc(char.series)}</a>` : ""}</p>
    </section>`;
    return injectIntoTemplate(template, {
      title,
      description,
      canonicalPath: `/character/${encodeURIComponent(char.id)}`,
      ogImage: char.cover,
      initialRoute: { view: "character", c: char.id },
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        name: title,
        url: `${SITE_URL}/character/${encodeURIComponent(char.id)}`,
        mainEntity: {
          "@type": "Person",
          name: char.name,
          ...(char.originalName ? { alternateName: char.originalName } : {}),
          description: char.description,
        },
      },
      bodyHtml,
    });
  }

  return null;
}
