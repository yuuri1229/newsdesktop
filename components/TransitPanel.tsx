"use client";

import { useCallback } from "react";
import { usePolling, type Place } from "@/lib/hooks";
import { BUSES, fetchStatus, nearRows, type LineStatus } from "@/lib/transit";

const KINDS = {
  ok: { icon: "✓", label: "平常" },
  delay: { icon: "▲", label: "遅れ" },
  stop: { icon: "✕", label: "見合わせ" },
};
/** 遅れの棒の右端 [分] */
const MAX_MIN = 60;

function State({ status, loading }: { status: LineStatus | undefined; loading: boolean }) {
  if (!status) return <span className="tr-state none">{loading ? "確認中" : "？ 不明"}</span>;
  const k = KINDS[status.kind];
  return (
    <span className={`tr-state ${status.kind}`}>
      <b>{k.icon}</b> {k.label}
      {status.minutes !== null && ` ${status.minutes}分`}
    </span>
  );
}

export function TransitPanel({ place }: { place: Place }) {
  const near = useCallback(() => nearRows(place.lat, place.lon), [place.lat, place.lon]);
  const lines = usePolling(place.status !== "locating" ? near : null, 60 * 60_000);
  const needed = lines.data?.some((l) => l.live) ?? false;
  const status = usePolling(needed ? fetchStatus : null, 60_000);
  // 取得に失敗し続けているときは、古い情報を「平常」と見せない
  const fresh = status.updatedAt && Date.now() - status.updatedAt.getTime() < 10 * 60_000 ? status.data : null;
  const of = (live: string | null) => (live ? fresh?.[live] : undefined);
  // 乱れている路線を先頭に出す
  const trouble = (live: string | null) => Number(of(live) !== undefined && of(live)!.kind !== "ok");
  const list = [...(lines.data ?? [])].sort((a, b) => trouble(b.live) - trouble(a.live));
  const live = list.filter((l) => l.live);
  const bad = live.filter((l) => of(l.live) && of(l.live)!.kind !== "ok").length;
  const good = live.filter((l) => of(l.live)?.kind === "ok").length;
  const rest = list.length - bad - good;
  return (
    <section className="panel tr">
      <header className="panel-head">
        <h2>電車・バス</h2>
        <span className="panel-sub">{place.status === "fallback" ? "位置情報オフ" : "現在地の近く"}</span>
        <span className="panel-status">
          {status.error && <span className="err">⚠ 更新に失敗</span>}
          {status.updatedAt && status.updatedAt.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" })}
        </span>
      </header>
      <div className="panel-body">
        {!list.length ? (
          <p className="pw-none">{lines.error ? "路線を読み込めません" : lines.data ? "近くに駅がありません" : "読み込み中…"}</p>
        ) : (
          <>
            {live.length > 0 && (
              <div className="tr-sum">
                <div aria-hidden="true">
                  {bad > 0 && <i className="bad" style={{ flex: bad }} />}
                  {good > 0 && <i className="good" style={{ flex: good }} />}
                  {rest > 0 && <i style={{ flex: rest }} />}
                </div>
                <p>
                  {bad > 0 && <span><i className="bad" />乱れ <b>{bad}</b></span>}
                  {good > 0 && <span><i className="good" />平常 <b>{good}</b></span>}
                  {rest > 0 && <span><i />公式で確認 <b>{rest}</b></span>}
                </p>
              </div>
            )}
            <ul className="tr-list">
              {list.map((l) => {
                const s = of(l.live);
                return (
                  <li key={l.id}>
                    <span className="tr-line">
                      <b>{l.live ? l.lines[0] : l.operator}</b> <small>{l.live ? l.operator : l.lines.join("・")}</small>
                    </span>
                    <span className="tr-near">
                      {l.station}駅 {l.km < 1 ? `${Math.round(l.km * 100) * 10} m` : `${l.km.toFixed(1)} km`}
                    </span>
                    {l.live ? (
                      <State status={s} loading={!status.updatedAt && !status.error} />
                    ) : (
                      <a className="tr-link" href={l.url} target="_blank" rel="noreferrer" aria-label={`${l.operator}の運行情報を公式ページで見る`}>
                        遅れを見る ↗
                      </a>
                    )}
                    {s && s.kind !== "ok" && (
                      <div className="tr-detail">
                        {s.minutes !== null && (
                          <span className="tr-bar" aria-hidden="true">
                            <i style={{ width: `${Math.min(100, (s.minutes / MAX_MIN) * 100)}%` }} />
                          </span>
                        )}
                        {s.text}
                      </div>
                    )}
                  </li>
                );
              })}
              {BUSES.map((b) => (
                <li key={b.name}>
                  <span className="tr-line">
                    <b>{b.name}</b>
                  </span>
                  <span className="tr-near">{b.note}</span>
                  <a className="tr-link" href={b.url} target="_blank" rel="noreferrer" aria-label={`${b.name}の運行状況を公式ページで見る`}>
                    遅れを見る ↗
                  </a>
                </li>
              ))}
            </ul>
            <p className="pw-foot">
              遅れを自動で出せるのは都営だけです（15分以上）。他社は公式ページを開きます。正確さは保証されません。データ:{" "}
              <a href="https://www.odpt.org/" target="_blank" rel="noreferrer">公共交通オープンデータセンター</a>・東京都交通局 (CC BY 4.0)、国土数値情報（鉄道）を加工 (CC BY 4.0)
            </p>
          </>
        )}
      </div>
    </section>
  );
}
