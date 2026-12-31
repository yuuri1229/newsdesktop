"use client";

import { useEffect, useState } from "react";
import { fetchJson } from "./fetcher";
import { usePolling } from "./hooks";

// 地震・津波は P2P地震情報 (https://www.p2pquake.net/) が配信する気象庁の発表を使う。
// WebSocket は「新しい発表があった」合図としてだけ使い、内容は必ず履歴から読み直す
// (同時接続は 1 回線 2 つまで。つながらないときや 切れたときも 1 分ごとの読み直しで追いつく)。
const API = "https://api.p2pquake.net/v2/history";
const WS = "wss://api.p2pquake.net/v2/ws";
const POLL_MS = 60_000;
/** 津波予報の解除を受け取れなかったときに、いつまでも発表中と出さないための上限 */
const TSUNAMI_MAX_MS = 48 * 3600_000;

type RawQuake = {
  id: string;
  code: 551;
  issue: { type: string; time: string };
  earthquake: {
    time: string;
    hypocenter?: { name?: string; latitude?: number; longitude?: number; depth?: number; magnitude?: number };
    maxScale?: number;
    domesticTsunami?: string;
  };
  points?: { pref: string; addr: string; isArea: boolean; scale: number }[];
};
type RawTsunami = {
  id: string;
  code: 552;
  cancelled: boolean;
  issue: { time: string };
  areas?: { grade: string; name: string }[];
};

export type Hypocenter = { name: string; lat: number; lon: number; depth: number | null; magnitude: number | null };
export type Quake = {
  /** 続報が届いても変わらない、地震ごとの目印 */
  key: string;
  time: Date;
  maxScale: number;
  /** 発表前 (調査中) は null */
  hypocenter: Hypocenter | null;
  tsunami: string;
  points: { pref: string; addr: string; scale: number }[];
  /** 震度速報だけの段階 (震度 3 以上の地域しか分からない) */
  preliminary: boolean;
};
export type TsunamiGrade = "MajorWarning" | "Warning" | "Watch";
export type Tsunami = { grade: TsunamiGrade; areas: string[]; time: Date };

/** "2006/01/02 15:04:05" (日本時間) */
const jst = (s: string) => new Date(`${s.slice(0, 19).replaceAll("/", "-").replace(" ", "T")}+09:00`);
const known = (v: number | undefined): v is number => v != null && v > -1;

const SCALES: Record<number, string> = { 10: "1", 20: "2", 30: "3", 40: "4", 45: "5弱", 46: "5弱以上", 50: "5強", 55: "6弱", 60: "6強", 70: "7" };
export const scaleLabel = (scale: number) => SCALES[scale] ?? "不明";
export const scaleClass = (scale: number) => `sc-${SCALES[scale] ? scale : 0}`;

export const TSUNAMI: Record<TsunamiGrade, { label: string; action: string }> = {
  MajorWarning: { label: "大津波警報", action: "今すぐ高台や避難ビルへ逃げてください" },
  Warning: { label: "津波警報", action: "今すぐ高台や避難ビルへ逃げてください" },
  Watch: { label: "津波注意報", action: "海から上がって、海岸から離れてください" },
};
const GRADES: TsunamiGrade[] = ["MajorWarning", "Warning", "Watch"];

function hypocenterOf(raw: RawQuake): Hypocenter | null {
  const h = raw.earthquake.hypocenter;
  if (!h?.name || h.latitude == null || h.longitude == null || h.latitude < -90 || h.longitude < -180) return null;
  return {
    name: h.name,
    lat: h.latitude,
    lon: h.longitude,
    depth: known(h.depth) ? h.depth : null,
    magnitude: known(h.magnitude) ? h.magnitude : null,
  };
}

/** 同じ地震の速報・続報を 1 件にまとめる。新しい順で返す。 */
export function mergeQuakes(raws: RawQuake[]): Quake[] {
  const quakes: Quake[] = [];
  const sorted = raws
    .filter((r) => r.issue.type !== "Foreign")
    .sort((a, b) => a.issue.time.localeCompare(b.issue.time));
  for (const r of sorted) {
    const time = jst(r.earthquake.time);
    const hypocenter = hypocenterOf(r);
    let q = quakes.find(
      (x) =>
        // 続報でも発生時刻は変わらない。近い時刻をまとめると、続けて起きた別の地震に震源を付け違える
        x.key === r.earthquake.time &&
        (!x.hypocenter || !hypocenter || x.hypocenter.name === hypocenter.name),
    );
    if (!q) {
      q = { key: r.earthquake.time, time, maxScale: -1, hypocenter: null, tsunami: "Unknown", points: [], preliminary: true };
      quakes.push(q);
    }
    if (hypocenter) q.hypocenter = hypocenter;
    if (known(r.earthquake.maxScale)) q.maxScale = r.earthquake.maxScale;
    if (r.earthquake.domesticTsunami) q.tsunami = r.earthquake.domesticTsunami;
    if (r.points?.length) {
      q.points = r.points.map(({ pref, addr, scale }) => ({ pref, addr, scale }));
      q.preliminary = r.issue.type === "ScalePrompt";
    }
  }
  return quakes.filter((q) => q.maxScale > 0).sort((a, b) => b.time.getTime() - a.time.getTime());
}

