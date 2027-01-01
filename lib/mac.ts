"use client";

import { useCallback, useEffect, useState } from "react";

// この Mac の稼働情報。同じ Mac で動く mac/mac_status.py から直接読み、どこにも送らない。
const URL_STATUS = "http://127.0.0.1:47811/status";
const STORAGE_KEY = "newsdesktop:mac";
const NAME_KEY = "newsdesktop:mac-name";
const DEFAULT_NAME = "Mac";
const INTERVAL_MS = 3000;
const HISTORY_MS = 60 * 60_000;
/** これより空いたら線をつながない [ms] */
export const GAP_MS = 15_000;

export type MacPoint = {
  t: number;
  cpu: number | null;
  mem: number;
  down: number;
  up: number;
  packetsIn: number;
  packetsOut: number;
  /** エラーと取りこぼし [個/秒] */
  lost: number;
  read: number | null;
  write: number | null;
};
type App = { name: string; cpu: number; mem: number };
export type MacData = {
  /** PC 名 */
  name: string;
  history: MacPoint[];
  /** コアごとの使用率 [%] */
  cores: number[];
  load: number;
  memory: { total: number; used: number; swap: number };
  packets: { in: number; out: number; errors: number; drops: number };
  uptime: number;
  apps: { byCpu: App[]; byMem: App[] };
  disk: { total: number; free: number };
  battery: { percent: number; charging: boolean } | null;
};

type UAData = { platform: string; mobile: boolean; brands: { brand: string }[] };

/** Mac の Chrome 系ブラウザか。ほかでは読めないのでパネルを出さない */
export function useOnMac(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const ua = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
    setOn(Boolean(ua && !ua.mobile && ua.platform === "macOS" && ua.brands.some((b) => b.brand === "Chromium")));
  }, []);
  return on;
}

async function denied(): Promise<boolean> {
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state === "denied";
    } catch {} // この名前を知らない版
  }
  return false;
}

