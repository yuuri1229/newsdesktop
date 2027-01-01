"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { bytes, count, GAP_MS, LIMITS, memory, type MacData, type MacPoint } from "@/lib/mac";

const IN = "var(--series-1)";
const OUT = "var(--series-2)";

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height) }));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

type Line = { color: string; get: (p: MacPoint) => number | null };
type Chart = {
  id: string;
  label: string;
  fixed?: number;
  floor: number;
  /** しきい値の線 */
  limit?: number;
  unit: (v: number) => string;
  names?: [string, string];
  lines: Line[];
};

const perSec = (v: number) => `${bytes(v)}/秒`;
export const CHARTS = {
  cpu: { id: "cpu", label: "CPU", fixed: 100, floor: 100, limit: LIMITS.cpu, unit: (v) => `${Math.round(v)}%`, lines: [{ color: IN, get: (p) => p.cpu }] },
  mem: { id: "mem", label: "メモリ", fixed: 100, floor: 100, limit: LIMITS.mem, unit: (v) => `${Math.round(v)}%`, lines: [{ color: IN, get: (p) => p.mem }] },
  packets: {
    id: "packets",
    label: "パケット",
    floor: 10,
    unit: (v) => `${count(v)}個/秒`,
    names: ["受信", "送信"],
    lines: [
      { color: IN, get: (p) => p.packetsIn },
      { color: OUT, get: (p) => p.packetsOut },
    ],
  },
  traffic: {
    id: "traffic",
    label: "通信量",
    floor: 10_000,
    unit: perSec,
    names: ["受信", "送信"],
    lines: [
      { color: IN, get: (p) => p.down },
      { color: OUT, get: (p) => p.up },
    ],
  },
  disk: {
    id: "disk",
    label: "ディスクの読み書き",
    floor: 100_000,
    unit: perSec,
    names: ["読み", "書き"],
    lines: [
      { color: IN, get: (p) => p.read },
      { color: OUT, get: (p) => p.write },
    ],
  },
  lost: { id: "lost", label: "エラー・取りこぼし", floor: 1, unit: (v) => `${v > 0 && v < 10 ? v.toFixed(1) : count(v)}個/秒`, lines: [{ color: IN, get: (p) => p.lost }] },
} satisfies Record<string, Chart>;

/** 計測が途切れた所では線をつながない */
function path(points: MacPoint[], get: Line["get"], x: (t: number) => number, y: (v: number) => number) {
  let d = "";
  let last: number | null = null;
  for (const p of points) {
    const v = get(p);
    if (v === null) continue;
    d += `${last !== null && p.t - last <= GAP_MS ? "L" : "M"}${x(p.t).toFixed(1)},${y(v).toFixed(1)}`;
    last = p.t;
  }
  return d;
}

const clock = (t: number, seconds = false) =>
  new Date(t).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", ...(seconds && { second: "2-digit" }), timeZone: "Asia/Tokyo" });

function Value({ chart, at, sub }: { chart: Chart; at: MacPoint; sub?: ReactNode }) {
  const values = chart.lines.map((l) => l.get(at));
  const show = (v: number | null) => (v === null ? "—" : chart.unit(v));
  return (
    <div className="mac-value">
      <h3>
        {chart.label} {sub && <small>{sub}</small>}
      </h3>
      {chart.names ? (
        chart.names.map((n, i) => (
          <p key={n}>
            <i className="mac-key" style={{ background: chart.lines[i].color }} />
            {n} <b>{show(values[i])}</b>
          </p>
        ))
      ) : (
        <p className="mac-one">
          <b>{show(values[0])}</b>
        </p>
      )}
    </div>
  );
}

