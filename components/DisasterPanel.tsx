"use client";

import { Icon } from "./Icon";
import { Panel } from "./Panel";
import { hm, LocalScale, tsunamiNote, TsunamiNotice } from "./QuakePopup";
import { depthLabel } from "./QuakeMap";
import type { Place, Polled } from "@/lib/hooks";
import { prefScales, scaleClass, scaleLabel, type Quake, type QuakeData } from "@/lib/quake";
import { LEVELS, type Warnings } from "@/lib/warnings";

/** 発生からこの時間内の、震度 3 以上の地震は大きく表示する */
const FOCUS_MS = 3600_000;
/** 最後に取得できてからこの時間がたったら、古い内容を「発表なし」と見せない */
const STALE_MS = 5 * 60_000;

function ago(d: Date): string {
  const min = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60_000));
  return min < 60 ? `${min}分前` : min < 1440 ? `${Math.floor(min / 60)}時間前` : `${Math.floor(min / 1440)}日前`;
}

const lost = (p: Polled<unknown>) => !!p.error && (!p.updatedAt || Date.now() - p.updatedAt.getTime() > STALE_MS);

export function DisasterPanel({
  quakes,
  warnings,
  place,
  onShowMap,
}: {
  quakes: Polled<QuakeData>;
  warnings: Polled<Warnings>;
  place: Place;
  onShowMap: (key: string) => void;
}) {
  const quakeLost = lost(quakes);
  const warnLost = lost(warnings);
  const tsunami = quakeLost ? null : (quakes.data?.tsunami ?? null);
  const items = warnLost ? [] : (warnings.data?.items ?? []);
  const top = items[0];
  const latest = quakes.data?.quakes[0];
  const focus = latest && latest.maxScale >= 30 && Date.now() - latest.time.getTime() < FOCUS_MS ? latest : null;
  // 地震の直後、津波の有無がまだ発表されていないときは「発表なし」と見せない
  const pending = !tsunami && focus && !["None", "NonEffective"].includes(focus.tsunami) ? tsunamiNote(focus) : null;
  const loading = !quakes.data || !warnings.data;
  const refresh = () => {
    quakes.refresh();
    warnings.refresh();
  };

  let verdict;
  if (tsunami) verdict = <TsunamiNotice tsunami={tsunami} />;
  else if (top && top.level !== "advisory")
    verdict = <Verdict tone={LEVELS[top.level].tone} icon="warning" title={top.name} note={`${warnings.data!.area}に発表中`} />;
  else if (pending) verdict = <Verdict tone="dz-warn" icon="tsunami" title={pending} note="海の近くにいる人は、次の発表まで海岸から離れてください" />;
  else if (quakeLost || warnLost)
    verdict = <Verdict tone="" icon="help" title="取得できません" note="テレビやスマホで確認してください" />;
  else if (loading) verdict = <Verdict tone="" icon="help" title="確認中" note="情報を読み込んでいます" />;
  else if (top) verdict = <Verdict tone="dz-warn" icon="warning" title={top.name} note={`${warnings.data!.area}に発表中`} />;
  else verdict = <Verdict tone="dz-good" icon="check_circle" title="発表なし" note="警報・津波は出ていません" />;

  return (
    <Panel
      title="防災"
      className={`disaster ${tsunami || (top && top.level !== "advisory") ? "dz-alerting" : ""}`}
      updatedAt={quakes.updatedAt}
      error={quakes.error ?? warnings.error}
      loading={quakes.loading || warnings.loading}
      onRefresh={refresh}
    >
      {verdict}
      {focus && <Focus quake={focus} place={place} onShowMap={onShowMap} />}
      <Row icon="warning" label="警報・注意報" side={warnings.data?.area ?? ""}>
        {warnLost ? "取得できません" : !warnings.data ? "確認中" : items.length ? items.map((x) => x.name).join("、") : "なし"}
      </Row>
      {!tsunami && (
        <Row icon="tsunami" label="津波" side="全国">
          {quakeLost ? "取得できません" : !quakes.data ? "確認中" : (pending ?? "なし")}
        </Row>
      )}
      <h3 className="dz-head">
        <Icon name="earthquake" /> 最近の地震 <small>押すと地図</small>
      </h3>
      {quakeLost || !quakes.data ? (
        <p className="dz-src">{quakeLost ? "取得できません" : "確認中"}</p>
      ) : (
        <ul className="dz-quakes">
          {quakes.data.quakes.slice(0, 15).map((q) => (
            <li key={q.key + (q.hypocenter?.name ?? "")}>
              <button onClick={() => onShowMap(q.key)}>
                <b className={`dz-scale ${scaleClass(q.maxScale)}`}>{scaleLabel(q.maxScale)}</b>
                <span>{q.hypocenter?.name ?? "震源は調査中"}</span>
                <span>{q.hypocenter?.magnitude != null && `M${q.hypocenter.magnitude.toFixed(1)}`}</span>
                <small>{ago(q.time)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="dz-src">出典: 気象庁・P2P地震情報（加工して表示）</p>
    </Panel>
  );
}

function Verdict({ tone, icon, title, note }: { tone: string; icon: "warning" | "check_circle" | "help" | "tsunami"; title: string; note: string }) {
  return (
    <div className={`dz-verdict ${tone}`}>
      <Icon name={icon} size={28} />
      <div>
        <b>{title}</b>
        <small>{note}</small>
      </div>
    </div>
  );
}

function Row({ icon, label, side, children }: { icon: "warning" | "tsunami"; label: string; side: string; children: React.ReactNode }) {
  return (
    <div className="dz-row">
      <span className="muted">
        <Icon name={icon} /> {label}
      </span>
      <span>{children}</span>
      <small>{side}</small>
    </div>
  );
}

function Focus({ quake, place, onShowMap }: { quake: Quake; place: Place; onShowMap: (key: string) => void }) {
  const h = quake.hypocenter;
  const byScale = new Map<number, string[]>();
  for (const [pref, s] of prefScales(quake)) byScale.set(s, [...(byScale.get(s) ?? []), pref]);
  return (
    <>
      <div className="dz-focus">
        <p className={`dz-max ${scaleClass(quake.maxScale)}`}>
          最大震度<b>{scaleLabel(quake.maxScale)}</b>
        </p>
        <div>
          <h3>{h ? `${h.name}で地震` : "地震（震源は調査中）"}</h3>
          <p>
            規模 <b>{h?.magnitude != null ? `M${h.magnitude.toFixed(1)}` : "調査中"}</b>　深さ <b>{depthLabel(quake).slice(3)}</b>
          </p>
          <p>
            {hm(quake.time)} 発生（{ago(quake.time)}）
          </p>
        </div>
        <button className="nav-btn" onClick={() => onShowMap(quake.key)}>
          地図
        </button>
      </div>
      <LocalScale quake={quake} place={place} />
      <ul className="dz-areas">
        {[...byScale]
          .sort((a, b) => b[0] - a[0])
          .slice(0, 3)
          .map(([s, prefs]) => (
            <li key={s}>
              <b className={`dz-scale ${scaleClass(s)}`}>{scaleLabel(s)}</b>
              {prefs.slice(0, 4).join("、")}
              {prefs.length > 4 && ` ほか${prefs.length - 4}県`}
            </li>
          ))}
      </ul>
    </>
  );
}
