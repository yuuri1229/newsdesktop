// パスキー (Touch ID / Face ID など) でのログイン。家電の操作と自宅の Wi-Fi の表示に使う。
// 登録できるのは LOGIN_KEY (Worker のシークレット) を知っている人だけ。ログイン後は期限付きの通行証を渡す。
// 仕様: https://www.w3.org/TR/webauthn-3/
const FILE = "auth.json"; // 公開しない。消すと登録がすべて無効になる
const USED = "auth-used/"; // 使い終わった問いかけの記録
const CHALLENGE_MS = 5 * 60_000;
const SESSION_MS = 30 * 24 * 3600_000;
const MAX_PASSKEYS = 10;
const MIN_KEY = 20;

const encoder = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (text) => Uint8Array.from(atob(String(text).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest("SHA-256", typeof data === "string" ? encoder.encode(data) : data));

const configured = (env) => typeof env.LOGIN_KEY === "string" && env.LOGIN_KEY.length >= MIN_KEY && Boolean(env.SITE_ORIGIN);
const hmacKey = (env) => crypto.subtle.importKey("raw", encoder.encode(env.LOGIN_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** 用途と期限を入れて署名した文字列。用途が違うものは使い回せない */
async function seal(env, purpose, value) {
  const body = b64(encoder.encode(JSON.stringify(value)));
  return `${body}.${b64(await crypto.subtle.sign("HMAC", await hmacKey(env), encoder.encode(`${purpose}:${body}`)))}`;
}
async function open(env, purpose, sealed) {
  try {
    const [body, sig] = String(sealed).split(".");
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(env), unb64(sig), encoder.encode(`${purpose}:${body}`)))) return null;
    const value = JSON.parse(new TextDecoder().decode(unb64(body)));
    return value.exp > Date.now() ? value : null;
  } catch {
    return null;
  }
}

