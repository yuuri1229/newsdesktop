"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { CHARTS, MacApps, MacCharts, Meter } from "@/components/MacCharts";
import { MacGate, MacHealth } from "@/components/MacPanel";
import { bytes, count, diskLow, duration, findEvents, memory, useMac, useOnMac, type MacData } from "@/lib/mac";

const SPANS = [
  { label: "10分", ms: 10 * 60_000 },
  { label: "1時間", ms: 60 * 60_000 },
];
const time = (t: number) => new Date(t).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Tokyo" });

function Events({ data }: { data: MacData }) {
  const events = findEvents(data.history);
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>異常の記録</h2>
        <span className="panel-sub">直近1時間</span>
      </header>
      <div className="panel-body">
        {!events.length ? (
          <p className="pw-none">✓ しきい値を超えた記録はありません</p>
        ) : (
          <ul className="mac-events">
            {events.slice(0, 30).map((e) => (
              <li key={e.id} className={e.active ? "on" : ""}>
                <span>{time(e.from)}</span>
                <b>{e.label}</b>
                <span>
                  {e.detail}・{e.active ? "継続中" : `${Math.max(3, Math.round((e.to - e.from) / 1000))}秒間`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function MacPage() {
  const onMac = useOnMac();
  const mac = useMac();
  const [span, setSpan] = useState(SPANS[0].ms);
  return (
    <div className="st-page">
      <header className="topbar">
        <Link href="/" className="nav-btn">
          <Icon name="arrow_back" size={16} /> 戻る
        </Link>
        <h1>
          <span className="logo">&gt;_</span> {mac.title}
        </h1>
        <MacHealth mac={mac} causes />
        <span className="topbar-loc">
          {mac.enabled && <button className="nav-btn" onClick={() => mac.turn(false)}>表示をやめる</button>}
        </span>
      </header>
      <main className="st-main mac-page">
        {!onMac ? (
          <p className="st-empty">Mac の Chrome で開いたときだけ表示できます</p>
        ) : (
          <MacGate mac={mac}>
            {(d) => (
              <>
                <div className="mac-head">
                  <dl>
                    <div><dt>起動から</dt><dd>{duration(d.uptime)}</dd></div>
                    <div><dt>負荷平均 (1分)</dt><dd>{d.load.toFixed(2)} / {d.cores.length}コア</dd></div>
                    <div><dt>パケット累計</dt><dd>受信 {count(d.packets.in)}・送信 {count(d.packets.out)}</dd></div>
                    <div><dt>エラー・取りこぼし累計</dt><dd>{count(d.packets.errors + d.packets.drops)}</dd></div>
                  </dl>
                  <span role="group" aria-label="表示する期間">
                    {SPANS.map((s) => (
                      <button key={s.ms} className="nav-btn" aria-pressed={span === s.ms} onClick={() => setSpan(s.ms)}>{s.label}</button>
                    ))}
                  </span>
                </div>
                <section className="panel mac-big">
                  <header className="panel-head">
                    <h2>推移</h2>
                    <span className="panel-sub">点線はしきい値。画面を開いている間だけ記録します</span>
                  </header>
                  <div className="panel-body">
                    <MacCharts data={d} charts={Object.values(CHARTS)} spanMs={span} height={120} axis />
                  </div>
                </section>
                <div className="mac-cols">
                  <section className="panel">
                    <header className="panel-head"><h2>CPU のコアごとの使用率</h2></header>
                    <div className="panel-body">
                      {d.cores.map((v, i) => <Meter key={i} label={`コア ${i + 1}`} percent={v} text={`${v}%`} />)}
                    </div>
                  </section>
                  <section className="panel">
                    <header className="panel-head"><h2>アプリ別の使用量</h2></header>
                    <div className="panel-body">
                      <MacApps title="CPU（全体に対する割合）" list={d.apps.byCpu} value="cpu" show={(v) => `${v.toFixed(1)}%`} floor={10} />
                      <MacApps title="メモリ" list={d.apps.byMem} value="mem" show={memory} floor={1} />
                    </div>
                  </section>
                  <section className="panel">
                    <header className="panel-head"><h2>容量</h2></header>
                    <div className="panel-body">
                      <Meter label="メモリ" percent={(d.memory.used / d.memory.total) * 100} text={`${memory(d.memory.used)} / ${memory(d.memory.total)}`} />
                      <Meter label="ディスク" percent={100 - (d.disk.free / d.disk.total) * 100} text={`空き ${bytes(d.disk.free)}`} bad={diskLow(d)} />
                      {d.battery && <Meter label="電池" percent={d.battery.percent} text={`${d.battery.percent}%${d.battery.charging ? " 接続中" : ""}`} />}
                      <p className="mac-note">メモリの代わりに使っているディスク（スワップ）: {memory(d.memory.swap)}</p>
                    </div>
                  </section>
                  <Events data={d} />
                </div>
              </>
            )}
          </MacGate>
        )}
      </main>
    </div>
  );
}
