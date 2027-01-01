"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { niceTicks, useWidth } from "@/components/speed/charts";
import { PING_TARGET, PING_TARGET_HA, rate, rateScale, type RouterData } from "@/lib/router";

// ping値・ジッター・ルーターの負荷・下り・上りを 1 行ずつ「今の値 + グラフ」で並べる。時間軸は共通で、触れると全行がその時刻の値に変わる。

const MIN = 60_000;
/** この間隔より空いた点は線でつながない (Mac の停止中) */
const GAP = 2 * MIN;
const M = { l: 4, r: 46, t: 8 };

const clock = (t: number) => {
  const d = new Date(t);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const short = (v: number) => String(Number(v.toPrecision(3)));

type Row = {
  label: string;
  hint: string;
  color: string;
  values: (number | null)[];
  /** 小さな変化を大げさに見せないための、縦軸の最小の上限 */
  floor: number;
  unit: string;
  show: (v: number | null) => [string, string];
  /** values をグラフの単位にする */
  scale: (v: number) => number;
};

type Props = { history: RouterData["data"]["history"]; rowHeight?: number; stale?: boolean };

// 幅の計測はグラフが現れた時に始めるので、データ待ちの間は別の部品にしておく
export function NetworkCharts(props: Props) {
  return props.history.length ? <Charts {...props} /> : <p className="nc-empty">グラフのデータを待っています</p>;
}

function Charts({ history, rowHeight = 72, stale = false }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const end = history[history.length - 1].t;
  const points = history.filter((p) => p.t >= end - 60 * MIN);
  const times = points.map((p) => p.t);
  const from = Math.min(times[0], end - 10 * MIN);
  const minutes = Math.round((end - times[0]) / MIN);
  const traffic = rateScale(points.flatMap((p) => [p.down, p.up]));
  const trafficMax = Math.max(0, ...points.flatMap((p) => [traffic.scale(p.down) ?? 0, traffic.scale(p.up) ?? 0]));
  const ms = (v: number | null): [string, string] => [v === null ? "—" : v.toFixed(v < 10 ? 1 : 0), "ms"];
  const load = { color: "var(--series-3)", unit: "%", floor: 100, show: (v: number | null): [string, string] => [v === null ? "—" : String(Math.round(v)), "%"], scale: (v: number) => v };
  const bytes = { unit: traffic.unit, floor: trafficMax, show: (v: number | null) => rate(v), scale: (v: number) => traffic.scale(v) ?? 0 };
  const all: Row[] = [
    { label: "ping値", hint: "応答時間", color: "var(--series-1)", values: points.map((p) => p.ping), floor: 20, unit: "ms", show: ms, scale: (v) => v },
    { label: "ジッター", hint: "ばらつき", color: "var(--series-1)", values: points.map((p) => p.jitter), floor: 10, unit: "ms", show: ms, scale: (v) => v },
    { label: "CPU", hint: "ルーターの負荷", values: points.map((p) => p.cpu ?? null), ...load },
    { label: "メモリ", hint: "ルーターの使用率", values: points.map((p) => p.mem ?? null), ...load },
    { label: "下り", hint: "Mac の受信", color: "var(--series-2)", values: points.map((p) => p.down), ...bytes },
    { label: "上り", hint: "Mac の送信", color: "var(--series-2)", values: points.map((p) => p.up), ...bytes },
  ];
  // 送られてこない項目 (Home Assistant 経由の Mac の通信量など) は行ごと出さない
  const rows = all.filter((r, i) => i === 0 || r.values.some((v) => v !== null));

  const at = hover === null ? points.length - 1 : Math.min(hover, points.length - 1);
  const iw = Math.max(0, width - M.l - M.r);
  const x = (t: number) => M.l + ((t - from) / (end - from)) * iw;
  const hx = x(times[at]);

  const step = [5, 10, 15, 20, 30].find((s) => (end - from) / (s * MIN) <= iw / 50) ?? 60;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / (step * MIN)) * step * MIN; t <= end; t += step * MIN) ticks.push(t);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    clearTimeout(timer.current);
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    times.forEach((t, i) => {
      if (Math.abs(x(t) - px) < Math.abs(x(times[best]) - px)) best = i;
    });
    setHover(best);
  };
  // 指で触れた場合は、離した後も少しの間その時刻の値を残す
  const onLeave = (e: PointerEvent) => {
    clearTimeout(timer.current);
    if (e.pointerType === "touch") timer.current = setTimeout(() => setHover(null), 4000);
    else setHover(null);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") setHover(Math.max(0, at - 1));
    else if (e.key === "ArrowRight") setHover(Math.min(points.length - 1, at + 1));
    else if (e.key === "Escape") setHover(null);
    else return;
    e.preventDefault();
  };

  return (
    <div className="nc" tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)} aria-label="ping値などの推移。左右の矢印キーで時刻を選べます">
      <p className="nc-caption" aria-live="polite">
        {hover === null ? (
          <>
            <b>{stale ? "最後に届いた値" : "今の値"}</b>　グラフは直近 {minutes >= 59 ? "1 時間" : `${minutes} 分`}
          </>
        ) : (
          <>
            <b>{clock(times[at])} の値</b>
          </>
        )}
      </p>
      <div className="nc-grid">
        <div className="nc-labels">
          {rows.map((r) => {
            const [value, unit] = r.show(r.values[at]);
            const known = r.values.filter((v): v is number => v !== null);
            return (
              <div key={r.label} className="nc-label" style={{ height: rowHeight }}>
                <span>
                  <i style={{ background: r.color }} />
                  <b>{r.label}</b> <small>{r.hint}</small>
                </span>
                <span className="nc-value">
                  <b>{value}</b> {unit}
                </span>
                <small>最大 {known.length ? r.show(Math.max(...known)).join(" ") : "—"}</small>
              </div>
            );
          })}
        </div>
        <div className="nc-plots" ref={ref} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={onLeave}>
          {width > 0 && (
            <svg width={width} height={rowHeight * rows.length + 20} aria-hidden="true">
              {ticks.map((t) => (
                <g key={t}>
                  <line className="chart-grid" x1={x(t)} x2={x(t)} y1={0} y2={rowHeight * rows.length} />
                  <text className="chart-tick" x={x(t)} y={rowHeight * rows.length + 14} textAnchor="middle">
                    {clock(t)}
                  </text>
                </g>
              ))}
              {rows.map((r, i) => (
                <g key={r.label} transform={`translate(0,${i * rowHeight})`}>
                  <Plot row={r} times={times} x={x} iw={iw} height={rowHeight} at={at} />
                </g>
              ))}
              {hover !== null && <line className="chart-cross" x1={hx} x2={hx} y1={0} y2={rowHeight * rows.length} />}
            </svg>
          )}
        </div>
      </div>
    </div>
  );
}

