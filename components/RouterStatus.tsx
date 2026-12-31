"use client";

import Link from "next/link";
import { ROUTER_URL, STALE_S, useRouterStatus } from "@/lib/router";

/** ヘッダーの要約表示。クリックでグラフのページを開く。 */
export function RouterStatus() {
  const { status, problem } = useRouterStatus();
  if (!ROUTER_URL) return null;

  let text = problem || "ネットワーク";
  if (status && !problem) {
    const stale = Date.now() - new Date(status.updatedAt).getTime() > STALE_S * 1000;
    const { clients, ping } = status.data;
    text = stale
      ? "ルーター情報が古い"
      : [clients != null && `接続 ${clients}台`, ping != null && `遅延 ${Math.round(ping)}ms`].filter(Boolean).join("・");
  }

  return (
    <Link href="/router/" className="nav-btn" title="ネットワークの状態をグラフで見る">
      📶 {text}
    </Link>
  );
}
