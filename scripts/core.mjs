// ニュースとトレンドの収集ロジック。GitHub Actions (collect.mjs) と
// Cloudflare Workers (cloudflare/collector) の両方から使うため、ファイル操作は含めない。

const UA = "Mozilla/5.0 (compatible; newsdesktop-collector/1.0; +https://github.com/yuuri1229/newsdesktop)";

async function get(url, timeoutMs = 15000, headers = {}) {
  const res = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

// ---- RSS ----
const decode = (s) =>
  s
    .replace(/^<!\[CDATA\[|\]\]>$/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : "";
};

function parseRss(xml, fallbackSource) {
  return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([item]) => {
    let title = tag(item, "title");
    const source = tag(item, "source");
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    // Yahoo!ニュースはタイトル末尾に "(配信元)" が付く
    const media = !source && title.match(/\(([^()]+)\)$/);
    if (media) title = title.slice(0, media.index).trim();
    const d = new Date(tag(item, "pubDate"));
    return {
      title,
      link: tag(item, "link"),
      date: isNaN(d.getTime()) ? null : d.toISOString(),
      source: source || (media ? media[1] : fallbackSource),
    };
  });
}

async function feeds(sources, limit = 40) {
  const results = await Promise.allSettled(sources.map(async (s) => parseRss(await get(s.url), s.name)));
  results.forEach((r, i) => r.status === "rejected" && console.warn("feed failed:", sources[i].url, r.reason.message));
  const ok = results.filter((r) => r.status === "fulfilled").flatMap((r) => r.value);
  if (!ok.length) throw new Error("all feeds failed");
  const seen = new Set();
  return ok
    .filter((it) => {
      const k = it.title.replace(/\s+/g, "");
      if (!it.title || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, limit);
}

const yahoo_ = (p) => `https://news.yahoo.co.jp/rss/${p}.xml`;
const YAHOO = "Yahoo!ニュース";

// ---- Google トレンドの急上昇ワード ----
const TREND_KEEP_MS = 12 * 3600_000;
const TREND_MAX = 30;

function parseTrends(xml) {
  return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].flatMap(([item]) => {
    const news = [...item.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)]
      .map(([, n]) => ({ title: tag(n, "ht:news_item_title"), link: tag(n, "ht:news_item_url"), source: tag(n, "ht:news_item_source") }))
      .find((n) => n.title && /^https?:\/\//.test(n.link));
    const d = new Date(tag(item, "pubDate"));
    const word = tag(item, "title");
    if (!word || isNaN(d.getTime())) return [];
    return [{ word, traffic: parseInt(tag(item, "ht:approx_traffic").replace(/\D/g, ""), 10) || 0, date: d.toISOString(), news: news ?? null }];
  });
}

/** フィードには新しい順に 10 件ほどしか載らないので、前回までの分とまとめて検索数の多い順に並べる */
export function mergeTrends(fresh, previous, now = Date.now()) {
  const words = new Map();
  for (const t of [...(previous ?? []), ...fresh]) {
    const old = words.get(t.word);
    words.set(t.word, old ? { ...t, traffic: Math.max(old.traffic, t.traffic), news: t.news ?? old.news } : t);
  }
  return [...words.values()]
    .filter((t) => now - new Date(t.date).getTime() < TREND_KEEP_MS)
    .sort((a, b) => b.traffic - a.traffic || b.date.localeCompare(a.date))
    .slice(0, TREND_MAX);
}

export const TRENDS_FILE = "trends.json";

/** ファイル名 → 中身を作る関数。引数は前回保存した中身を読む関数 */
export const NEWS_FILES = {
  [TRENDS_FILE]: async (previous) => {
    const fresh = parseTrends(await get("https://trends.google.com/trending/rss?geo=JP"));
    if (!fresh.length) throw new Error("no trends");
    return mergeTrends(fresh, await previous());
  },
  "news-domestic.json": () =>
    feeds([
      { name: YAHOO, url: yahoo_("topics/domestic") },
      { name: YAHOO, url: yahoo_("categories/domestic") },
      { name: YAHOO, url: yahoo_("topics/business") },
    ]),
  // 主要トピックス (速報通知・テロップ用)
  "news-top.json": () => feeds([{ name: YAHOO, url: yahoo_("topics/top-picks") }], 20),
  "news-world.json": () =>
    feeds([
      { name: YAHOO, url: yahoo_("topics/world") },
      { name: YAHOO, url: yahoo_("categories/world") },
    ]),
};
