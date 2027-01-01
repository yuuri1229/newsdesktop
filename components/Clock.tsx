"use client";

import { useState } from "react";
import { useSize } from "@/components/speed/charts";
import { useCorrectedClock, useTimeSync, type SyncSource, type TimeSync } from "@/lib/timesync";

const fmt = (d: Date, opts: Intl.DateTimeFormatOptions, locale = "ja-JP") =>
  new Intl.DateTimeFormat(locale, { timeZone: "Asia/Tokyo", ...opts }).format(d);

const WORLD = [
  { label: "UTC", tz: "UTC" },
  { label: "ロンドン", tz: "Europe/London" },
  { label: "ニューヨーク", tz: "America/New_York" },
  { label: "北京", tz: "Asia/Shanghai" },
];

const sec = (ms: number, digits = 2) => `${(ms / 1000).toFixed(digits)}秒`;
const signed = (ms: number) => `${ms >= 0 ? "+" : "−"}${sec(Math.abs(ms))}`;
const msStr = (ms: number) => `${Math.round(ms)}ms`;

const SOURCE_NAMES: Record<SyncSource, { name: string; hint: string }> = {
  NICT: { name: "NICT", hint: "日本標準時を作る国の機関" },
  Akamai: { name: "Akamai", hint: "予備" },
  "HTTP Date": { name: "このサイト", hint: "予備・1秒単位" },
};

/** 時刻の取得先ごとの通信遅延 */
function Sources({ sync }: { sync: TimeSync }) {
  const max = Math.max(100, ...sync.sources.map((s) => s.rtt ?? 0));
  return (
    <ul className="sync-src">
      {(Object.keys(SOURCE_NAMES) as SyncSource[]).map((key) => {
        const check = sync.sources.find((s) => s.source === key);
        const used = sync.status === "synced" && sync.source === key;
        return (
          <li key={key} className={used ? "used" : ""}>
            <span>
              <b>{SOURCE_NAMES[key].name}</b> <small>{used ? "使用中" : SOURCE_NAMES[key].hint}</small>
            </span>
            <span className="sync-bar" aria-hidden="true">
              {check?.rtt != null && <i style={{ width: `${Math.max(2, (check.rtt / max) * 100)}%` }} />}
            </span>
            <span className="sync-ms">{!check ? "計測中" : check.rtt === null ? "✕ 不通" : msStr(check.rtt)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** 使っている取得先との通信遅延の推移 (直近 1 時間) */
function DelayChart({ history }: { history: TimeSync["history"] }) {
  const [ref, { width, height }] = useSize();
  const [picked, setPicked] = useState<number | null>(null);
  const H = Math.max(46, height);
  const max = Math.max(50, ...history.map((h) => h.rtt)) * 1.1;
  const end = history.at(-1)?.at ?? 0;
  const from = Math.min(history[0]?.at ?? 0, end - 10 * 60_000);
  const x = (t: number) => ((t - from) / (end - from || 1)) * (width - 8) + 4;
  const y = (v: number) => H - 2 - (v / max) * (H - 6);
  const at = history[picked ?? history.length - 1];
  const pick = (e: React.PointerEvent) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    history.forEach((h, i) => {
      if (Math.abs(x(h.at) - px) < Math.abs(x(history[best].at) - px)) best = i;
    });
    setPicked(best);
  };
  return (
    <div className="sync-delay">
      <p>
        通信の遅れ（往復）
        <b>{at ? msStr(at.rtt) : "—"}</b>
        <small>{picked !== null && at ? `${fmt(new Date(at.at), { hour: "2-digit", minute: "2-digit" })} の値` : history.length ? `最大 ${msStr(Math.max(...history.map((h) => h.rtt)))}` : "計測中"}</small>
      </p>
      <div className="sync-plot" ref={ref} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setPicked(null)}>
        {width > 0 && history.length > 0 && (
          <svg width={width} height={H} role="img" aria-label={`直近1時間の通信遅延。最新 ${msStr(history.at(-1)!.rtt)}`}>
            <line className="chart-axis" x1={0} x2={width} y1={H - 2} y2={H - 2} />
            <polyline points={history.map((h) => `${x(h.at).toFixed(1)},${y(h.rtt).toFixed(1)}`).join(" ")} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
            <circle className="chart-dot" cx={x(at.at)} cy={y(at.rtt)} r={4} fill="var(--series-1)" />
          </svg>
        )}
      </div>
    </div>
  );
}

function SyncStatus({ sync, lag }: { sync: TimeSync; lag: number }) {
  // 表示誤差 = 同期誤差 (RTT/2 + 分解能) + 描画の遅れ
  const total = sync.accuracy + lag;
  const level = sync.status === "failed" ? "bad" : sync.status === "syncing" ? "wait" : total < 100 ? "good" : total < 500 ? "warn" : "bad";
  const label = { good: "✓ 正確", warn: "△ 少しずれる可能性", bad: "⚠ 精度が低い", wait: "⟳ 時刻を合わせています" }[level];
  return (
    <div className={`sync sync-${level}`}>
      <p className="sync-main">
        <span className="sync-badge">{label}</span>
        {sync.status === "synced" ? <>誤差 <b>±{sec(total)}</b> 以内</> : <span>端末の時計で表示中</span>}
      </p>
      <Sources sync={sync} />
      <DelayChart history={sync.history} />
      {sync.status === "synced" && (
        <dl className="sync-grid">
          <div>
            <dt>端末の時計のずれ</dt>
            <dd>{signed(sync.deviceDrift)}</dd>
          </div>
          <div>
            <dt>ばらつき</dt>
            <dd>{sync.samples > 1 ? `±${msStr(sync.jitter)}` : "計測中"}</dd>
          </div>
          <div>
            <dt>画面表示の遅れ</dt>
            <dd>{msStr(lag)}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

export function Clock() {
  const sync = useTimeSync();
  const { now, lag } = useCorrectedClock(sync.offset);
  if (!now) return <section className="panel clock" />;
  const time = fmt(now, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const [hm, s] = [time.slice(0, 5), time.slice(6)];
  return (
    <section className="panel clock" aria-label="日本標準時">
      <div className="clock-label">日本標準時 JST (UTC+9)</div>
      <div className="clock-time">
        {hm}
        <span className="clock-sec">:{s}</span>
      </div>
      <div className="clock-date">
        {fmt(now, { year: "numeric", month: "long", day: "numeric", weekday: "short" })}
        <span className="clock-era">{fmt(now, { era: "long", year: "numeric" }, "ja-JP-u-ca-japanese")}</span>
      </div>
      <SyncStatus sync={sync} lag={lag} />
      <div className="world">
        {WORLD.map((w) => (
          <div key={w.tz}>
            <span>{w.label}</span>
            <b>{new Intl.DateTimeFormat("ja-JP", { timeZone: w.tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(now)}</b>
          </div>
        ))}
      </div>
    </section>
  );
}