/** problem: "denied" は Chrome で接続が拒否されている、"down" はプログラムが応答しない */
export function useMac() {
  const [enabled, setEnabled] = useState(false);
  const [data, setData] = useState<MacData | null>(null);
  const [problem, setProblem] = useState<"denied" | "down" | null>(null);

  useEffect(() => {
    try {
      setEnabled(localStorage.getItem(STORAGE_KEY) === "on");
    } catch {}
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let history: MacPoint[] = [];
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      clearTimeout(timer);
      // 見えていない間は読まない (Mac 側の計測も止まる)
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch(`${URL_STATUS}?since=${history.at(-1)?.t ?? 0}`, { cache: "no-store" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const next = (await res.json()) as MacData;
          if (stopped) return;
          history = [...history, ...next.history].filter((p) => p.t > Date.now() - HISTORY_MS);
          setData({ ...next, history });
          setProblem(null);
        } catch {
          const reason = (await denied()) ? "denied" : "down";
          if (stopped) return;
          setProblem(reason);
        }
      }
      if (!stopped) timer = setTimeout(read, INTERVAL_MS);
    };
    read();
    const onVisible = () => document.visibilityState === "visible" && read();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled]);

  // PC 名はこのブラウザの中にだけ覚え、次に開いたときすぐ見出しに出す
  const [name, setName] = useState(DEFAULT_NAME);
  useEffect(() => {
    try {
      if (enabled) setName(data?.name ?? localStorage.getItem(NAME_KEY) ?? DEFAULT_NAME);
      if (enabled && data) localStorage.setItem(NAME_KEY, data.name);
    } catch {}
  }, [enabled, data]);
  const title = `${name} Console`;
  // ページ側の既定のタイトルが後から入ることがあるので、値が届くたびに付け直す
  useEffect(() => {
    document.title = title;
  }, [title, data, problem]);

  const turn = useCallback((on: boolean) => {
    setEnabled(on);
    setData(null);
    setProblem(null);
    try {
      if (on) localStorage.setItem(STORAGE_KEY, "on");
      else {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(NAME_KEY);
        setName(DEFAULT_NAME);
      }
    } catch {}
  }, []);

  return { enabled, data, problem, turn, title };
}

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function bytes(v: number): string {
  let i = 0;
  while (v >= 1000 && i < UNITS.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i === 0 || v >= 100 ? Math.round(v) : v.toFixed(1)} ${UNITS[i]}`;
}

/** メモリは Mac の表示に合わせて 1 GB = 1024 MB で出す */
export const memory = (v: number) => (v >= 2 ** 30 ? `${(v / 2 ** 30).toFixed(1).replace(".0", "")} GB` : `${Math.round(v / 2 ** 20)} MB`);

export const count = (v: number) => (v >= 100_000_000 ? `${(v / 100_000_000).toFixed(1)}億` : v >= 10_000 ? `${(v / 10_000).toFixed(1)}万` : String(Math.round(v)));

export function duration(s: number): string {
  const h = Math.floor(s / 3600);
  return h >= 24 ? `${Math.floor(h / 24)}日${h % 24}時間` : h ? `${h}時間${Math.floor((s % 3600) / 60)}分` : `${Math.floor(s / 60)}分`;
}

// ---- 異常の見張り ----

export const LIMITS = { cpu: 90, mem: 85, disk: 10 };

type Rule = { id: string; label: string; over: (p: MacPoint) => boolean; peak: (p: MacPoint) => number; show: (v: number) => string; minMs: number };
const RULES: Rule[] = [
  { id: "cpu", label: `CPU が ${LIMITS.cpu}% 以上`, over: (p) => (p.cpu ?? 0) >= LIMITS.cpu, peak: (p) => p.cpu ?? 0, show: (v) => `最大 ${Math.round(v)}%`, minMs: 15_000 },
  { id: "mem", label: `メモリが ${LIMITS.mem}% 以上`, over: (p) => p.mem >= LIMITS.mem, peak: (p) => p.mem, show: (v) => `最大 ${Math.round(v)}%`, minMs: 15_000 },
  { id: "lost", label: "パケットのエラー・取りこぼし", over: (p) => p.lost > 0, peak: (p) => p.lost, show: (v) => `最大 ${v.toFixed(1)}個/秒`, minMs: 0 },
];

export type MacEvent = { id: string; label: string; from: number; to: number; detail: string; active: boolean };

/** 記録から、しきい値を超えていた時間帯を拾う (新しい順)。CPU とメモリは 15 秒以上続いたものだけ */
export function findEvents(history: MacPoint[]): MacEvent[] {
  const end = history.at(-1)?.t ?? 0;
  const out: MacEvent[] = [];
  for (const r of RULES) {
    let run: MacPoint[] = [];
    const close = () => {
      if (run.length) {
        const [from, to] = [run[0].t, run.at(-1)!.t];
        if (to - from >= r.minMs) out.push({ id: `${r.id}-${from}`, label: r.label, from, to, detail: r.show(Math.max(...run.map(r.peak))), active: to === end });
      }
      run = [];
    };
    for (const p of history) {
      if (run.length && p.t - run.at(-1)!.t > GAP_MS) close();
      if (r.over(p)) run.push(p);
      else close();
    }
    close();
  }
  return out.sort((a, b) => b.from - a.from);
}

export const diskLow = (d: MacData) => (d.disk.free / d.disk.total) * 100 < LIMITS.disk;

export type Health = { level: "ok" | "warn" | "bad" | "down"; label: string; icon: string; causes: string[] };
const LEVELS = {
  ok: { label: "正常", icon: "✓" },
  warn: { label: "注意", icon: "▲" },
  bad: { label: "異常", icon: "✕" },
  down: { label: "停止中", icon: "■" },
};

/** これを超えたら「異常」。CPU は 1 分以上続いたときだけ */
export const CRITICAL = { cpu: 95, cpuMs: 60_000, mem: 95, disk: 5 };

/** 今の状態。プログラムが応答しないときは、古い値で「正常」と見せない */
export function judge(d: MacData, problem: unknown): Health {
  if (problem) return { level: "down", ...LEVELS.down, causes: ["Mac のプログラムが応答しません"] };
  const last = d.history.at(-1)!;
  const active = findEvents(d.history).filter((e) => e.active);
  const causes = active.map((e) => e.label);
  const free = (d.disk.free / d.disk.total) * 100;
  if (free < LIMITS.disk) causes.push(`ディスクの空きが残り ${Math.floor(free)}%`);
  // 直近 1 分がすべて高いか (途中で計測が途切れていれば数えない)
  let steady = last.t;
  for (let i = d.history.length - 1; i >= 0 && (d.history[i].cpu ?? 0) >= CRITICAL.cpu && steady - d.history[i].t <= GAP_MS; i--) steady = d.history[i].t;
  const memory = active.some((e) => e.id.startsWith("mem-")) && last.mem >= CRITICAL.mem;
  const level = memory || free < CRITICAL.disk || last.t - steady >= CRITICAL.cpuMs ? "bad" : causes.length ? "warn" : "ok";
  return { level, ...LEVELS[level], causes };
}
