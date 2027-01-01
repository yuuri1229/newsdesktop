"use client";

import Link from "next/link";
import { NetworkCharts, NetworkVerdict } from "@/components/NetworkCharts";
import { Icon } from "@/components/Icon";
import { LoginBox, LogoutMenu } from "@/components/Login";
import { bandLabel, byName, connectionLabels, duration, rate, ROUTER_URL, STALE_S, useRouterStatus, vpnRows } from "@/lib/router";

export default function RouterPage() {
  const { token, status, problem } = useRouterStatus();
  const d = status?.data;
  const age = status ? Math.max(0, Math.round((Date.now() - new Date(status.updatedAt).getTime()) / 1000)) : null;
  const history = d?.history ?? [];
  const traffic = history.some((p) => p.down !== null || p.up !== null);

  const load = history.some((p) => p.cpu != null || p.mem != null);
  const uptime = duration(d?.wanUptime);
  const vpn = vpnRows(d);
  const connection = connectionLabels(d);
  const groups = new Map<string, string[]>();
  for (const x of byName(d?.devices)) {
    const band = bandLabel(x.band) || "不明";
    groups.set(band, [...(groups.get(band) ?? []), x.name]);
  }
  const bands = [...groups].sort(([a], [b]) => a.localeCompare(b, "ja"));

  return (
    <div className="st-app">
      <header className="topbar">
        <Link href="/" className="nav-btn">
          <Icon name="arrow_back" size={16} /> デスクトップ
        </Link>
        <h1>
          <span className="logo">◆</span> 自宅の Wi-Fi
        </h1>
        <span className="topbar-note">
          {problem || (age === null ? "" : age > STALE_S ? `情報が古いです（${Math.floor(age / 60)}分前）` : `${age}秒前の情報`)}
        </span>
        <LogoutMenu />
      </header>

      <main className="st-main">
        {!ROUTER_URL && <p className="st-empty">ルーター表示は設定されていません（router/README.md を参照）</p>}
        {ROUTER_URL && token === "" && (
          <section className="panel">
            <LoginBox what="自宅の Wi-Fi の表示" />
          </section>
        )}
        {token && (
          <>
            <section className="panel">
              <div className="panel-body rt-body">
                <NetworkVerdict data={d} stale={age !== null && age > STALE_S} />
                <NetworkCharts history={history} rowHeight={88} stale={age !== null && age > STALE_S} />
                <details className="rt-table">
                  <summary>数値を表で見る</summary>
                  <div>
                    <table>
                      <thead>
                        <tr>
                          <th>時刻</th>
                          <th>ping値</th>
                          <th>ジッター</th>
                          {load && <th>CPU</th>}
                          {load && <th>メモリ</th>}
                          {traffic && <th>下り (Mac)</th>}
                          {traffic && <th>上り (Mac)</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {[...history].reverse().map((p) => (
                          <tr key={p.t}>
                            <td>{new Date(p.t).toLocaleTimeString("ja-JP")}</td>
                            <td>{p.ping ?? "—"} ms</td>
                            <td>{p.jitter ?? "—"} ms</td>
                            {load && <td>{p.cpu ?? "—"} %</td>}
                            {load && <td>{p.mem ?? "—"} %</td>}
                            {traffic && <td>{rate(p.down).join(" ")}</td>}
                            {traffic && <td>{rate(p.up).join(" ")}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            </section>
            <p className="rt-conn">
              接続方式　IPv4: <b>{connection.ipv4}</b>
              {d?.source !== "homeassistant" && (
                <>
                  　IPv6: <b>{connection.ipv6}</b>
                </>
              )}
              {uptime && (
                <>
                  　連続接続: <b>{uptime}</b>
                </>
              )}
            </p>
            {vpn.length > 0 && (
              <section className="panel">
                <header className="panel-head">
                  <h2>VPN</h2>
                  <span className="panel-sub">ルーターの機能</span>
                </header>
                <dl className="panel-body rt-vpn">
                  {vpn.map((v) => (
                    <div key={v.title}>
                      <dt>
                        <span className={v.on ? "on" : ""}>{v.on ? "オン" : "オフ"}</span> {v.title} <small>{v.hint}</small>
                      </dt>
                      <dd>{v.text}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            <section className="panel">
              <header className="panel-head">
                <h2>接続端末</h2>
                <span className="panel-sub">{d?.clients == null ? "" : `${d.clients} 台`}</span>
              </header>
              <div className="panel-body rt-bands">
                {bands.map(([band, names]) => (
                  <section key={band}>
                    <h3>
                      {band} <span>{names.length} 台</span>
                    </h3>
                    <ul>
                      {names.map((name, i) => (
                        <li key={i} title={name}>
                          {name}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
