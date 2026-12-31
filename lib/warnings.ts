"use client";

import { useMemo } from "react";
import { fetchJson } from "./fetcher";
import { usePolling, type Place } from "./hooks";

// 気象庁ホームページの警報・注意報 (https://www.jma.go.jp/bosai/warning/) が読み込んでいる JSON を使う。
// 2026 年 5 月に「レベル」付きの新しい名称に変わり、置き場所が data/r8/ になった。
// 古い data/warning/ は 200 を返すが、更新は止まっている。
const BASE = "https://www.jma.go.jp/bosai";
const POLL_MS = 2 * 60_000;
/** 全国のどこからも発表がないままこの時間がたったら、データの更新が止まったとみなす */
const STOPPED_MS = 12 * 3600_000;

export type Level = "special" | "danger" | "warning" | "advisory";
export type Warnings = { area: string; items: { code: string; name: string; level: Level }[] };

export const LEVELS: Record<Level, { order: number; tone: string }> = {
  special: { order: 0, tone: "dz-crit" },
  danger: { order: 1, tone: "dz-crit" },
  warning: { order: 2, tone: "dz-serious" },
  advisory: { order: 3, tone: "dz-warn" },
};

const KINDS: Record<string, [string, Level]> = {
  "33": ["レベル5 大雨特別警報", "special"],
  "39": ["レベル5 土砂災害特別警報", "special"],
  "38": ["レベル5 高潮特別警報", "special"],
  "35": ["暴風特別警報", "special"],
  "32": ["暴風雪特別警報", "special"],
  "36": ["大雪特別警報", "special"],
  "37": ["波浪特別警報", "special"],
  "43": ["レベル4 大雨危険警報", "danger"],
  "49": ["レベル4 土砂災害危険警報", "danger"],
  "48": ["レベル4 高潮危険警報", "danger"],
  "03": ["レベル3 大雨警報", "warning"],
  "09": ["レベル3 土砂災害警報", "warning"],
  "08": ["レベル3 高潮警報", "warning"],
  "05": ["暴風警報", "warning"],
  "02": ["暴風雪警報", "warning"],
  "06": ["大雪警報", "warning"],
  "07": ["波浪警報", "warning"],
  "10": ["レベル2 大雨注意報", "advisory"],
  "29": ["レベル2 土砂災害注意報", "advisory"],
  "19": ["レベル2 高潮注意報", "advisory"],
  "12": ["大雪注意報", "advisory"],
  "13": ["風雪注意報", "advisory"],
  "14": ["雷注意報", "advisory"],
  "15": ["強風注意報", "advisory"],
  "16": ["波浪注意報", "advisory"],
  "17": ["融雪注意報", "advisory"],
  "20": ["濃霧注意報", "advisory"],
  "21": ["乾燥注意報", "advisory"],
  "22": ["なだれ注意報", "advisory"],
  "23": ["低温注意報", "advisory"],
  "24": ["霜注意報", "advisory"],
  "25": ["着氷注意報", "advisory"],
  "26": ["着雪注意報", "advisory"],
};

/** 都道府県コード (01〜47) の順 */
const PREFS =
  "北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県".split(
    " ",
  );

type Node = { name: string; parent: string };
export type AreaTable = { class20s: Record<string, Node>; class15s: Record<string, Node>; class10s: Record<string, Node> };
export type Report = { warning?: { class20Items?: { areaCode: string; kinds: { code?: string; status: string }[] }[] } };

/** 現在地の市区町村コードと、発表元 (府県予報区) のコードを求める */
export function resolveArea(table: AreaTable, pref: string, city: string) {
  const prefCode = String(PREFS.indexOf(pref) + 1).padStart(2, "0");
  const inPref = Object.entries(table.class20s).filter(([code]) => code.startsWith(prefCode));
  if (prefCode === "00" || !inPref.length) throw new Error("現在地の都道府県が分かりません");
  // 「横浜市北部」のように分かれている市は両方を対象にする
  const inCity = city ? inPref.filter(([, a]) => a.name === city || a.name.startsWith(city)) : [];
  const exact = inCity.filter(([, a]) => a.name === city);
  const areas = exact.length ? exact : inCity.length ? inCity : inPref;
  const office = (a: Node) => table.class10s[table.class15s[a.parent].parent].parent;
  return {
    area: inCity.length ? city : `${pref}内`,
    codes: new Set(areas.map(([code]) => code)),
    offices: [...new Set(areas.map(([, a]) => office(a)))],
  };
}

/** 種類ごとに分かれた発表から、対象地域に出ている警報・注意報を重い順に並べる */
export function activeWarnings(reports: Report[], codes: Set<string>): Warnings["items"] {
  const found = new Set<string>();
  for (const r of reports) {
    for (const item of r.warning?.class20Items ?? []) {
      if (!codes.has(item.areaCode)) continue;
      for (const k of item.kinds) if (k.code && k.status !== "解除") found.add(k.code);
    }
  }
  return [...found]
    .map((code) => {
      // 知らない種類が増えても「なし」とは見せない
      const [name, level] = KINDS[code] ?? ["種類不明の警報・注意報", "warning"];
      return { code, name, level };
    })
    .sort((a, b) => LEVELS[a.level].order - LEVELS[b.level].order || a.code.localeCompare(b.code));
}

let table: Promise<AreaTable> | null = null;
function areaTable() {
  table ??= fetchJson<AreaTable>(`${BASE}/common/const/area.json`).catch((e) => {
    table = null;
    throw e;
  });
  return table;
}

async function loadWarnings(pref: string, city: string): Promise<Warnings> {
  const { area, codes, offices } = resolveArea(await areaTable(), pref, city);
  const [time, ...reports] = await Promise.all([
    fetchJson<{ latestControlDatetime: string }>(`${BASE}/warning/data/r8/map_time.json`),
    ...offices.map((o) => fetchJson<Report[]>(`${BASE}/warning/data/r8/${o}.json`)),
  ]);
  // 「!(<)」にして、時刻を読めないときも止まったとみなす
  if (!(Date.now() - new Date(time.latestControlDatetime).getTime() < STOPPED_MS)) throw new Error("気象庁のデータの更新が止まっています");
  return { area, items: activeWarnings(reports.flat(), codes) };
}

export function useWarnings({ pref, city }: Place) {
  const load = useMemo(() => () => loadWarnings(pref, city), [pref, city]);
  return usePolling(load, POLL_MS);
}
