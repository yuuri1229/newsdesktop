// ニュースとトレンドを集めて R2 に置き、画面に JSON を返す Worker (試作)。
import { NEWS_FILES, TRENDS_FILE } from "../../scripts/core.mjs";
import { home } from "./home.js";
import { routerStatus } from "./router.js";

const FILES = new Set(Object.keys(NEWS_FILES));

async function save(env, file, fn) {
  try {
    const data = await fn(async () => (await (await env.DATA.get(file))?.json())?.data);
    await env.DATA.put(file, JSON.stringify({ updatedAt: new Date().toISOString(), data }));
  } catch (e) {
    console.warn("fail", file, e.message); // 失敗時は前回の値を残す
  }
}

export default {
  async scheduled(event, env) {
    // トレンドの元データは 10 分単位なので 5 分ごとで足りる
    const trends = new Date(event.scheduledTime).getUTCMinutes() % 5 === 0;
    const files = Object.entries(NEWS_FILES).filter(([file]) => trends || file !== TRENDS_FILE);
    await Promise.all(files.map(([file, fn]) => save(env, file, fn)));
  },

  async fetch(request, env) {
    if (new URL(request.url).pathname === "/router-status.json") return routerStatus(request, env);
    if (new URL(request.url).pathname === "/home") return home(request, env);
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
