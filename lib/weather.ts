import { fetchJson } from "./fetcher";

export type Weather = {
  current: {
    time: string;
    temp: number;
    feels: number;
    humidity: number;
    precip: number;
    code: number;
    windSpeed: number;
    windDir: number;
    pressure: number;
    isDay: boolean;
  };
  hourly: { time: string; temp: number; pop: number; rain: number; code: number }[];
  daily: { date: string; code: number; max: number; min: number; pop: number }[];
};

type OpenMeteo = {
  current: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    precipitation: number;
    weather_code: number;
    wind_speed_10m: number;
    wind_direction_10m: number;
    pressure_msl: number;
    is_day: number;
  };
  hourly: { time: string[]; temperature_2m: number[]; precipitation_probability: number[]; precipitation: number[]; weather_code: number[] };
  daily: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: number[];
  };
};

export async function fetchWeather(lat: number, lon: number): Promise<Weather> {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current:
      "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl,is_day",
    hourly: "temperature_2m,precipitation_probability,precipitation,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "Asia/Tokyo",
    wind_speed_unit: "ms",
    forecast_days: "7",
  });
  const d = await fetchJson<OpenMeteo>(`https://api.open-meteo.com/v1/forecast?${params}`);
  const nowIdx = Math.max(0, d.hourly.time.findIndex((t) => t >= d.current.time.slice(0, 13)));
  return {
    current: {
      time: d.current.time,
      temp: d.current.temperature_2m,
      feels: d.current.apparent_temperature,
      humidity: d.current.relative_humidity_2m,
      precip: d.current.precipitation,
      code: d.current.weather_code,
      windSpeed: d.current.wind_speed_10m,
      windDir: d.current.wind_direction_10m,
      pressure: d.current.pressure_msl,
      isDay: d.current.is_day === 1,
    },
    hourly: d.hourly.time.slice(nowIdx, nowIdx + 25).map((t, i) => ({
      time: t,
      temp: d.hourly.temperature_2m[nowIdx + i],
      pop: d.hourly.precipitation_probability[nowIdx + i] ?? 0,
      rain: d.hourly.precipitation[nowIdx + i] ?? 0,
      code: d.hourly.weather_code[nowIdx + i],
    })),
    daily: d.daily.time.map((t, i) => ({
      date: t,
      code: d.daily.weather_code[i],
      max: d.daily.temperature_2m_max[i],
      min: d.daily.temperature_2m_min[i],
      pop: d.daily.precipitation_probability_max[i],
    })),
  };
}

// WMO 天気コード → 表示
export function weatherInfo(code: number, isDay = true): { label: string; icon: string } {
  if (code === 0) return { label: "快晴", icon: isDay ? "☀️" : "🌙" };
  if (code === 1) return { label: "晴れ", icon: isDay ? "🌤️" : "🌙" };
  if (code === 2) return { label: "晴れ時々曇り", icon: "⛅" };
  if (code === 3) return { label: "曇り", icon: "☁️" };
  if (code === 45 || code === 48) return { label: "霧", icon: "🌫️" };
  if (code >= 51 && code <= 57) return { label: "霧雨", icon: "🌦️" };
  if (code >= 61 && code <= 67) return { label: code >= 65 ? "強い雨" : "雨", icon: "🌧️" };
  if (code >= 71 && code <= 77) return { label: "雪", icon: "🌨️" };
  if (code >= 80 && code <= 82) return { label: "にわか雨", icon: "🌦️" };
  if (code === 85 || code === 86) return { label: "にわか雪", icon: "🌨️" };
  if (code >= 95) return { label: "雷雨", icon: "⛈️" };
  return { label: "—", icon: "❔" };
}

const DIRS = ["北", "北北東", "北東", "東北東", "東", "東南東", "南東", "南南東", "南", "南南西", "南西", "西南西", "西", "西北西", "北西", "北北西"];
export const windDirLabel = (deg: number) => DIRS[Math.round(deg / 22.5) % 16];

// ---- 気象庁アメダス (10 分ごとの実測) ----

const AMEDAS = "https://www.jma.go.jp/bosai/amedas";
/** これより遠い観測所の値は「今の天気」として使わない [km] */
const MAX_KM = 30;

type Station = { lat: [number, number]; lon: [number, number]; kjName: string };
type Reading = [number | null, number] | undefined;
type Readings = Partial<Record<"temp" | "humidity" | "precipitation10m" | "precipitation1h" | "wind" | "windDirection", Reading>>;

export type Observed = {
  station: string;
  km: number;
  time: Date;
  temp: number;
  humidity: number | null;
  rain10m: number | null;
  rain1h: number | null;
  wind: number | null;
  /** 16 方位 (0 は静穏) */
  windDir: number | null;
};

let stations: Promise<Record<string, Station>> | null = null;

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = Math.PI / 180;
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  return Math.hypot(x, (lat2 - lat1) * rad) * 6371;
}

/** 現在地にいちばん近い、気温を測っている観測所の最新の値 */
export async function fetchObserved(lat: number, lon: number): Promise<Observed | null> {
  stations ??= fetchJson<Record<string, Station>>(`${AMEDAS}/const/amedastable.json`).catch((e) => {
    stations = null;
    throw e;
  });
  const res = await fetch(`${AMEDAS}/data/latest_time.txt`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const latest = (await res.text()).trim();
  const [table, map] = await Promise.all([
    stations,
    fetchJson<Record<string, Readings>>(`${AMEDAS}/data/map/${latest.slice(0, 19).replace(/\D/g, "")}.json`),
  ]);
  // 2 つ目の値は品質 (0 が正常)
  const ok = (r: Reading) => (r && r[1] === 0 ? r[0] : null);
  const near = Object.entries(map)
    .filter(([id, r]) => table[id] && ok(r.temp) !== null)
    .map(([id, r]) => {
      const s = table[id];
      return { s, r, km: distanceKm(lat, lon, s.lat[0] + s.lat[1] / 60, s.lon[0] + s.lon[1] / 60) };
    })
    .reduce<{ s: Station; r: Readings; km: number } | null>((a, b) => (!a || b.km < a.km ? b : a), null);
  if (!near || near.km > MAX_KM) return null;
  return {
    station: near.s.kjName,
    km: near.km,
    time: new Date(latest),
    temp: ok(near.r.temp)!,
    humidity: ok(near.r.humidity),
    rain10m: ok(near.r.precipitation10m),
    rain1h: ok(near.r.precipitation1h),
    wind: ok(near.r.wind),
    windDir: ok(near.r.windDirection),
  };
}

export const windDir16 = (n: number) => (n === 0 ? "静穏" : DIRS[n % 16]);
