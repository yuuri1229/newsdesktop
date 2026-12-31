"use client";

import Link from "next/link";
import { NetworkCharts, NetworkVerdict } from "@/components/NetworkCharts";
import { bandLabel, connectionLabels, rate, ROUTER_URL, STALE_S, useRouterStatus } from "@/lib/router";

/** デスクトップに表示するネットワークの要約。詳しくは /router/ */
export function NetworkPanel() {
  const { key, status, problem, askKey } = useRouterStatus();
  if (!ROUTER_URL) return null;

  const d = status?.data;
  const stale = status ? Date.now() - new Date(status.updatedAt).getTime() > STALE_S * 1000 : false;
  const connection = connectionLabels(d);

  return (
    <section className="panel network">
      <header className="panel-head">
        <h2>ネットワーク</h2>
        <span className="panel-sub">{d?.clients == null ? "" : `${d.clients} 台が接続中`}</span>
        <span className="panel-status">
          {problem && <span className="err">{problem}</span>}
          {/* 設定後の変更は詳細ページで行う */}
          {(!key || problem === "合言葉が違います") && (
            <button className="nav-btn" onClick={askKey}>
              合言葉を入力
            </button>
          )}
          <Link href="/router/" className="nav-btn">
            詳細
          </Link>
        </span>
      </header>
      <div className="panel-body np-body">
        <NetworkVerdict data={d} stale={stale} />
        <NetworkCharts history={d?.history ?? []} stale={stale} />
        <p className="np-conn">
          IPv4: <b>{connection.ipv4}</b>
          <br />
          IPv6: <b>{connection.ipv6}</b>
        </p>
        <p className="np-note">端末ごとの通信量（IPv4 の通信のみ）</p>
        <ul className="np-devices">
          {(d?.devices ?? []).map((x, i) => (
            <li key={i}>
              <span>{x.name}</span>
              <span className="muted">
                {bandLabel(x.band)}　↓{rate(x.down).join(" ")}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
