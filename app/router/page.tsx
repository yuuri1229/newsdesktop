"use client";

import Link from "next/link";
import { LineChart } from "@/components/speed/charts";
import { Icon } from "@/components/Icon";
import { connectionLabels, rate, rateScale, ROUTER_URL, STALE_S, useRouterStatus } from "@/lib/router";

const num = (v: number | null, digits = 0) => (v === null ? "—" : v.toFixed(digits));

export default function RouterPage() {
  const { key, status, problem, askKey } = useRouterStatus();
  const d = status?.data;
  const age = status ? Math.max(0, Math.round((Date.now() - new Date(status.updatedAt).getTime()) / 1000)) : null;
  const history = d?.history ?? [];
  const times = history.map((p) => p.t);
  const to = times.at(-1) ?? 0;
  const from = Math.min(times[0] ?? to, to - 10 * 60_000);
  const max = Math.max(1, ...(d?.devices ?? []).map((x) => (x.down ?? 0) + (x.up ?? 0)));

  const traffic = rateScale(history.flatMap((p) => [p.down, p.up]));

  const connection = connectionLabels(d);

  const chart = (title: string, unit: string, series: Parameters<typeof LineChart>[0]["series"]) => (
    <div className="panel">
      <header className="panel-head">
        <h2>{title}</h2>
        <span className="panel-sub">直近 1 時間（{unit}）</span>
        <span className="panel-status">
          {series.map((s) => (
            <span key={s.label}>
              <b style={{ color: s.color }}>━</b> {s.label}
            </span>
          ))}
        </span>
      </header>
      <div className="panel-body">
        <LineChart times={times} series={series} from={from} to={to} gapMs={120_000} unit={unit} fmt={(v) => v.toFixed(1)} />
      </div>
    </div>
  );

  const tiles: [string, string, string][] = [
    ["遅延", num(d?.ping ?? null), "ms"],
    ["ゆらぎ", num(d?.jitter ?? null, 1), "ms"],
    ["下り", ...rate(d?.down)],
    ["上り", ...rate(d?.up)],
    ["接続端末", num(d?.clients ?? null), "台"],
  ];

  return (
    <div className="st-app">
      <header className="topbar">
        <Link href="/" className="nav-btn">
          <Icon name="arrow_back" size={16} /> デスクトップ
        </Link>
        <h1>
          <span className="logo">◆</span> ネットワーク
        </h1>
        <span className="topbar-note">
          {problem || (age === null ? "" : age > STALE_S ? `情報が古いです（${Math.floor(age / 60)}分前）` : `${age}秒前の情報`)}
        </span>
        {ROUTER_URL && (
          <button className="nav-btn" onClick={askKey}>
            合言葉{key ? "を変更" : "を入力"}
          </button>
        )}
      </header>

      <main className="st-main">
        {!ROUTER_URL && <p className="st-empty">ルーター表示は設定されていません（router/README.md を参照）</p>}
        <section className="panel">
          <div className="panel-body st-tiles">
            {tiles.map(([label, value, unit]) => (
              <div key={label} className="rt-tile">
                <span>{label}</span>
                <b>{value}</b> <small>{unit}</small>
              </div>
            ))}
          </div>
        </section>
        <p className="rt-conn">
          接続方式　IPv4: <b>{connection.ipv4}</b>　IPv6: <b>{connection.ipv6}</b>
        </p>
        <section className="rt-charts">
          {chart("遅延とゆらぎ", "ms", [
            { label: "遅延", color: "var(--series-1)", values: history.map((p) => p.ping) },
            { label: "ゆらぎ", color: "var(--series-2)", values: history.map((p) => p.jitter) },
          ])}
          {chart("通信量（全端末の合計）", traffic.unit, [
            { label: "下り", color: "var(--series-1)", values: history.map((p) => traffic.scale(p.down)) },
            { label: "上り", color: "var(--series-2)", values: history.map((p) => traffic.scale(p.up)) },
          ])}
        </section>
        <section className="panel">
          <header className="panel-head">
            <h2>接続端末</h2>
            <span className="panel-sub">通信量の多い順</span>
          </header>
          <ul className="panel-body rt-devices">
            {(d?.devices ?? []).map((x, i) => (
              <li key={i}>
                <span className="rt-name">{x.name}</span>
                <span className="muted">{x.band.replace("host_", "").replace("guest_", "ゲスト ")}</span>
                <span className="rt-bar">
                  <i style={{ width: `${(100 * ((x.down ?? 0) + (x.up ?? 0))) / max}%` }} />
                </span>
                <span>
                  ↓{rate(x.down).join(" ")} ↑{rate(x.up).join(" ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
