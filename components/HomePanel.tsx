"use client";

import { useState } from "react";
import { HOME_URL, homeMessage, useHome, type HomeAction, type HomeDevice } from "@/lib/home";
import { Icon } from "./Icon";

function Row({ d, busy, failed, send }: { d: HomeDevice; busy: boolean; failed?: string; send: (a: HomeAction) => void }) {
  const [dragging, setDragging] = useState<number | null>(null);
  const problem = failed ?? d.problem;
  const unusable = busy || d.problem === "cloud";
  const state = busy ? "送信中…" : problem ? homeMessage(problem) : d.ir ? "リモコン" : d.on == null ? "不明" : d.on ? "オン" : "オフ";
  const commit = () => {
    if (dragging !== null && dragging !== d.brightness) send({ action: "brightness", value: dragging });
    setDragging(null);
  };
  return (
    <li className={d.on && !d.problem ? "hm-on" : ""}>
      <Icon name={d.kind === "light" ? "lightbulb" : "power"} size={34} />
      <span className="hm-name" title={d.name}>
        {d.name}
      </span>
      <span className={`hm-state ${problem && !busy ? "err" : ""}`} role="status">
        {state}
      </span>
      {d.ir ? (
        // 今の状態が分からないので、切り替えではなく 2 つのボタンにする
        <span className="hm-two">
          <button disabled={unusable} onClick={() => send({ action: "on" })} aria-label={`${d.name}をつける`}>
            つける
          </button>
          <button disabled={unusable} onClick={() => send({ action: "off" })} aria-label={`${d.name}を消す`}>
            消す
          </button>
        </span>
      ) : d.canOn && d.on !== null ? (
        <button
          className="hm-switch"
          role="switch"
          aria-checked={d.on}
          aria-label={d.name}
          disabled={unusable}
          onClick={() => send({ action: d.on ? "off" : "on" })}
        />
      ) : (
        <span className="hm-two">
          {d.canOn && (
            <button disabled={unusable} onClick={() => send({ action: "on" })} aria-label={`${d.name}を入れる`}>
              入
            </button>
          )}
          <button disabled={unusable || d.on === false} onClick={() => send({ action: "off" })} aria-label={`${d.name}を切る`}>
            切
          </button>
        </span>
      )}
      {d.on && d.brightness !== null && (
        <label className="hm-dim">
          明るさ
          <input
            type="range"
            min={1}
            max={100}
            value={dragging ?? d.brightness}
            disabled={unusable}
            aria-label={`${d.name}の明るさ`}
            onChange={(e) => setDragging(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
          />
          <b>{dragging ?? d.brightness}%</b>
        </label>
      )}
    </li>
  );
}

/** SwitchBot の照明とプラグの操作。合言葉を登録した端末だけで使える。 */
export function HomePanel() {
  const { key, devices, problem, busy, failed, send, askKey } = useHome();
  if (!HOME_URL) return null;
  const on = devices?.filter((d) => d.on && !d.problem).length ?? 0;
  return (
    <section className="panel home">
      <header className="panel-head">
        <h2>家電</h2>
        <span className="panel-sub">{devices?.length ? `${on} 台がオン` : ""}</span>
        <span className="panel-status">
          {problem && <span className="err">{homeMessage(problem)}</span>}
          <button className="nav-btn" onClick={askKey}>
            {key ? "合言葉" : "合言葉を入力"}
          </button>
        </span>
      </header>
      <div className="panel-body">
        {!key ? (
          <p className="hm-note">この端末で操作するには、右上の「合言葉を入力」を押してください</p>
        ) : !devices ? (
          <p className="hm-note">{problem ? "家電の一覧を取得できません" : "読み込み中…"}</p>
        ) : !devices.length ? (
          <p className="hm-note">操作できる照明・プラグがありません</p>
        ) : (
          <ul className="hm-list">
            {devices.map((d) => (
              <Row key={d.id} d={d} busy={!!busy[d.id]} failed={failed[d.id]} send={(a) => send(d.id, a)} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
