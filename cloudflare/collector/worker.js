// ニュースと配信状態を集めて R2 に置き、画面に JSON を返す Worker (試作)。
import { NEWS_FILES, checkStreams } from "../../scripts/core.mjs";
import STREAMS from "../../lib/streams.json";

const LIVE = "live-streams.json";
const FILES = new Set([...Object.keys(NEWS_FILES), LIVE]);

async function save(env, file, fn) {
  try {
    const data = await fn();
    await env.DATA.put(file, JSON.stringify({ updatedAt: new Date().toISOString(), data }));
  } catch (e) {
    console.warn("fail", file, e.message); // 失敗時は前回の値を残す
  }
}

const collectNews = (env) => Promise.all(Object.entries(NEWS_FILES).map(([file, fn]) => save(env, file, fn)));

// 全配信を一度に確認すると CPU 時間が無料枠を超えるため、1 回に 1 本ずつ順番に確認する
async function collectLive(env, time) {
  const previous = (await env.DATA.get(LIVE).then((o) => o?.json()).catch(() => null))?.data ?? [];
  const target = STREAMS[Math.floor(time / (5 * 60 * 1000)) % STREAMS.length];
  await save(env, LIVE, async () => {
    const [result] = await checkStreams([target], previous);
    return STREAMS.map((s) => (s.id === target.id ? result : previous.find((p) => p.id === s.id))).filter(Boolean);
  });
}

export default {
  // cron ごとに別の実行になるので、CPU 時間の上限はニュースと配信確認で別々に数えられる
  async scheduled(event, env) {
    await (event.cron === "* * * * *" ? collectNews(env) : collectLive(env, event.scheduledTime));
  },

  async fetch(request, env) {
    if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
    const file = new URL(request.url).pathname.slice(1);
    const headers = { "access-control-allow-origin": "*" };
    const object = FILES.has(file) ? await env.DATA.get(file) : null;
    if (!object) return new Response("not found", { status: 404, headers });
    return new Response(object.body, {
      headers: { ...headers, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  },
};
