"use client";

import { useEffect, useState } from "react";
import { fetchJson } from "./fetcher";
import { usePolling } from "./hooks";

// Looopでんき「スマートタイムONE（電灯）」の 30 分ごとの単価。
// 電力量料金 = 電源料金 (30 分ごとに変わる) + サービス料 + 託送従量料金 + 再エネ賦課金 (ここまでは固定)
// 固定分の出典: 電気料金種別定義書 (2026年9月1日実施)、託送料金相当単価 (2026年11月1日適用)、経済産業省 (2026年度の賦課金)
const SERVICE = 7.0;
const RENEWABLE = 4.18;
/** 賦課金は 2027年5月検針分から変わる */
const FIXED_UNTIL = "2027-04-30";

export const AREAS: Record<string, { name: string; delivery: number }> = {
  "01": { name: "北海道", delivery: 8.24 },
  "02": { name: "東北", delivery: 9.92 },
  "03": { name: "東京", delivery: 6.97 },
  "04": { name: "中部", delivery: 7.91 },
  "05": { name: "北陸", delivery: 6.83 },
  "06": { name: "関西", delivery: 8.25 },
  "07": { name: "中国", delivery: 9.63 },
  "08": { name: "四国", delivery: 9.54 },
  "09": { name: "九州", delivery: 7.8 },
  "10": { name: "沖縄", delivery: 13.37 },
};
export const fixedRate = (area: string) => SERVICE + RENEWABLE + AREAS[area].delivery;
export const fixedOutdated = (now: Date) => jst(now).date > FIXED_UNTIL;

const SLOTS = 48;
const HOUR = 3600_000;

/** 日本時間の日付と、その日の何番目の 30 分か */
export function jst(d: Date): { date: string; slot: number } {
  const t = new Date(d.getTime() + 9 * HOUR);
  return { date: t.toISOString().slice(0, 10), slot: t.getUTCHours() * 2 + (t.getUTCMinutes() >= 30 ? 1 : 0) };
}
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);
export const slotTime = (slot: number) => `${Math.floor(slot / 2)}:${slot % 2 ? "30" : "00"}`;

/** 1 日分。total は固定分を足した 1kWh あたりの円 */
export type PriceDay = { date: string; total: number[]; level: number[] };

type Feed = Record<string, { price_data?: Record<string, number>; level?: Record<string, number>; disabled_flg?: unknown; defrect_flg?: unknown }>;

function parseDay(raw: Feed[string] | undefined, date: string, fixed: number): PriceDay | null {
  if (!raw?.price_data || "disabled_flg" in raw || "defrect_flg" in raw) return null;
  const price = Object.values(raw.price_data);
  const level = Object.values(raw.level ?? {});
  if (price.length !== SLOTS || !price.every(Number.isFinite)) return null;
  return { date, total: price.map((p) => p + fixed), level: price.map((_, i) => level[i] ?? 0) };
}

async function load(area: string) {
  const before = jst(new Date()).date;
  const feed = await fetchJson<Feed>(`https://looop-denki.com/api/prices?select_area=${area}`);
  // 応答には日付がない。取得中に日付が変わったら、どちらの日のものか分からないので使わない
  if (jst(new Date()).date !== before) throw new Error("date changed");
  const fixed = fixedRate(area);
  const days = [parseDay(feed["1"], before, fixed), parseDay(feed["2"], addDays(before, 1), fixed)];
  if (!days[0]) throw new Error("no price");
  return { area, days: days.filter((d) => d !== null) };
}

const AREA_KEY = "nd-power-area";
const LOADERS = Object.fromEntries(Object.keys(AREAS).map((a) => [a, () => load(a)]));

export function usePrices() {
  const [area, setAreaState] = useState<string | null>(null);
  useEffect(() => {
    const saved = localStorage.getItem(AREA_KEY);
    setAreaState(saved && saved in AREAS ? saved : "03");
  }, []);
  const feed = usePolling(area ? LOADERS[area] : null, 10 * 60_000);
  const setArea = (a: string) => {
    localStorage.setItem(AREA_KEY, a);
    setAreaState(a);
  };
  return {
    area: area ?? "03",
    setArea,
    days: feed.data?.area === area ? feed.data!.days : [],
    error: feed.error,
    updatedAt: feed.updatedAt,
  };
}

/** これから先で、平均がいちばん安い連続した時間帯 */
export function cheapestWindow(days: PriceDay[], now: Date, slots = 6) {
  const { date, slot } = jst(now);
  const list = days
    .filter((d) => d.date >= date)
    .flatMap((d) => d.total.map((total, i) => ({ date: d.date, slot: i, total })))
    .filter((s) => s.date > date || s.slot >= slot);
  let best: { date: string; from: number; to: number; average: number } | null = null;
  for (let i = 0; i + slots <= list.length; i++) {
    const average = list.slice(i, i + slots).reduce((a, s) => a + s.total, 0) / slots;
    if (!best || average < best.average - 1e-9)
      best = { date: list[i].date, from: list[i].slot, to: (list[i].slot + slots) % SLOTS, average };
  }
  return best;
}

/** Looop の「でんき予報」の区分 */
export function levelInfo(level: number): { label: string; tone: "good" | "normal" | "warn" | "bad" } {
  if (level >= 1) return { label: "でんき警報", tone: "bad" };
  if (level > 0) return { label: "でんき注意報", tone: "warn" };
  if (level < 0) return { label: "でんき日和", tone: "good" };
  return { label: "ふつう", tone: "normal" };
}
