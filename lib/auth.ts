"use client";

import { useSyncExternalStore } from "react";

// パスキー (Touch ID / Face ID など) でのログイン。確認は Cloudflare Worker (cloudflare/collector/auth.js) が行う。
const AUTH_URL = (process.env.NEXT_PUBLIC_ROUTER_URL || "").replace(/router-status\.json$/, "auth/");
const STORAGE = "nd-session";

type Session = { token: string; expires: number };

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());
const read = (): string => {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE) ?? "null") as Session | null;
    return s && s.expires > Date.now() ? s.token : "";
  } catch {
    return "";
  }
};
function save(session: Session | null) {
  if (session) localStorage.setItem(STORAGE, JSON.stringify({ token: session.token, expires: session.expires }));
  else localStorage.removeItem(STORAGE);
  notify();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  window.addEventListener("storage", f); // 別のタブでのログイン・ログアウト
  return () => {
    listeners.delete(f);
    window.removeEventListener("storage", f);
  };
};

/** 通行証。ログインしていなければ空。読み込み前は null */
export const useSession = (): string | null => useSyncExternalStore(subscribe, read, () => null);
/** 期限切れや取り消しで断られたとき。その間に新しくログインしていたら消さない */
export const dropSession = (token: string) => {
  if (read() === token) save(null);
};
export const logout = () => save(null);

const MESSAGES: Record<string, string> = {
  setup: "Cloudflare に LOGIN_KEY がまだ登録されていません",
  key: "登録用の合言葉が違います",
  passkey: "パスキーを確認できませんでした",
  busy: "もう一度試してください",
  cancel: "取り消されたか、この端末で使えるパスキーがありません",
  unsupported: "このブラウザではパスキーを使えません",
};
export const authMessage = (code: string) => MESSAGES[code] ?? "通信に失敗しました";

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(AUTH_URL + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("http");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "http");
  return json as T;
}

const encode = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
type Options = { challenge: string; rpId: string };

async function ask<T>(run: () => Promise<Credential | null>): Promise<T> {
  if (!window.PublicKeyCredential) throw new Error("unsupported");
  try {
    const credential = await run();
    if (credential) return credential as T;
  } catch {}
  throw new Error("cancel");
}

export async function login() {
  const o = await post<Options>("options", {});
  const c = await ask<PublicKeyCredential>(() =>
    navigator.credentials.get({ publicKey: { challenge: decode(o.challenge), rpId: o.rpId, userVerification: "required", timeout: 120_000 } }),
  );
  const r = c.response as AuthenticatorAssertionResponse;
  save(
    await post<Session>("login", {
      id: encode(c.rawId),
      clientDataJSON: encode(r.clientDataJSON),
      authenticatorData: encode(r.authenticatorData),
      signature: encode(r.signature),
    }),
  );
}

export async function register(key: string) {
  const o = await post<Options>("options", { register: true, key });
  const c = await ask<PublicKeyCredential>(() =>
    navigator.credentials.create({
      publicKey: {
        challenge: decode(o.challenge),
        rp: { id: o.rpId, name: "News Desktop" },
        user: { id: new TextEncoder().encode("newsdesktop-home"), name: "News Desktop", displayName: "News Desktop" },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        timeout: 120_000,
      },
    }),
  );
  const r = c.response as AuthenticatorAttestationResponse;
  const publicKey = r.getPublicKey?.();
  if (!publicKey) throw new Error("unsupported");
  save(
    await post<Session>("register", {
      key,
      alg: r.getPublicKeyAlgorithm(),
      publicKey: encode(publicKey),
      clientDataJSON: encode(r.clientDataJSON),
      authenticatorData: encode(r.getAuthenticatorData()),
    }),
  );
}

export async function logoutEverywhere() {
  await post("logout-all", {}, read());
  save(null);
}
