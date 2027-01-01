// SwitchBot の照明とプラグを操作する。SwitchBot の鍵はここだけで使い、画面には渡さない。
// 閲覧も操作も HOME_KEY が必要 (ルーター表示の VIEW_KEY とは別にする)。
// https://github.com/OpenWonderLabs/SwitchBotAPI (v1.1、1 日 10,000 回まで)
const API = "https://api.switch-bot.com/v1.1";
const FILE = "home-devices.json"; // 機器番号を含むため公開しない
const LIST_MS = 60 * 60_000;
const MAX_DEVICES = 30;
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST",
};
// 離れた場所から入れると危ない電熱器具は、名前で見分けて「切る」だけにする
const HEAT = /ヒーター|ストーブ|こたつ|コタツ|炬燵|アイロン|毛布|カーペット|ケトル|(?<!ス)ポット|炊飯|コンロ|トースター|ドライヤー|暖房|heater|stove|kettle|toaster|\biron\b/i;

/** 扱うのは照明とプラグだけ。鍵・ガレージ・リレーなどは一覧にも出さない */
function kindOf(type) {
  if (/^(outdoor )?plug\b/i.test(type)) return "plug";
  if (/candle warmer/i.test(type)) return null; // 照明ではなく加熱用のランプ
  return /\b(lights?|lamp|bulb)\b/i.test(type) ? "light" : null;
}

const encoder = new TextEncoder();
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}

class Failure extends Error {}

async function call(env, path, body) {
  const t = String(Date.now());
  const nonce = crypto.randomUUID();
  const sign = btoa(String.fromCharCode(...(await hmac(env.SWITCHBOT_SECRET, env.SWITCHBOT_TOKEN + t + nonce))));
  const res = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: env.SWITCHBOT_TOKEN, sign, t, nonce, "content-type": "application/json; charset=utf8" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 401) throw new Failure("auth");
  if (!res.ok) throw new Failure("http");
  const json = await res.json();
  if (json.statusCode === 161 || json.statusCode === 171) throw new Failure("offline");
  if (json.statusCode !== 100) throw new Failure("device");
  return json.body;
}

async function loadList(env) {
  const body = await call(env, "/devices");
  const all = [
    ...(body.deviceList ?? []).map((d) => ({ did: d.deviceId, name: d.deviceName, kind: kindOf(d.deviceType ?? ""), ir: false, cloud: d.enableCloudService !== false })),
    ...(body.infraredRemoteList ?? []).map((d) => ({
      did: d.deviceId,
      name: d.deviceName,
      kind: /^(diy )?light$/i.test(d.remoteType ?? "") ? "light" : null,
      ir: true,
      cloud: true,
    })),
  ].filter((d) => d.kind && d.did);
  return Promise.all(
    all.slice(0, MAX_DEVICES).map(async (d) => ({
      ...d,
      // 機器番号は MAC アドレスなので、画面には別の番号を渡す
      id: [...(await hmac(env.HOME_KEY, d.did))].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join(""),
      name: String(d.name ?? "名前なし").slice(0, 40),
      canOn: !(d.kind === "plug" && HEAT.test(d.name ?? "")),
      on: null,
      brightness: null,
      problem: d.cloud ? null : "cloud",
    })),
  );
}

async function readStatus(env, d) {
  if (d.ir || !d.cloud) return d; // 赤外線リモコンは今の状態を読めない
  try {
    const s = await call(env, `/devices/${d.did}/status`);
    if (s.onlineStatus === "offline") return { ...d, problem: "offline" };
    return {
      ...d,
      on: typeof s.power === "string" ? s.power.toLowerCase() === "on" : null,
      brightness: d.kind === "light" && Number.isFinite(s.brightness) ? s.brightness : null,
      problem: null,
    };
  } catch (e) {
    return { ...d, problem: e instanceof Failure ? e.message : "http" };
  }
}

/** 1 日の回数の上限を超えないよう、台数に応じて状態の読み直しを間引く (1 日 5,760 回まで) */
const statusMs = (devices) => Math.max(60_000, devices.filter((d) => !d.ir && d.cloud).length * 15_000);

async function load(env) {
  const now = Date.now();
  const saved = await (await env.DATA.get(FILE))?.json().catch(() => null);
  let state = saved;
  if (!state || now - state.listAt > LIST_MS) {
    const before = new Map((saved?.devices ?? []).map((d) => [d.id, d]));
    const devices = (await loadList(env)).map((d) => {
      const old = before.get(d.id);
      return old && d.cloud ? { ...d, on: old.on, brightness: old.brightness, problem: old.problem === "cloud" ? null : old.problem } : d;
    });
    state = { listAt: now, statusAt: saved?.statusAt ?? 0, devices };
  }
  if (now - state.statusAt >= statusMs(state.devices)) {
    state = { ...state, statusAt: now, devices: await Promise.all(state.devices.map((d) => readStatus(env, d))) };
  }
  if (state !== saved) await env.DATA.put(FILE, JSON.stringify(state));
  return state;
}

const view = ({ id, name, kind, ir, canOn, on, brightness, problem }) => ({ id, name, kind, ir, canOn, on, brightness, problem });

export async function home(request, env) {
  const reply = (status, body) =>
    new Response(body && JSON.stringify(body), {
      status,
      headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  if (request.method === "OPTIONS") return reply(204, null);
  if (!env.HOME_KEY || !env.SWITCHBOT_TOKEN || !env.SWITCHBOT_SECRET) return reply(503, { error: "setup" });
  if (request.headers.get("authorization") !== `Bearer ${env.HOME_KEY}`) return reply(401, { error: "unauthorized" });

  try {
    if (request.method === "GET") {
      const state = await load(env);
      return reply(200, { statusAt: new Date(state.statusAt).toISOString(), devices: state.devices.map(view) });
    }
    if (request.method !== "POST") return reply(405, { error: "method" });

    const input = await request.json().catch(() => null);
    const state = await load(env);
    const device = state.devices.find((d) => d.id === input?.id);
    if (!device) return reply(404, { error: "unknown" });
    let command, change;
    if (input.action === "on") {
      if (!device.canOn) return reply(403, { error: "heat" });
      command = { command: "turnOn", parameter: "default" };
      change = { on: true };
    } else if (input.action === "off") {
      command = { command: "turnOff", parameter: "default" };
      change = { on: false };
    } else if (input.action === "brightness" && device.kind === "light" && !device.ir && Number.isInteger(input.value) && input.value >= 1 && input.value <= 100) {
      command = { command: "setBrightness", parameter: input.value };
      change = { on: true, brightness: input.value };
    } else {
      return reply(400, { error: "bad request" });
    }
    await call(env, `/devices/${device.did}/commands`, { ...command, commandType: "command" });
    // 赤外線は届いたか分からないので、状態は記録しない
    const next = { ...device, ...(device.ir ? {} : change), problem: null };
    await env.DATA.put(FILE, JSON.stringify({ ...state, devices: state.devices.map((d) => (d.id === device.id ? next : d)) }));
    return reply(200, { device: view(next) });
  } catch (e) {
    return reply(502, { error: e instanceof Failure ? e.message : "http" });
  }
}
