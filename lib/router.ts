"use client";

import { useCallback, useEffect, useState } from "react";

// 自宅ルーターの状態。自宅の Mac (router/router_agent.py) が Cloudflare に送った値を読む。
export const ROUTER_URL = process.env.NEXT_PUBLIC_ROUTER_URL || "";
const STORAGE = "nd-router-key";
const INTERVAL = 15_000;
/** これより古い値は「停止中」とみなす [秒] (送信は 30 秒ごと) */
export const STALE_S = 180;

export type RouterData = {
  updatedAt: string;
  data: {
    clients: number | null;
    cpu: number | null;
    mem: number | null;
    wanUptime: number | null;
    ping: number | null;
    jitter: number | null;
    loss: number | null;
    /** バイト/秒 */
    down: number | null;
    up: number | null;
    devices: { name: string; band: string; down: number | null; up: number | null }[];
    history: { t: number; ping: number | null; jitter: number | null; down: number | null; up: number | null; clients: number | null }[];
  };
};

/** バイト/秒を表示用の [値, 単位] にする。1 Mbps 未満は kbps。 */
export function rate(bytesPerSec: number | null | undefined): [string, string] {
  if (bytesPerSec == null) return ["—", "kbps"];
  const kbps = (bytesPerSec * 8) / 1000;
  return kbps < 1000 ? [kbps.toFixed(1), "kbps"] : [(kbps / 1000).toFixed(1), "Mbps"];
}

/** グラフ用。全体の最大値に合わせて単位をそろえる。 */
export function rateScale(values: (number | null)[]) {
  const max = Math.max(0, ...values.map((v) => v ?? 0));
  const unit = max * 8 < 1_000_000 ? "kbps" : "Mbps";
  const div = unit === "kbps" ? 1000 : 1_000_000;
  return { unit, scale: (v: number | null) => (v === null ? null : (v * 8) / div) };
}

export function useRouterStatus() {
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<RouterData | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    setKey(localStorage.getItem(STORAGE) ?? "");
  }, []);

  useEffect(() => {
    if (!ROUTER_URL || !key) return;
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(ROUTER_URL, { headers: { authorization: `Bearer ${key}` }, cache: "no-store" });
        if (!res.ok) throw new Error(res.status === 401 ? "合言葉が違います" : res.status === 404 ? "データ待ち" : "取得失敗");
        const json = (await res.json()) as RouterData;
        if (active) {
          setStatus(json);
          setProblem("");
        }
      } catch (e) {
        if (active) setProblem(e instanceof Error && !(e instanceof TypeError) ? e.message : "取得失敗");
      }
    };
    load();
    const id = setInterval(load, INTERVAL);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [key]);

  const askKey = useCallback(() => {
    const input = window.prompt("ルーター表示の合言葉 (VIEW_KEY) を入力してください。空欄で解除します。");
    if (input === null) return;
    const next = input.trim();
    localStorage.setItem(STORAGE, next);
    setStatus(null);
    setProblem("");
    setKey(next);
  }, []);

  return { key, status, problem, askKey };
}
