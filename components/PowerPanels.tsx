"use client";

import { useState } from "react";
import { useNow } from "@/lib/hooks";
import { addDays, AREAS, cheapestWindow, fixedOutdated, fixedRate, jst, levelInfo, slotTime, usePrices, type PriceDay } from "@/lib/price";

const yen = (v: number) => v.toFixed(1);
type Prices = ReturnType<typeof usePrices>;

/** 今の 1kWh あたりの料金と、これから安い時間 */
function PriceNow({ prices, now }: { prices: Prices; now: Date }) {
  const { date, slot } = jst(now);
  const today = prices.days.find((d) => d.date === date);
  const fixed = fixedRate(prices.area);
  const total = today?.total[slot];
  const next = slot < 47 ? today?.total[slot + 1] : prices.days.find((d) => d.date > date)?.total[0];
  const level = levelInfo(today?.level[slot] ?? 0);
  const best = cheapestWindow(prices.days, now);
  const diff = total !== undefined && next !== undefined ? next - total : 0;
  return (
    <section className="panel pw-now">
      <header className="panel-head">
        <h2>今の電気料金</h2>
        <span className="panel-sub">{slotTime(slot)}〜{slotTime((slot + 1) % 48)}</span>
      </header>
      <div className="panel-body">
        {total === undefined ? (
          <p className="pw-none">{prices.error ? "料金を取得できません" : "読み込み中…"}</p>
        ) : (
          <>
            <div className="pw-hero">
              <b>{yen(total)}</b>
              <span>円/kWh</span>
              <em className={`pw-level ${level.tone}`}>{level.label}</em>
            </div>
            <dl className="pw-facts">
              <div>
                <dt>内訳</dt>
                <dd>
                  <i className="pw-key var" />変動 {yen(total - fixed)}
                  <i className="pw-key fix" />固定 {yen(fixed)}
                </dd>
              </div>
              {next !== undefined && (
                <div>
                  <dt>次の30分</dt>
                  <dd>
                    {yen(next)} 円 {Math.abs(diff) < 0.05 ? "→ 同じ" : diff > 0 ? `↑ ${yen(diff)} 円高い` : `↓ ${yen(-diff)} 円安い`}
                  </dd>
                </div>
              )}
            </dl>
            {best && (
              <div className="pw-best">
                <span>これから安い3時間</span>
                <b>
                  {best.date === date ? "今日" : "明日"} {slotTime(best.from)}〜{slotTime(best.to)}
                </b>
                <span>平均 {yen(best.average)} 円</span>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function DayChart({ day, label, max, fixed, current }: { day: PriceDay; label: string; max: number; fixed: number; current: number | null }) {
  const [picked, setPicked] = useState<number | null>(null);
  const low = day.total.indexOf(Math.min(...day.total));
  const high = day.total.indexOf(Math.max(...day.total));
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setPicked(Math.min(47, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * 48))));
  };
  const key = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setPicked((p) => Math.min(47, Math.max(0, (p ?? current ?? 0) + step)));
  };
  const ticks = [0, max / 2, max];
  return (
    <div className="pw-day">
      <div className="pw-day-head">
        <h3>{label}</h3>
        <span role="status">
          {picked === null ? (
            <>
              最安 <b>{yen(day.total[low])}</b> 円（{slotTime(low)}）　最高 <b>{yen(day.total[high])}</b> 円（{slotTime(high)}）
            </>
          ) : (
            <>
              {slotTime(picked)}〜 <b>{yen(day.total[picked])} 円</b>（変動 {yen(day.total[picked] - fixed)}）
            </>
          )}
        </span>
      </div>
      <div className="pw-plot">
        {ticks.map((t) => (
          <span key={t} className="pw-tick" style={{ bottom: `${(t / max) * 100}%` }}>
            <i>{t}</i>
          </span>
        ))}
        <div
          className="pw-bars"
          tabIndex={0}
          role="img"
          aria-label={`${label}の30分ごとの電気料金。最安 ${slotTime(low)} ${yen(day.total[low])}円、最高 ${slotTime(high)} ${yen(day.total[high])}円。左右キーで値を読む`}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setPicked(null)}
          onKeyDown={key}
          onBlur={() => setPicked(null)}
        >
          {day.total.map((v, i) => (
            <span
              key={i}
              className={`pw-bar ${current !== null && i < current ? "past" : ""} ${i === current ? "now" : ""} ${i === picked ? "picked" : ""}`}
            >
              <i className="var" style={{ height: `${((v - fixed) / max) * 100}%` }} />
              <i className="fix" style={{ height: `${(fixed / max) * 100}%` }} />
            </span>
          ))}
        </div>
        {current !== null && (
          <span className="pw-mark" style={{ left: `${((current + 0.5) / 48) * 100}%` }}>
            今
          </span>
        )}
      </div>
      <div className="pw-hours">
        {[0, 6, 12, 18, 24].map((h) => (
          <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
            {h}時
          </span>
        ))}
      </div>
    </div>
  );
}

function PriceTable({ days, today }: { days: PriceDay[]; today: string }) {
  return (
    <table className="pw-table">
      <thead>
        <tr>
          <th>時刻</th>
          {days.map((d) => (
            <th key={d.date}>{d.date === today ? "今日" : "明日"}（円/kWh）</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: 48 }, (_, i) => (
          <tr key={i}>
            <th>{slotTime(i)}</th>
            {days.map((d) => (
              <td key={d.date}>{d.total[i].toFixed(2)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PriceGraph({ prices, now }: { prices: Prices; now: Date }) {
  const [table, setTable] = useState(false);
  const { date, slot } = jst(now);
  const days = prices.days.filter((d) => d.date >= date);
  const fixed = fixedRate(prices.area);
  const top = Math.max(40, ...days.flatMap((d) => d.total));
  const max = Math.ceil((top * 1.08) / 20) * 20;
  return (
    <section className="panel pw-graph">
      <header className="panel-head">
        <h2>時間ごとの電気料金</h2>
        <span className="panel-sub pw-legend">
          <i className="pw-key var" />時間で変わる分
          <i className="pw-key fix" />固定の分
        </span>
        <span className="panel-status">
          {prices.error && <span className="err">更新に失敗</span>}
          <select value={prices.area} onChange={(e) => prices.setArea(e.target.value)} aria-label="電力エリア">
            {Object.entries(AREAS).map(([id, a]) => (
              <option key={id} value={id}>
                {a.name}エリア
              </option>
            ))}
          </select>
          <button className="nav-btn" aria-pressed={table} onClick={() => setTable(!table)}>
            {table ? "グラフ" : "表"}
          </button>
        </span>
      </header>
      <div className="panel-body">
        {!days.length ? (
          <p className="pw-none">{prices.error ? "料金を取得できません" : "読み込み中…"}</p>
        ) : table ? (
          <PriceTable days={days} today={date} />
        ) : (
          <div className="pw-days">
            {days.map((d) => (
              <DayChart key={d.date} day={d} label={d.date === date ? "今日" : "明日"} max={max} fixed={fixed} current={d.date === date ? slot : null} />
            ))}
            {!days.some((d) => d.date === addDays(date, 1)) && <p className="pw-day pw-none">明日の料金はまだ発表されていません</p>}
          </div>
        )}
        <p className="pw-foot">
          円/kWh・税込み。Looopでんき スマートタイムONE（電灯）。月ごとの基本料金と国の値引きは含みません。
          {fixedOutdated(now) && <b>固定の分の単価が古い可能性があります。</b>}
        </p>
      </div>
    </section>
  );
}

export function usePower() {
  const prices = usePrices();
  const now = useNow(5000);
  if (!now) return { nowPanel: <section className="panel pw-now" />, graph: <section className="panel pw-graph" /> };
  return { nowPanel: <PriceNow prices={prices} now={now} />, graph: <PriceGraph prices={prices} now={now} /> };
}
