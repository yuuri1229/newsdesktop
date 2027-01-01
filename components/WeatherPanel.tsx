"use client";

import { useCallback, useState } from "react";
import { useWidth } from "@/components/speed/charts";
import { usePolling, type Place } from "@/lib/hooks";
import { fetchObserved, fetchWeather, weatherInfo, windDir16, windDirLabel, type Weather } from "@/lib/weather";

const WD = ["日", "月", "火", "水", "木", "金", "土"];
const hour = (t: string) => Number(t.slice(11, 13));

/** これから 24 時間の気温 (線) と降水確率 (棒)。時間軸は共通 */
function DayAhead({ hours }: { hours: Weather["hourly"] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<number | null>(null);
  const L = 36;
  const [TOP, TH, GAP, PH] = [40, 62, 14, 34];
  const H = TOP + TH + GAP + PH + 16;
  const temps = hours.map((h) => h.temp);
  const lo = Math.floor(Math.min(...temps) - 1);
  const hi = Math.ceil(Math.max(...temps) + 1);
  const step = (width - L - 14) / (hours.length - 1);
  const x = (i: number) => L + i * step;
  const y = (t: number) => TOP + TH - ((t - lo) / (hi - lo)) * TH;
  const base = TOP + TH + GAP + PH;
  const at = picked === null ? null : hours[picked];
  const maxAt = temps.indexOf(Math.max(...temps));
  const minAt = temps.indexOf(Math.min(...temps));
  const move = (e: React.PointerEvent) =>
    setPicked(Math.min(hours.length - 1, Math.max(0, Math.round((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / step))));
  const key = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    setPicked((p) => Math.min(hours.length - 1, Math.max(0, (p ?? 0) + d)));
  };
  return (
    <div className="wx-ahead">
      <p role="status">
        {at ? (
          <>
            <b>{hour(at.time)}時</b> {weatherInfo(at.code).label}　<i className="wx-key temp" />{at.temp.toFixed(1)}℃　<i className="wx-key pop" />{at.pop}%（{at.rain.toFixed(1)} mm）
          </>
        ) : (
          <>
            <b>これから24時間</b>　<i className="wx-key temp" />気温　<i className="wx-key pop" />降水確率
          </>
        )}
      </p>
      <div
        ref={ref}
        tabIndex={0}
        role="img"
        aria-label={`これから24時間の予報。最高 ${Math.round(temps[maxAt])}度、最低 ${Math.round(temps[minAt])}度、降水確率は最大 ${Math.max(...hours.map((h) => h.pop))}%。左右キーで値を読む`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setPicked(null)}
        onKeyDown={key}
        onBlur={() => setPicked(null)}
      >
        {width > 0 && (
          <svg width={width} height={H} aria-hidden="true">
            {[lo, hi].map((t) => (
              <g key={t}>
                <line className="chart-grid" x1={L} x2={width - 8} y1={y(t)} y2={y(t)} />
                <text className="chart-tick" x={L - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}°</text>
              </g>
            ))}
            <line className="chart-grid" x1={L} x2={width - 8} y1={base - PH} y2={base - PH} />
            <text className="chart-tick" x={L - 6} y={base - PH} dy="0.32em" textAnchor="end">100%</text>
            <line className="chart-axis" x1={L} x2={width - 8} y1={base} y2={base} />
            {hours.map((h, i) => (
              <g key={h.time}>
                {i % 3 === 0 && (
                  <>
                    <text x={x(i)} y={15} textAnchor="middle" fontSize={17}>{weatherInfo(h.code, hour(h.time) >= 6 && hour(h.time) < 18).icon}</text>
                    <text className="chart-tick" x={x(i)} y={H - 3} textAnchor="middle">{i === 0 ? "今" : `${hour(h.time)}時`}</text>
                  </>
                )}
                {h.pop > 0 && <rect x={x(i) - step * 0.36} width={step * 0.72} y={base - (h.pop / 100) * PH} height={(h.pop / 100) * PH} rx={2} fill="var(--series-1)" />}
              </g>
            ))}
            <polyline points={temps.map((t, i) => `${x(i).toFixed(1)},${y(t).toFixed(1)}`).join(" ")} fill="none" stroke="var(--series-2)" strokeWidth={2.5} strokeLinejoin="round" />
            {[...new Set([maxAt, minAt])].map((i) => (
              <g key={i}>
                <circle className="chart-dot" cx={x(i)} cy={y(temps[i])} r={4} fill="var(--series-2)" />
                <text className="wx-mark" x={Math.max(L + 12, Math.min(width - 22, x(i)))} y={y(temps[i]) - 9} textAnchor="middle">{Math.round(temps[i])}°</text>
              </g>
            ))}
            {picked !== null && (
              <>
                <line className="chart-cross" x1={x(picked)} x2={x(picked)} y1={TOP - 10} y2={base} />
                <circle className="chart-dot" cx={x(picked)} cy={y(temps[picked])} r={4.5} fill="var(--series-2)" />
              </>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

/** 週間予報。縦の帯が最低〜最高気温 */
function Week({ days }: { days: Weather["daily"] }) {
  const lo = Math.min(...days.map((d) => d.min));
  const span = Math.max(...days.map((d) => d.max)) - lo || 1;
  return (
    <ol className="wx-week" aria-label="週間予報">
      {days.map((d, i) => {
        const wd = WD[new Date(`${d.date}T12:00:00Z`).getUTCDay()];
        return (
          <li key={d.date}>
            <span className={wd === "日" ? "sun" : wd === "土" ? "sat" : ""}>{i === 0 ? "今日" : `${Number(d.date.slice(8))}(${wd})`}</span>
            <span className="wx-sm" title={weatherInfo(d.code).label}>{weatherInfo(d.code).icon}</span>
            <b>{Math.round(d.max)}°</b>
            <span className="wx-range" aria-hidden="true">
              <i style={{ bottom: `${((d.min - lo) / span) * 100}%`, top: `${100 - ((d.max - lo) / span) * 100}%` }} />
            </span>
            <span>{Math.round(d.min)}°</span>
            <small>☂ {d.pop ?? 0}%</small>
          </li>
        );
      })}
    </ol>
  );
}

export function WeatherPanel({ place }: { place: Place }) {
  const ready = place.status !== "locating";
  const forecast = useCallback(() => fetchWeather(place.lat, place.lon), [place.lat, place.lon]);
  const observed = useCallback(() => fetchObserved(place.lat, place.lon), [place.lat, place.lon]);
  const f = usePolling(ready ? forecast : null, 5 * 60_000);
  const o = usePolling(ready ? observed : null, 5 * 60_000);
  const c = f.data?.current;
  // 観測が 40 分より古ければ使わない
  const obs = o.data && Date.now() - o.data.time.getTime() < 40 * 60_000 ? o.data : null;
  const temp = obs?.temp ?? c?.temp;
  const info = c ? weatherInfo(c.code, c.isDay) : null;
  const humidity = obs?.humidity ?? c?.humidity;
  const wind = obs?.wind != null && obs.windDir != null ? `${windDir16(obs.windDir)} ${obs.wind.toFixed(1)}m/s` : c ? `${windDirLabel(c.windDir)} ${c.windSpeed.toFixed(1)}m/s` : "—";
  const rain = obs?.rain1h;
  return (
    <section className="panel wx">
      <header className="panel-head">
        <h2>天気</h2>
        <span className="panel-sub">
          {[place.pref, place.city].filter(Boolean).join(" ")}
          {place.status === "fallback" && "（位置情報オフ）"}
        </span>
        <span className="panel-status">
          {f.error && <span className="err">⚠ 予報を取得できません</span>}
          {obs && (
            <span>
              {obs.time.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" })} 観測（{obs.station}）
            </span>
          )}
        </span>
      </header>
      <div className="panel-body">
        {temp === undefined ? (
          <p className="pw-none">{f.error && o.error ? "天気を取得できません" : "読み込み中…"}</p>
        ) : (
          <>
            <div className="wx-now">
              {info && <span className="wx-icon" aria-hidden="true">{info.icon}</span>}
              <p className="wx-temp">
                <b>{temp.toFixed(1)}</b>℃
                {info && <small>{info.label}</small>}
              </p>
              <dl>
                {c && <div><dt>体感</dt><dd>{c.feels.toFixed(1)}℃</dd></div>}
                <div><dt>湿度</dt><dd>{humidity ?? "—"}%</dd></div>
                <div><dt>風</dt><dd>{wind}</dd></div>
                <div><dt>1時間の雨</dt><dd>{rain != null ? `${rain.toFixed(1)} mm` : c ? `${c.precip} mm` : "—"}</dd></div>
              </dl>
            </div>
            {f.data && f.data.hourly.length > 1 && <DayAhead hours={f.data.hourly} />}
            {f.data && <Week days={f.data.daily} />}
            <p className="pw-foot">今の値: 気象庁アメダス　予報: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0)</p>
          </>
        )}
      </div>
    </section>
  );
}
