import { fetchJson } from "./fetcher";
import { distanceKm } from "./weather";

// 現在地に近い路線と、その運行情報。
// 駅の位置: 国土数値情報 鉄道データ (CC BY 4.0)。scripts/build-stations.py で作る。現在地は外部に送らない。
// 運行情報: 公共交通オープンデータセンターの都営交通 (CC BY 4.0、登録不要)。
// 他社の運行情報は自由に使えるデータが無いので、会社ごとにまとめて公式ページへ案内する。

const ODPT = "https://api-public.odpt.org/api/v4/odpt:TrainInformation";
const MAX_ROWS = 8;
const NEAR_KM = 3;
const FAR_KM = 15;
/** 近くに無くても先頭に出す会社 */
const PINNED = ["東日本旅客鉄道", "小田急電鉄"];

type Stations = { lines: [name: string, operator: string][]; stations: [line: number, name: string, lat: number, lon: number][] };
type Info = {
  "odpt:railway": string;
  "odpt:trainInformationStatus"?: { ja?: string };
  "odpt:trainInformationText"?: { ja?: string };
  "dct:valid"?: string;
};

export type LineStatus = { kind: "ok" | "delay" | "stop"; minutes: number | null; text: string };
export type Row = {
  id: string;
  operator: string;
  lines: string[];
  station: string;
  km: number;
  /** 公式の運行情報ページ */
  url: string;
  /** 運行情報 ID。null なら自動で取得できない */
  live: string | null;
};

const TOEI: Record<string, string> = {
  "1号線浅草線": "Asakusa",
  "6号線三田線": "Mita",
  "10号線新宿線": "Shinjuku",
  "12号線大江戸線": "Oedo",
  荒川線: "Arakawa",
  "日暮里・舎人ライナー": "NipporiToneri",
};

const OPERATORS: Record<string, { name: string; url?: string }> = {
  東京都: { name: "都営", url: "https://www.kotsu.metro.tokyo.jp/subway/schedule/" },
  東日本旅客鉄道: { name: "JR東日本", url: "https://www.jreast.co.jp/" },
  東海旅客鉄道: { name: "JR東海" },
  西日本旅客鉄道: { name: "JR西日本" },
  東京地下鉄: { name: "東京メトロ", url: "https://www.tokyometro.jp/" },
  小田急電鉄: { name: "小田急", url: "https://www.odakyu.jp/cgi-bin/user/emg/emergency_bbs.pl" },
  東急電鉄: { name: "東急", url: "https://www.tokyu.co.jp/railway/" },
  京王電鉄: { name: "京王", url: "https://www.keio.co.jp/unkou/unkou_pc.html" },
  東武鉄道: { name: "東武", url: "https://www.tobu.co.jp/service_status/" },
};
/** 各社の公式運行情報の一覧 (鉄道コム) */
const ALL_OPERATORS = "https://www.tetsudo.com/traffic/";

let stations: Promise<Stations> | null = null;

/** 近い路線。運行情報が取れる路線は 1 行ずつ、取れない路線は会社ごとに 1 行にまとめる */
export async function nearRows(lat: number, lon: number): Promise<Row[]> {
  stations ??= fetchJson<Stations>("stations.json").catch((e) => {
    stations = null;
    throw e;
  });
  const data = await stations;
  const nearest = new Map<number, { station: string; km: number }>();
  for (const [line, station, sLat, sLon] of data.stations) {
    const km = distanceKm(lat, lon, sLat, sLon);
    if (km <= FAR_KM && km < (nearest.get(line)?.km ?? Infinity)) nearest.set(line, { station, km });
  }
  const rows = new Map<string, Row & { company: string }>();
  for (const [index, n] of [...nearest].sort((a, b) => a[1].km - b[1].km)) {
    const [line, company] = data.lines[index];
    const live = company === "東京都" && TOEI[line] ? `odpt.Railway:Toei.${TOEI[line]}` : null;
    const id = live ?? company;
    const name = line.replace(/^\d+号線/, "");
    const row = rows.get(id);
    if (row) {
      if (n.km <= NEAR_KM) row.lines.push(name);
      continue;
    }
    const op = OPERATORS[company];
    rows.set(id, { id, company, operator: op?.name ?? company, lines: [name], ...n, url: op?.url ?? ALL_OPERATORS, live });
  }
  const all = [...rows.values()];
  const pinned = all.filter((r) => PINNED.includes(r.company));
  const near = all.filter((r) => !PINNED.includes(r.company) && r.km <= NEAR_KM);
  // 駅が遠い場所でも、いちばん近い駅の路線は出す
  return [...pinned, ...(pinned.length || near.length ? near : all.slice(0, 3))].slice(0, MAX_ROWS);
}

export function parseStatus(text: string, status = ""): LineStatus {
  const plain = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (!status && /遅延はありません|平常/.test(plain)) return { kind: "ok", minutes: null, text: plain };
  const minutes = plain.match(/(\d+)分[^。]{0,6}(遅れ|遅延)|(?:遅れ|遅延)[^。\d]{0,8}(\d+)分/);
  const resumed = /再開し/.test(plain);
  return {
    kind: !resumed && /見合わせ|運転中止|運休/.test(status + plain) ? "stop" : "delay",
    minutes: minutes ? Number(minutes[1] ?? minutes[3]) : null,
    text: plain,
  };
}

/** 路線 ID → 運行情報。有効期限が切れた情報は含めない */
export async function fetchStatus(): Promise<Record<string, LineStatus>> {
  const res = await fetch(ODPT, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const list = (await res.json()) as Info[];
  return Object.fromEntries(
    list
      .filter((i) => i["odpt:trainInformationText"]?.ja && !(Date.parse(i["dct:valid"] ?? "") < Date.now() - 10 * 60_000))
      .map((i) => [i["odpt:railway"], parseStatus(i["odpt:trainInformationText"]!.ja!, i["odpt:trainInformationStatus"]?.ja)]),
  );
}

/** 町田市内を走る路線バス。遅れのデータは公開されていないので、各社のバス位置情報ページへ案内する */
export const BUSES = [
  { name: "神奈中バス", note: "町田市のバス", url: "https://real.kanachu.jp/pc/" },
  { name: "小田急バス", note: "町田市のバス", url: "https://odakyu.bus-navigation.jp/wgsys/wgp/search.htm?tabName=searchTab&locale=ja" },
  { name: "京王バス", note: "町田市のバス", url: "https://www.keio-bus.com/" },
];
