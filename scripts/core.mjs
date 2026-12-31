// ニュースと配信状態の収集ロジック。GitHub Actions (collect.mjs) と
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

// ---- ライブ配信の状態確認 ----
// 設定した配信 (lib/streams.json) が配信中か確認し、オフラインなら同じチャンネルの配信中ライブを探す。
// 判定できなかった場合は status: "unknown" とし、画面側は設定どおりの配信を表示する。
const YT_HEADERS = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
  "accept-language": "ja,en;q=0.8",
  // EU 等の同意画面を回避
  cookie: "CONSENT=YES+1; SOCS=CAI",
};

const unescapeJson = (s) => {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s;
  }
};

function parseWatch(html) {
  const status = html.match(/"playabilityStatus":\{"status":"([A-Z_]+)"/)?.[1] ?? null;
  const videoId = html.match(/"videoDetails":\{"videoId":"([\w-]{11})"/)?.[1] ?? null;
  const channelId =
    html.match(/"videoDetails":\{[^}]*?"channelId":"(UC[\w-]{22})"/)?.[1] ??
    html.match(/<meta itemprop="channelId" content="(UC[\w-]{22})"/)?.[1] ??
    html.match(/"externalChannelId":"(UC[\w-]{22})"/)?.[1] ??
    null;
  const rawTitle = html.match(/"videoDetails":\{[^}]*?"title":"((?:[^"\\]|\\.)*)"/)?.[1];
  const rawAuthor = html.match(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/)?.[1] ?? html.match(/"author":"((?:[^"\\]|\\.)*)"/)?.[1];
  const isLiveNow = /"isLiveNow":true/.test(html) || /"videoDetails":\{[^}]*?"isLive":true/.test(html);
  return {
    status,
    videoId,
    channelId,
    title: rawTitle ? unescapeJson(rawTitle) : null,
    channel: rawAuthor ? unescapeJson(rawAuthor) : null,
    isLiveNow,
  };
}

/** oEmbed (ボット確認の対象外) で投稿者を調べ、チャンネルページからチャンネル ID を得る */
async function resolveChannel(s, previousLive) {
  const prev = previousLive.find((p) => p.id === s.id);
  const out = { channelId: s.channelId ?? prev?.channelId ?? null, channel: prev?.channel ?? null, embeddable: null, exists: null };
  const res = await fetch(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${s.id}`)}`,
    { headers: YT_HEADERS, signal: AbortSignal.timeout(15000) },
  );
  if (res.ok) {
    const o = await res.json();
    out.exists = true;
    out.embeddable = true;
    out.channel = o.author_name ?? out.channel;
    if (!out.channelId && o.author_url) {
      const html = await get(o.author_url, 15000, YT_HEADERS);
      out.channelId =
        html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1] ??
        html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ??
        html.match(/"channelId":"(UC[\w-]{22})"/)?.[1] ??
        null;
    }
  } else if (res.status === 401 || res.status === 403) {
    out.exists = true;
    out.embeddable = false;
  } else if (res.status === 404 || res.status === 400) {
    out.exists = false;
  }
  return out;
}

async function checkStream(s, previousLive) {
  const base = { id: s.id, title: s.title, group: s.group, checkedAt: new Date().toISOString() };
  let ch = { channelId: s.channelId ?? null, channel: null, embeddable: null, exists: null };
  try {
    ch = await resolveChannel(s, previousLive);
  } catch (e) {
    console.warn(`live: ${s.title} channel lookup failed:`, e.message);
  }
  const info = { ...base, channelId: ch.channelId, channel: ch.channel, embeddable: ch.embeddable, exists: ch.exists };

  // 視聴ページで配信状態を確認 (データセンターからはボット確認で弾かれることが多い → unknown)
  let w;
  try {
    w = parseWatch(await get(`https://www.youtube.com/watch?v=${s.id}`, 15000, YT_HEADERS));
  } catch {
    return { ...info, status: "unknown", activeId: s.id, reason: "fetch" };
  }
  if (!w.status || w.status === "LOGIN_REQUIRED") return { ...info, status: "unknown", activeId: s.id, reason: w.status ?? "parse" };
  const channelId = info.channelId ?? w.channelId;
  if (w.status === "OK" && w.isLiveNow) return { ...info, channelId, status: "live", activeId: s.id, activeTitle: w.title };
  if (!channelId) return { ...info, status: "offline", activeId: null };
  const live = parseWatch(await get(`https://www.youtube.com/channel/${channelId}/live`, 15000, YT_HEADERS));
  if (live.videoId && live.isLiveNow && live.status === "OK") {
    return { ...info, channelId, status: live.videoId === s.id ? "live" : "replaced", activeId: live.videoId, activeTitle: live.title };
  }
  if (!live.status || live.status === "LOGIN_REQUIRED") return { ...info, channelId, status: "unknown", activeId: s.id, reason: "channel-live" };
  return { ...info, channelId, status: "offline", activeId: null };
}

export const NEWS_FILES = {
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

export async function checkStreams(streams, previousLive = []) {
  const results = [];
  for (const s of streams) {
    try {
      const r = await checkStream(s, previousLive);
      console.log(`live: ${s.title} -> ${r.status} ${r.activeId ?? ""} channel=${r.channelId ?? "?"} (${r.channel ?? ""}) embeddable=${r.embeddable} ${r.reason ?? ""}`);
      results.push(r);
    } catch (e) {
      console.warn(`live: ${s.title} failed:`, e.message);
      results.push({ id: s.id, title: s.title, group: s.group, status: "unknown", activeId: s.id, checkedAt: new Date().toISOString() });
    }
  }
  return results;
}
