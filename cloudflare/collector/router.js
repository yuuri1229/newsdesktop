// 自宅の Home Assistant (homeassistant/) か Mac (router/router_agent.py) から送られるルーターの状態を受け取り、返す。
// 送信には INGEST_TOKEN (Worker のシークレット)、閲覧にはログイン (auth.js) が必要。
import { checkLogin, corsHeaders } from "./auth.js";

const KEY = "router-status.json";
const FIELDS = ["clients", "wired", "wifi", "guest", "cpu", "mem", "wanUptime", "ping", "jitter", "loss", "down", "up"];

const authorized = (request, secret) => Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;

export async function routerStatus(request, env) {
  const reply = (status, body) =>
    new Response(body, { status, headers: { ...corsHeaders(env, "GET"), "content-type": "application/json", "cache-control": "no-store" } });

  if (request.method === "OPTIONS") return reply(204, null);
  if (request.method === "GET") {
    const login = await checkLogin(request, env);
    if (login !== "ok") return reply(login === "setup" ? 503 : 401, JSON.stringify({ error: login }));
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
    };
    const POINT = ["t", "ping", "jitter", "cpu", "mem", "down", "up", "clients"];
    if (input.source === "homeassistant") {
      // Home Assistant は今の値だけを送るので、グラフの分はここでためる
      const saved = await (await env.DATA.get(KEY))?.json().catch(() => null);
      const before = saved?.data?.source === "homeassistant" ? saved.data.history : [];
      data.source = "homeassistant";
      const flag = (value) => (typeof value === "boolean" ? value : null);
      data.vpn = {
        server: list(input.vpn?.server, 5).map((v) => ({ type: text(v?.type), on: flag(v?.on), ...numbers(v, ["clients"]) })),
        client: flag(input.vpn?.client),
        profiles: list(input.vpn?.profiles, 10).map((v) => ({ type: text(v?.type), status: text(v?.status) })),
        ...numbers(input.vpn, ["devices"]),
      };
      data.history = [...before, numbers({ ...data, t: Date.now() }, POINT)].slice(-120);
    } else {
      data.history = list(input.history, 120).map((p) => numbers(p, POINT));
    }
    await env.DATA.put(KEY, JSON.stringify({ updatedAt: new Date().toISOString(), data }));
    return reply(200, '{"ok":true}');
  }
  return reply(405, '{"error":"method not allowed"}');
}
