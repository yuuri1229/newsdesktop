"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import { CHARTS, MacApps, MacCharts, Meter } from "@/components/MacCharts";
import { bytes, diskLow, duration, judge, memory, type MacData, type useMac } from "@/lib/mac";

const GUIDE = "https://github.com/yuuri1229/newsdesktop/blob/HEAD/mac/README.md";

/** 接続の準備ができるまでの案内。つながったら children に値を渡す */
export function MacGate({ mac, children }: { mac: ReturnType<typeof useMac>; children: (data: MacData) => ReactNode }) {
  const { enabled, data, problem, turn } = mac;
  if (!enabled)
    return (
      <div className="mac-start">
        <p>CPU・メモリ・パケットなどを、この Mac の中だけで読み取って表示します。</p>
        <button className="nav-btn" onClick={() => turn(true)}>この Mac の情報を表示</button>
        <p>
          Chrome が接続の許可を求めたら「許可」を選びます。先に
          <a href={GUIDE} target="_blank" rel="noreferrer">準備</a>が必要です。
        </p>
      </div>
    );
  if (problem === "denied")
    return (
      <div className="mac-start" role="alert">
        <b>Chrome で接続が拒否されています</b>
        <ol>
          <li>アドレス欄の左のアイコンを押す</li>
          <li>このデバイス上のアプリへの接続を「許可」にする</li>
          <li>ページを再読み込みする</li>
        </ol>
      </div>
    );
  if (data?.history.length) return children(data);
  if (problem)
    return (
      <div className="mac-start" role="alert">
        <b>Mac のプログラムにつながりません</b>
        <p>
          まだ入れていない場合は、<a href={GUIDE} target="_blank" rel="noreferrer">準備の手順</a>を行ってください。
        </p>
      </div>
    );
  return <p className="pw-none">読み込み中…（許可を求められたら「許可」を選びます）</p>;
}

/** 正常・注意・異常・停止中の表示。原因も一緒に出す */
export function MacHealth({ mac, causes }: { mac: ReturnType<typeof useMac>; causes?: boolean }) {
  if (!mac.enabled || !mac.data?.history.length) return null;
  const h = judge(mac.data, mac.problem);
  return (
    <span className={`mac-health ${h.level}`} role="status">
      <b>
        {h.icon} {h.label}
      </b>
      {causes && h.causes.length > 0 && <span>{h.causes.join("、")}</span>}
    </span>
  );
}

/** コアごとの使用率。時計の下に置く小さな縦棒 */
export function MacCores({ mac }: { mac: ReturnType<typeof useMac> }) {
  if (!mac.enabled || mac.problem || !mac.data?.cores.length) return null;
  return (
    <section className="panel mac-cores">
      <header className="panel-head">
        <h2>CPU のコア別</h2>
        <span className="panel-sub">使用率 %</span>
      </header>
      <ul className="panel-body">
        {mac.data.cores.map((v, i) => (
          <li key={i} title={`コア ${i + 1}: ${v}%`}>
            <span>{v}</span>
            <span className="mac-col" aria-hidden="true">
              <i style={{ height: `${v}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MacPanel({ mac }: { mac: ReturnType<typeof useMac> }) {
  const { enabled, data, problem } = mac;
  return (
    <section className="panel mac">
      <header className="panel-head">
        <h2>Mac の稼働状況</h2>
        <span className="panel-sub">{data && !problem && `起動から ${duration(data.uptime)}`}</span>
        <span className="panel-status">
          {enabled && <Link href="/mac/" className="nav-btn">くわしく</Link>}
        </span>
      </header>
      <div className="panel-body">
        <MacGate mac={mac}>
          {(d) => (
            <div className="mac-board">
              <MacCharts data={d} charts={[CHARTS.cpu, CHARTS.packets, CHARTS.disk, CHARTS.mem, CHARTS.traffic, CHARTS.lost]} spanMs={10 * 60_000} />
              <div className="mac-side">
                <div>
                  <Meter label="ディスク" percent={100 - (d.disk.free / d.disk.total) * 100} text={`空き ${bytes(d.disk.free)}`} bad={diskLow(d)} />
                  {d.battery && <Meter label="電池" percent={d.battery.percent} text={`${d.battery.percent}%${d.battery.charging ? " 接続中" : ""}`} />}
                </div>
                <MacApps title="CPUを多く使うアプリ" list={d.apps.byCpu} value="cpu" show={(v) => `${v.toFixed(1)}%`} floor={10} />
                <MacApps title="メモリを多く使うアプリ" list={d.apps.byMem} value="mem" show={memory} floor={1} />
              </div>
            </div>
          )}
        </MacGate>
      </div>
    </section>
  );
}
