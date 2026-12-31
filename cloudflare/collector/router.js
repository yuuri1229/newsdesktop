// 自宅の PC (router/router_agent.py) から送られるルーターの状態を受け取り、返す。
// 送信には INGEST_TOKEN、閲覧には VIEW_KEY が必要 (どちらも Worker のシークレット)。
const KEY = "router-status.json";
const FIELDS = ["clients", "wired", "wifi", "guest", "cpu", "mem", "wanUptime"];
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization",
  "access-control-allow-methods": "GET",
};

const authorized = (request, secret) => Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;

export async function routerStatus(request, env) {
  const reply = (status, body) =>
    new Response(body, { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });

  if (request.method === "OPTIONS") return reply(204, null);
  if (request.method === "GET") {
    if (!authorized(request, env.VIEW_KEY)) return reply(401, '{"error":"unauthorized"}');
    const object = await env.DATA.get(KEY);
    return object ? reply(200, object.body) : reply(404, '{"error":"no data"}');
  }
  if (request.method === "POST") {
    if (!authorized(request, env.INGEST_TOKEN)) return reply(401, '{"error":"unauthorized"}');
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object") return reply(400, '{"error":"bad request"}');
    // 決めた数値項目だけを保存する (機器名や MAC アドレスは受け付けない)
    const data = Object.fromEntries(FIELDS.map((k) => [k, Number.isFinite(input[k]) ? input[k] : null]));
    await env.DATA.put(KEY, JSON.stringify({ updatedAt: new Date().toISOString(), data }));
    return reply(200, '{"ok":true}');
  }
  return reply(405, '{"error":"method not allowed"}');
}