/** 時間軸をそろえたグラフの束。どれかの上を指すと、全部が同じ時刻の値になる */
export function MacCharts({ data, charts, spanMs }: { data: MacData; charts: Chart[]; spanMs: number }) {
  const [ref, { width, height }] = useSize();
  const [picked, setPicked] = useState<number | null>(null);
  const end = data.history.at(-1)!.t;
  const points = data.history.filter((p) => p.t > end - spanMs);
  const from = Math.min(points[0].t, end - 60_000);
  const x = (t: number) => 2 + ((t - from) / (end - from)) * (width - 8);
  // 選んだ時刻は、新しい計測が届いても同じ点を指す
  const index = Math.max(-1, points.findIndex((p) => p.t === picked));
  const at = index < 0 ? points.at(-1)! : points[index];
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setPicked(points.reduce((a, b) => (Math.abs(x(b.t) - px) < Math.abs(x(a.t) - px) ? b : a)).t);
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const now = index < 0 ? points.length - 1 : index;
    setPicked(points[Math.min(points.length - 1, Math.max(0, now + step))].t);
  };
  const plot = height - 16;
  return (
    <div className="mac-charts" tabIndex={0} role="group" aria-label="グラフ。左右キーで時刻ごとの値を読む" onKeyDown={key} onBlur={() => setPicked(null)} onPointerLeave={() => setPicked(null)}>
      {charts.map((c, i) => {
        const peak = Math.max(c.floor, ...points.flatMap((p) => c.lines.map((l) => l.get(p) ?? 0)));
        const top = c.fixed ?? peak;
        // 上の 14px は目盛りの文字に使う
        const y = (v: number) => plot - 2 - (v / top) * (plot - 16);
        const limit = c.limit;
        return (
          <div className="mac-chart" key={c.id}>
            <Value chart={c} at={at} sub={c.id === "mem" ? `${memory(data.memory.total)}中` : picked !== null ? clock(at.t, true) : undefined} />
            <div className="mac-plot" ref={i === 0 ? ref : undefined}>
              {width > 0 && (
                <svg width={width} height={height} role="img" aria-label={`${c.label}の推移`} onPointerMove={move} onPointerDown={move}>
                  <line className="chart-grid" x1={0} x2={width} y1={y(top)} y2={y(top)} />
                  {limit !== undefined && <line className="mac-limit" x1={0} x2={width} y1={y(limit)} y2={y(limit)} />}
                  <line className="chart-axis" x1={0} x2={width} y1={plot - 2} y2={plot - 2} />
                  {c.lines.map((l) => (
                    <path key={l.color} d={path(points, l.get, x, y)} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" />
                  ))}
                  {picked !== null && <line className="chart-cross" x1={x(at.t)} x2={x(at.t)} y1={0} y2={plot - 2} />}
                  {c.lines.map((l) => {
                    const v = l.get(at);
                    return v !== null && <circle key={l.color} className="chart-dot" cx={x(at.t)} cy={y(v)} r={4} fill={l.color} />;
                  })}
                  <text className="chart-tick mac-top" x={2} y={y(top) - 3}>
                    {c.unit(top)}
                  </text>
                  <text className="chart-tick" x={2} y={height - 3}>{clock(from)}</text>
                  <text className="chart-tick" x={width - 2} y={height - 3} textAnchor="end">{clock(end)}</text>
                </svg>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MacApps({ title, list, value, show, floor }: { title: ReactNode; list: MacData["apps"]["byCpu"]; value: "cpu" | "mem"; show: (v: number) => string; floor: number }) {
  const max = Math.max(floor, ...list.map((a) => a[value]));
  return (
    <div className="mac-apps">
      <h3>{title}</h3>
      <ul>
        {list.map((a) => (
          <li key={a.name}>
            <span title={a.name}>{a.name}</span>
            <span className="mac-bar" aria-hidden="true"><i style={{ width: `${(a[value] / max) * 100}%` }} /></span>
            <span>{show(a[value])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 0〜100% の横棒 */
export function Meter({ label, percent, text, bad }: { label: string; percent: number; text: string; bad?: boolean }) {
  return (
    <div className={`mac-meter ${bad ? "bad" : ""}`}>
      <span>{label}</span>
      <span className="mac-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, percent)}%` }} /></span>
      <span>{bad && "⚠ "}{text}</span>
    </div>
  );
}
