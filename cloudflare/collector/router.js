// 自宅の Mac (router/router_agent.py) から送られるルーターの状態を受け取り、返す。
// 送信には INGEST_TOKEN、閲覧には VIEW_KEY が必要 (どちらも Worker のシークレット)。
const KEY = "router-status.json";
const FIELDS = ["clients", "wired", "wifi", "guest", "cpu", "mem", "wanUptime", "ping", "jitter", "loss", "down", "up"];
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
    // 決めた項目だけを保存する (MAC や IP アドレスは受け付けない)
    const numbers = (source, keys) => Object.fromEntries(keys.map((k) => [k, Number.isFinite(source?.[k]) ? source[k] : null]));
    // 接続方式は短い英数字の名前だけを受け付ける (アドレスは入らない)
    const text = (value) => (typeof value === "string" && /^[A-Za-z0-9 _+\/-]{1,24}$/.test(value) ? value : null);
    const list = (value, max) => (Array.isArray(value) ? value.slice(-max) : []);
    const data = {
      ...numbers(input, FIELDS),
      ipv4Type: text(input.ipv4Type),
      ipv6Type: text(input.ipv6Type),
      ipv6Enabled: typeof input.ipv6Enabled === "boolean" ? input.ipv6Enabled : null,
      devices: list(input.devices, 50).map((d) => ({
        name: String(d?.name ?? "").slice(0, 40),
        band: String(d?.band ?? "").slice(0, 16),
        ...numbers(d, ["down", "up"]),
      })),
      history: list(input.history, 120).map((p) => numbers(p, ["t", "ping", "jitter", "down", "up", "clients"])),
    };
    await env.DATA.put(KEY, JSON.stringify({ updatedAt: new Date().toISOString(), data }));
    return reply(200, '{"ok":true}');
  }
  return reply(405, '{"error":"method not allowed"}');
}