export function activeTsunami(raw: RawTsunami | undefined, now = Date.now()): Tsunami | null {
  if (!raw || raw.cancelled) return null;
  const time = jst(raw.issue.time);
  const grade = GRADES.find((g) => raw.areas?.some((a) => a.grade === g));
  if (!grade || now - time.getTime() > TSUNAMI_MAX_MS) return null;
  return { grade, time, areas: raw.areas!.filter((a) => a.grade === grade).map((a) => a.name) };
}

/** 都道府県ごとの最大震度 */
export function prefScales(q: Quake): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of q.points) m.set(p.pref, Math.max(m.get(p.pref) ?? 0, p.scale));
  return m;
}

/** 現在地の震度。市区町村の観測が見つからなければ都道府県内の最大を返す。 */
export function localScale(q: Quake, place: { pref: string; city: string }): { scale: number; area: string } | null {
  const inPref = q.points.filter((p) => p.pref === place.pref);
  if (!inPref.length) return null;
  const max = (ps: typeof inPref) => Math.max(...ps.map((p) => p.scale));
  const inCity = place.city ? inPref.filter((p) => p.addr.includes(place.city)) : [];
  return inCity.length ? { scale: max(inCity), area: place.city } : { scale: max(inPref), area: `${place.pref}の最大` };
}

export type QuakeData = { quakes: Quake[]; tsunami: Tsunami | null };

async function loadQuakes(): Promise<QuakeData> {
  const [quakes, tsunami] = await Promise.all([
    fetchJson<RawQuake[]>(`${API}?codes=551&limit=30`),
    fetchJson<RawTsunami[]>(`${API}?codes=552&limit=1`),
  ]);
  return { quakes: mergeQuakes(quakes), tsunami: activeTsunami(tsunami[0]) };
}

export function useQuakes() {
  const polled = usePolling(loadQuakes, POLL_MS);
  const { refresh } = polled;
  useEffect(() => {
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const connect = () => {
      ws = new WebSocket(WS);
      ws.onmessage = (e) => {
        try {
          const { code } = JSON.parse(String(e.data)) as { code?: number };
          // 履歴に載るまで少し遅れるので待ってから読む
          if (code === 551 || code === 552) setTimeout(refresh, 1500);
        } catch {}
      };
      ws.onclose = () => {
        if (!closed) timer = setTimeout(connect, 60_000);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [refresh]);
  return polled;
}

// ---- 地図ポップアップを出すかどうか ----

const SEEN_KEY = "newsdesktop:quake-seen";
/** ページを開いたときに、これより古い地震ではポップアップを出さない */
const RECENT_MS = 15 * 60_000;

/**
 * ポップアップに出す地震を返す。同じ地震でも、震源が分かったときと津波の発表が出たときは、
 * 自動で閉じた後なら出し直す。手で閉じた後は津波の発表だけ出し直す。
 */
export function useQuakePopup(
  data: QuakeData | null,
  { enabled, minScale }: { enabled: boolean; minScale: number },
  onOpen: (q: Quake, tsunami: Tsunami | null) => void,
) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const latest = data?.quakes.find((q) => q.maxScale >= minScale && Date.now() - q.time.getTime() < RECENT_MS);
  const tsunami = data?.tsunami ?? null;
  const stage = latest ? [latest.key, latest.hypocenter ? "震源" : "", tsunami?.grade ?? ""].join("|") : "";

  useEffect(() => {
    if (!latest || !enabled) return;
    const seen = readSeen();
    if (seen.includes(stage)) return;
    const [key, , grade] = stage.split("|");
    // 手で閉じた地震は、同じ津波の段階なら出し直さない
    const dismissed = seen.includes(`${key}|閉|${grade}`);
    writeSeen([...seen, stage]);
    if (dismissed) return;
    setOpenKey(key);
    onOpen(latest, tsunami);
  }, [stage, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const quake = data?.quakes.find((q) => q.key === openKey) ?? null;
  const close = (byHand: boolean) => {
    if (byHand && openKey) writeSeen([...readSeen(), `${openKey}|閉|${tsunami?.grade ?? ""}`]);
    setOpenKey(null);
  };
  return { quake, close, show: setOpenKey };
}

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}
function writeSeen(seen: string[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen.slice(-60)));
  } catch {}
}

/** 表示確認用の架空の地震 */
export function sampleQuake(place: { pref: string; city: string }): Quake {
  const p = (pref: string, scale: number) => ({ pref, addr: pref, scale });
  return {
    key: "test",
    time: new Date(),
    maxScale: 45,
    hypocenter: { name: "テスト沖", lat: 35.6, lon: 141.3, depth: 30, magnitude: 6.2 },
    tsunami: "None",
    preliminary: false,
    points: [
      p("千葉県", 45), p("茨城県", 45), p("埼玉県", 40), p("栃木県", 40), p("福島県", 40),
      p("神奈川県", 30), p("群馬県", 30), p("宮城県", 30), p("静岡県", 20), p("長野県", 20), p("新潟県", 10),
      { pref: place.pref || "東京都", addr: place.city, scale: 30 },
    ],
  };
}
