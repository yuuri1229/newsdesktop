"use client";

import Link from "next/link";
import { LineChart } from "@/components/speed/charts";
import { connectionLabels, rate, rateScale, ROUTER_URL, STALE_S, useRouterStatus } from "@/lib/router";

const num = (v: number | null | undefined, digits = 0) => (v == null ? "—" : v.toFixed(digits));

/** デスクトップに表示するネットワークの要約。詳しくは /router/ */
export function NetworkPanel() {
  const { key, status, problem, askKey } = useRouterStatus();
  if (!ROUTER_URL) return null;

  const d = status?.data;
  const stale = status ? Date.now() - new Date(status.updatedAt).getTime() > STALE_S * 1000 : false;
  const history = d?.history ?? [];
  const times = history.map((p) => p.t);
  const to = times.at(-1) ?? 0;
  const from = Math.min(times[0] ?? to, to - 10 * 60_000);

  const traffic = rateScale(history.flatMap((p) => [p.down, p.up]));

  const connection = connectionLabels(d);

  const chart = (title: string, series: Parameters<typeof LineChart>[0]["series"], unit: string) => (
    <div className="np-chart">
      <p className="sub-h">
        {title}
        {series.map((s) => (
          <span key={s.label}>
            {" "}
            <b style={{ color: s.color }}>━</b> {s.label}
          </span>
        ))}
      </p>
      <LineChart times={times} series={series} from={from} to={to} gapMs={120_000} unit={unit} fmt={(v) => v.toFixed(1)} height={130} />
    </div>
  );

  return (
    <section className="panel network">
      <header className="panel-head">
        <h2>ネットワーク</h2>
        <span className="panel-sub">直近 1 時間</span>
        <span className="panel-status">
          <span className={problem || stale ? "err" : ""}>{problem || (stale ? "情報が古いです" : "")}</span>
          <button className="nav-btn" onClick={askKey}>
            合言葉{key ? "を変更" : "を入力"}
          </button>
          <Link href="/router/" className="nav-btn">
            詳細
          </Link>
        </span>
      </header>
      <div className="panel-body np-body">
        <p className="np-conn">
          IPv4: <b>{connection.ipv4}</b>
          <br />
          IPv6: <b>{connection.ipv6}</b>
        </p>
        <dl className="np-stats">
          {[
            ["遅延", num(d?.ping), "ms"],
            ["ゆらぎ", num(d?.jitter, 1), "ms"],
            ["下り", ...rate(d?.down)],
            ["上り", ...rate(d?.up)],
            ["接続", num(d?.clients), "台"],
          ].map(([label, value, unit]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <b>{value}</b> {unit}
              </dd>
            </div>
          ))}
        </dl>
        {chart("遅延 (ms)", [
          { label: "遅延", color: "var(--series-1)", values: history.map((p) => p.ping) },
          { label: "ゆらぎ", color: "var(--series-2)", values: history.map((p) => p.jitter) },
        ], "ms")}
        {chart(`通信量 (${traffic.unit})`, [
          { label: "下り", color: "var(--series-1)", values: history.map((p) => traffic.scale(p.down)) },
          { label: "上り", color: "var(--series-2)", values: history.map((p) => traffic.scale(p.up)) },
        ], traffic.unit)}
        <ul className="np-devices">
          {(d?.devices ?? []).map((x, i) => (
            <li key={i}>
              <span>{x.name}</span>
              <span className="muted">
                {x.band.replace("host_", "").replace("iot_", "IoT ").replace("guest_", "ゲスト ")}　↓{rate(x.down).join(" ")}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