function Plot({ row, times, x, iw, height, at }: { row: Row; times: number[]; x: (t: number) => number; iw: number; height: number; at: number }) {
  const values = row.values.map((v) => (v === null ? null : row.scale(v)));
  const top = niceTicks(Math.max(row.floor, ...values.map((v) => v ?? 0)) || 1, 2).at(-1)!;
  const base = height - 8;
  const y = (v: number) => base - (v / top) * (base - M.t);

  const segments: [number, number][][] = [];
  let last = -Infinity;
  times.forEach((t, i) => {
    const v = values[i];
    if (v === null) return;
    if (t - last > GAP) segments.push([]);
    segments.at(-1)!.push([x(t), y(v)]);
    last = t;
  });
  const join = (seg: [number, number][]) => seg.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join("L");
  const now = values[at];

  return (
    <>
      <line className="chart-grid" x1={M.l} x2={M.l + iw} y1={y(top)} y2={y(top)} />
      <line className="chart-axis" x1={M.l} x2={M.l + iw} y1={base} y2={base} />
      <text className="chart-tick" x={M.l + iw + 8} y={y(top)} dy="0.32em">
        {short(top)}
      </text>
      <text className="chart-tick" x={M.l + iw + 8} y={y(top) + 12} dy="0.32em">
        {row.unit}
      </text>
      <text className="chart-tick" x={M.l + iw + 8} y={base} dy="0.32em">
        0
      </text>
      <g style={{ color: row.color }}>
        {segments.map((seg, i) => (
          <g key={i}>
            <path d={`M${seg[0][0].toFixed(1)},${base}L${join(seg)}L${seg.at(-1)![0].toFixed(1)},${base}Z`} fill="currentColor" opacity={0.12} />
            <path d={`M${join(seg)}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {seg.length === 1 && <circle cx={seg[0][0]} cy={seg[0][1]} r={2} fill="currentColor" />}
          </g>
        ))}
        {now !== null && <circle className="chart-dot" cx={x(times[at])} cy={y(now)} r={4.5} fill="currentColor" />}
      </g>
    </>
  );
}

/** 稼働状況 (正常 / 異常) と、ping値・ジッターの計測先 */
export function NetworkVerdict({ data, stale }: { data: RouterData["data"] | undefined; stale: boolean }) {
  const v = verdict(data, stale);
  const target = data?.source === "homeassistant" ? PING_TARGET_HA : PING_TARGET;
  return (
    <div className={`nc-verdict nc-${v.level}`}>
      <p>
        <span aria-hidden="true">{v.mark}</span>
        稼働状況 <b>{v.title}</b>
        <small>{v.note}</small>
      </p>
      <p className="nc-target">
        宛先サーバー <b>{target.name}</b> {target.address}（{target.method}）
      </p>
    </div>
  );
}

function verdict(d: RouterData["data"] | undefined, stale: boolean) {
  if (!d) return { level: "off", mark: "–", title: "確認中", note: "データを待っています" };
  if (stale) return { level: "off", mark: "‖", title: "不明", note: "更新停止中（Mac の外出中・スリープ中など）" };
  if (d.ping === null) return { level: "bad", mark: "✕", title: "異常", note: "宛先サーバーに接続できません" };
  // 異常とみなす目安: 通話やゲームが途切れやすくなる値
  const reasons = [
    d.ping >= 100 && "ping値が 100 ms 以上",
    (d.jitter ?? 0) >= 50 && "ジッターが 50 ms 以上",
    (d.loss ?? 0) >= 40 && `接続失敗 ${d.loss}%`,
  ].filter(Boolean);
  if (reasons.length) return { level: "bad", mark: "✕", title: "異常", note: reasons.join("・") };
  return { level: "good", mark: "✓", title: "正常", note: "" };
}