async function readStore(env) {
  const object = await env.DATA.get(FILE);
  return { etag: object?.etag, store: object ? await object.json() : { epoch: 0, passkeys: [] } };
}
/** 読んだ後に別の更新が入っていたら書かない */
const writeStore = (env, etag, store) =>
  env.DATA.put(FILE, JSON.stringify(store), { onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" } });

/** 家電や Wi-Fi の要求を通してよいか。"ok" | "setup" | "unauthorized" */
export async function checkLogin(request, env) {
  if (!configured(env)) return "setup";
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const session = await open(env, "session", token);
  if (!session) return "unauthorized";
  const { store } = await readStore(env);
  // 登録の取り消しと「すべての端末からログアウト」をすぐ反映する
  return session.epoch === store.epoch && store.passkeys.some((p) => p.id === session.id) ? "ok" : "unauthorized";
}

export const corsHeaders = (env, methods) => ({
  "access-control-allow-origin": env.SITE_ORIGIN ?? "null",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": methods,
  vary: "origin",
});

/** ブラウザが署名した内容が、この画面での、本人確認つきの操作か */
async function checkClient(env, input, type) {
  const client = JSON.parse(new TextDecoder().decode(unb64(input.clientDataJSON)));
  const sealed = new TextDecoder().decode(unb64(client.challenge));
  const challenge = await open(env, type, sealed);
  const data = unb64(input.authenticatorData);
  const rpId = new URL(env.SITE_ORIGIN).hostname;
  const ok =
    challenge &&
    client.type === type &&
    client.origin === env.SITE_ORIGIN &&
    client.crossOrigin !== true &&
    same(data.slice(0, 32), await sha256(rpId)) &&
    (data[32] & 0x05) === 0x05; // 本人の操作と、指紋・顔・端末のパスコードでの確認
  return ok ? { challenge, data } : null;
}

/** ES256 の署名を DER 形式から r と s を並べた形式にする */
function rawSignature(der) {
  const out = new Uint8Array(64);
  if (der[0] !== 0x30) throw new Error("signature");
  let at = 2;
  for (const end of [32, 64]) {
    if (der[at] !== 0x02) throw new Error("signature");
    const n = der[at + 1];
    const value = der.slice(at + 2, at + 2 + n);
    const trimmed = value.slice(Math.max(0, n - 32));
    out.set(trimmed, end - trimmed.length);
    at += 2 + n;
  }
  return out;
}
const ALGORITHMS = {
  "-7": { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" },
  "-257": { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
};
async function verifySignature(passkey, data, clientDataJSON, signature) {
  const algorithm = ALGORITHMS[passkey.alg];
  const key = await crypto.subtle.importKey("spki", unb64(passkey.publicKey), algorithm, false, ["verify"]);
  const hash = await sha256(clientDataJSON);
  const signed = new Uint8Array([...data, ...hash]);
  return crypto.subtle.verify(algorithm, key, passkey.alg === -7 ? rawSignature(signature) : signature, signed);
}

/** 同じ問いかけへの答えは 1 回だけ受け付ける */
async function consume(env, nonce) {
  const { objects = [] } = await env.DATA.list({ prefix: USED, limit: 100 });
  const old = objects.filter((o) => Date.now() - new Date(o.uploaded).getTime() > 2 * CHALLENGE_MS).map((o) => o.key);
  if (old.length) await env.DATA.delete(old);
  return Boolean(await env.DATA.put(USED + nonce, "1", { onlyIf: { etagDoesNotMatch: "*" } }));
}

const sessionFor = async (env, store, id) => {
  const exp = Date.now() + SESSION_MS;
  return { token: await seal(env, "session", { id, epoch: store.epoch, exp }), expires: exp };
};

export async function auth(request, env) {
  const reply = (status, body) =>
    new Response(body && JSON.stringify(body), {
      status,
      headers: { ...corsHeaders(env, "POST"), "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  if (request.method === "OPTIONS") return reply(204, null);
  if (!configured(env)) return reply(503, { error: "setup" });
  if (request.method !== "POST") return reply(405, { error: "method" });
  const keyOk = async (key) => same(await sha256(String(key ?? "")), await sha256(env.LOGIN_KEY));

  try {
    const input = await request.json().catch(() => ({}));
    const path = new URL(request.url).pathname;

    if (path === "/auth/options") {
      if (input.register && !(await keyOk(input.key))) return reply(401, { error: "key" });
      const type = input.register ? "webauthn.create" : "webauthn.get";
      const challenge = await seal(env, type, { n: crypto.randomUUID(), exp: Date.now() + CHALLENGE_MS });
      return reply(200, { challenge: b64(encoder.encode(challenge)), rpId: new URL(env.SITE_ORIGIN).hostname });
    }

    if (path === "/auth/register") {
      if (!(await keyOk(input.key))) return reply(401, { error: "key" });
      const checked = await checkClient(env, input, "webauthn.create");
      if (!checked || !ALGORITHMS[input.alg]) return reply(400, { error: "passkey" });
      // authenticatorData の 53 バイト目から、長さと登録番号が入っている
      const { data } = checked;
      const id = b64(data.slice(55, 55 + data[53] * 256 + data[54]));
      if (!(data[32] & 0x40) || !id) return reply(400, { error: "passkey" });
      await crypto.subtle.importKey("spki", unb64(input.publicKey), ALGORITHMS[input.alg], false, ["verify"]);
      if (!(await consume(env, checked.challenge.n))) return reply(400, { error: "passkey" });
      const { etag, store } = await readStore(env);
      const passkey = { id, alg: input.alg, publicKey: input.publicKey, createdAt: new Date().toISOString() };
      const next = { ...store, passkeys: [...store.passkeys.filter((p) => p.id !== id), passkey].slice(-MAX_PASSKEYS) };
      if (!(await writeStore(env, etag, next))) return reply(409, { error: "busy" });
      return reply(200, await sessionFor(env, next, id));
    }

    if (path === "/auth/login") {
      const checked = await checkClient(env, input, "webauthn.get");
      const { store } = await readStore(env);
      const passkey = store.passkeys.find((p) => p.id === input.id);
      if (!checked || !passkey || !(await verifySignature(passkey, checked.data, unb64(input.clientDataJSON), unb64(input.signature))))
        return reply(401, { error: "passkey" });
      if (!(await consume(env, checked.challenge.n))) return reply(401, { error: "passkey" });
      return reply(200, await sessionFor(env, store, passkey.id));
    }

    if (path === "/auth/logout-all") {
      if ((await checkLogin(request, env)) !== "ok") return reply(401, { error: "unauthorized" });
      const { etag, store } = await readStore(env);
      if (!(await writeStore(env, etag, { ...store, epoch: store.epoch + 1 }))) return reply(409, { error: "busy" });
      return reply(200, { ok: true });
    }
    return reply(404, { error: "not found" });
  } catch {
    return reply(400, { error: "passkey" });
  }
}
