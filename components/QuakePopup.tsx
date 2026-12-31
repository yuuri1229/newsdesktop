"use client";

import { useEffect } from "react";
import { Icon } from "./Icon";
import { depthLabel, QuakeMap } from "./QuakeMap";
import type { Place } from "@/lib/hooks";
import { localScale, scaleClass, scaleLabel, TSUNAMI, type Quake, type Tsunami } from "@/lib/quake";

const POPUP_MS = 30_000;
const LEGEND = [70, 60, 55, 50, 45, 40, 30, 20, 10];

export const hm = (d: Date) => d.toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "numeric", minute: "2-digit" });

export function LocalScale({ quake, place }: { quake: Quake; place: Place }) {
  const local = localScale(quake, place);
  return (
    <p className="dz-local">
      <Icon name="location_on" size={20} />
      現在地の震度
      {local ? (
        <>
          <b className={`dz-scale ${scaleClass(local.scale)}`}>{scaleLabel(local.scale)}</b>
          <small>{local.area}</small>
        </>
      ) : (
        <small>{quake.preliminary ? "3以上の情報なし" : "観測なし"}</small>
      )}
    </p>
  );
}

export function TsunamiNotice({ tsunami }: { tsunami: Tsunami }) {
  const { label, action } = TSUNAMI[tsunami.grade];
  return (
    <div className={`dz-verdict ${tsunami.grade === "Watch" ? "dz-warn" : "dz-crit"}`}>
      <Icon name="tsunami" size={30} />
      <div>
        <b>{label}</b>
        <small>{action}</small>
        <small>
          {tsunami.areas.slice(0, 3).join("、")}
          {tsunami.areas.length > 3 && ` ほか${tsunami.areas.length - 3}地域`}
        </small>
      </div>
    </div>
  );
}

/** 地震発生時に震源と各地の震度を日本地図で示す。津波の発表中は自動で閉じない。 */
export function QuakePopup({
  quake,
  tsunami,
  place,
  onClose,
}: {
  quake: Quake;
  tsunami: Tsunami | null;
  place: Place;
  onClose: (byHand: boolean) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose(true);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const h = quake.hypocenter;
  const test = quake.key === "test";

  return (
    <div className="qp-back" onClick={(e) => e.target === e.currentTarget && onClose(true)}>
      <section className="qp" role="alertdialog" aria-label="地震情報">
        <header>
          <Icon name="earthquake" size={26} />
          <h2>地震情報</h2>
          {test && <span className="dz-test">テスト表示・架空の地震</span>}
          <button className="nav-btn" onClick={() => onClose(true)}>
            <Icon name="close" size={18} /> 閉じる
          </button>
        </header>
        <div className="qp-body">
          <div className="qp-map">
            <QuakeMap quake={quake} place={place} />
            <div className="qp-legend">
              震度
              {LEGEND.filter((s) => s <= Math.max(quake.maxScale, 30)).map((s) => (
                <b key={s} className={`dz-scale ${scaleClass(s)}`}>
                  {scaleLabel(s)}
                </b>
              ))}
            </div>
          </div>
          <div className="qp-info">
            <p className={`dz-max ${scaleClass(quake.maxScale)}`}>
              最大震度<b>{scaleLabel(quake.maxScale)}</b>
            </p>
            <LocalScale quake={quake} place={place} />
            <dl>
              <dt><Icon name="my_location" />震源</dt>
              <dd>{h?.name ?? "調査中"}</dd>
              <dt><Icon name="monitoring" />規模</dt>
              <dd>{h?.magnitude != null ? `M${h.magnitude.toFixed(1)}` : "調査中"}</dd>
              <dt><Icon name="vertical_align_bottom" />深さ</dt>
              <dd>{depthLabel(quake).slice(3)}</dd>
              <dt><Icon name="schedule" />発生</dt>
              <dd>{hm(quake.time)}</dd>
            </dl>
            {tsunami && !test ? <TsunamiNotice tsunami={tsunami} /> : <p className="qp-tsunami"><Icon name="tsunami" />{tsunamiNote(quake)}</p>}
            <p className="dz-src">
              出典: 気象庁（P2P地震情報から取得し、加工して表示）
              <br />
              地図: 国土地理院「地球地図日本」を加工
            </p>
          </div>
        </div>
        {(!tsunami || test) && (
          <div className="alert-timer" key={`${quake.key}${!!h}`} style={{ animationDuration: `${POPUP_MS}ms` }} onAnimationEnd={() => onClose(false)} />
        )}
      </section>
    </div>
  );
}

export function tsunamiNote(q: Quake): string {
  switch (q.tsunami) {
    case "None":
      return "津波の心配なし";
    case "NonEffective":
      return "若干の海面変動（被害の心配なし）";
    case "Watch":
    case "Warning":
      return "津波の発表あり";
    default:
      return "津波は調査中";
  }
}
