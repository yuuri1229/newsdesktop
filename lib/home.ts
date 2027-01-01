"use client";

import { useCallback, useEffect, useState } from "react";
import { dropSession, useSession } from "./auth";
import { ROUTER_URL } from "./router";

// SwitchBot の照明とプラグ。Cloudflare Worker (cloudflare/collector/home.js) を通して操作する。
export const HOME_URL = ROUTER_URL.replace(/router-status\.json$/, "home");
const INTERVAL = 30_000;

export type HomeDevice = {
  id: string;
  name: string;
  kind: "light" | "plug";
  /** 赤外線リモコンの照明。今の状態は分からない */
  ir: boolean;
  /** 電熱器具らしい名前のプラグは「切る」だけ */
  canOn: boolean;
  on: boolean | null;
  brightness: number | null;
  problem: string | null;
};
export type HomeAction = { action: "on" | "off" } | { action: "brightness"; value: number };

const MESSAGES: Record<string, string> = {
  setup: "ログインの準備がまだです",
  switchbot: "SwitchBot の鍵が未登録です",
  unauthorized: "ログインし直してください",
  auth: "SwitchBot の鍵が違うか、1日の上限です",
  offline: "オフライン",
  cloud: "クラウドサービスが無効",
  heat: "電熱器具は入れられません",
  unknown: "機器が見つかりません",
};
export const homeMessage = (code: string) => MESSAGES[code] ?? "通信に失敗";

async function request<T>(token: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(HOME_URL, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("http");
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) dropSession(token);
  if (!res.ok) throw new Error(json.error ?? "http");
  return json as T;
}

export function useHome() {
  const token = useSession();
  const [devices, setDevices] = useState<HomeDevice[] | null>(null);
  const [problem, setProblem] = useState("");
  /** 送信中の機器と、直前の操作の失敗 */
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});

  useEffect(() => {
    // ログアウトしたら一覧も消す
    setDevices(null);
    setProblem("");
    setFailed({});
    if (!HOME_URL || !token) return;
    let active = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const json = await request<{ devices: HomeDevice[] }>(token);
        if (!active) return;
        setDevices(json.devices);
        setProblem("");
      } catch (e) {
        if (active) setProblem((e as Error).message);
      }
    };
    load();
    const id = setInterval(load, INTERVAL);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", load);
    };
  }, [token]);

  const send = useCallback(
    async (id: string, action: HomeAction) => {
      setBusy((b) => ({ ...b, [id]: true }));
      setFailed(({ [id]: _, ...rest }) => rest);
      try {
        const { device } = await request<{ device: HomeDevice }>(token ?? "", { id, ...action });
        setDevices((list) => list?.map((d) => (d.id === id ? device : d)) ?? null);
      } catch (e) {
        setFailed((f) => ({ ...f, [id]: (e as Error).message }));
      } finally {
        setBusy((b) => ({ ...b, [id]: false }));
      }
    },
    [token],
  );

  return { token, devices, problem, busy, failed, send };
}
