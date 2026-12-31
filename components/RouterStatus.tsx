"use client";

import { useEffect, useState } from "react";

// 自宅ルーターの状態。自宅の PC (router/router_agent.py) が Cloudflare に送った値を読む。
const URL_ = process.env.NEXT_PUBLIC_ROUTER_URL || "";
const STORAGE = "nd-router-key";
const INTERVAL = 15_000;
/** これより古い値は「停止中」とみなす [秒] (送信は 30 秒ごと) */
const STALE_S = 180;

type Status = {
  updatedAt: string;
  data: { clients: number | null; cpu: number | null; mem: number | null; wanUptime: number | null };
};

const uptime = (s: number) => (s >= 86400 ? `${Math.floor(s / 86400)}日` : `${Math.floor(s / 3600)}時間`);

export function RouterStatus() {
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    setKey(localStorage.getItem(STORAGE) ?? "");
  }, []);

  useEffect(() => {
    if (!URL_ || !key) return;
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(URL_, { headers: { authorization: `Bearer ${key}` }, cache: "no-store" });
        if (!res.ok) throw new Error(res.status === 401 ? "合言葉が違います" : res.status === 404 ? "データ待ち" : "取得失敗");
        const json = (await res.json()) as Status;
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

  if (!URL_) return null;

  const ask = () => {
    const input = window.prompt("ルーター表示の合言葉 (VIEW_KEY) を入力してください。空欄で解除します。");
    if (input === null) return;
    const next = input.trim();
    localStorage.setItem(STORAGE, next);
    setStatus(null);
    setProblem("");
    setKey(next);
  };

  const age = status ? Math.max(0, Math.floor((Date.now() - new Date(status.updatedAt).getTime()) / 1000)) : 0;
  const ago = age < 60 ? `${age}秒前` : `${Math.floor(age / 60)}分前`;
  let text = "ルーター表示を設定";
  if (key) text = problem || "読み込み中…";
  if (status && !problem) {
    const d = status.data;
    text =
      age >= STALE_S
        ? `ルーター情報が古い (${ago})`
        : [
            d.clients != null && `接続 ${d.clients}台`,
            d.cpu != null && `CPU ${d.cpu}%`,
            d.mem != null && `メモリ ${d.mem}%`,
            d.wanUptime != null && `回線 ${uptime(d.wanUptime)}`,
            ago,
          ]
            .filter(Boolean)
            .join("・");
  }

  return (
    <button className="nav-btn" onClick={ask} title="自宅ルーターの状態 (クリックで合言葉を変更)">
      📶 {text}
    </button>
  );
}
