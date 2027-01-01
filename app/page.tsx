"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { AlertControl, AlertPopups, notify } from "@/components/BreakingAlerts";
import { unlockAudio, useAlertSettings, useBreakingDetector, type Alert } from "@/lib/alerts";
import { Clock } from "@/components/Clock";
import { HomePanel } from "@/components/HomePanel";
import { Icon } from "@/components/Icon";
import { usePower } from "@/components/PowerPanels";
import { LogoutMenu } from "@/components/Login";
import { Ticker } from "@/components/Ticker";
import { TransitPanel } from "@/components/TransitPanel";
import { WeatherPanel } from "@/components/WeatherPanel";
import { usePlace, usePolling } from "@/lib/hooks";
import { sampleQuake, scaleLabel, TSUNAMI, useQuakePopup, useQuakes } from "@/lib/quake";
import { loadDomestic, loadTop, loadWorld } from "@/lib/rss";
import { ROUTER_URL } from "@/lib/router";
import { fmtValue, useLatestSpeed } from "@/lib/speedtest";

// 地図のデータが大きいので別ファイルに分け、地震のときに待たせないよう起動後に読み込んでおく
const importPopup = () => import("@/components/QuakePopup").then((m) => m.QuakePopup);
const QuakePopup = dynamic(importPopup, { ssr: false });

const NEWS_INTERVAL = (Number(process.env.NEXT_PUBLIC_POLL_SECONDS) || 120) * 1000;

export default function Home() {
  const place = usePlace();
  const power = usePower();
  const domestic = usePolling(loadDomestic, NEWS_INTERVAL);
  const world = usePolling(loadWorld, NEWS_INTERVAL);
  const top = usePolling(loadTop, NEWS_INTERVAL);
  const speed = useLatestSpeed();

  const tickerItems = useMemo(
    () =>
      [...(top.data?.data ?? []), ...(domestic.data?.data ?? []), ...(world.data?.data ?? [])]
        .filter((it, i, arr) => arr.findIndex((x) => x.title === it.title) === i)
        .sort(
        (a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0),
      ),
    [top.data, domestic.data, world.data],
  );

  // ---- 速報通知 ----
  const [alertSettings, updateAlertSettings] = useAlertSettings();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const pushAlerts = (fresh: Alert[]) => {
    if (alertSettings.popup) setAlerts((prev) => [...fresh, ...prev].slice(0, 20));
    notify(fresh, alertSettings);
  };
  useBreakingDetector(
    [
      { category: "主要", items: top.data?.data, all: true },
      { category: "国内", items: domestic.data?.data },
      { category: "国際", items: world.data?.data },
    ],
    pushAlerts,
  );
  const testAlert = async () => {
    await unlockAudio();
    pushAlerts([
      {
        id: `test-${Date.now()}`,
        kind: "速報",
        category: "テスト",
        title: "【テスト】速報通知のテストです。新しい速報が入るとこのように表示されます",
        link: "#",
        date: new Date(),
        source: "News Desktop",
      },
    ]);
  };

  // ---- 地震の地図 ----
  const quakes = useQuakes();
  const [testing, setTesting] = useState(false);
  const popup = useQuakePopup(
    quakes.data,
    { enabled: alertSettings.popup, minScale: alertSettings.quakeMin },
    (q, tsunami) =>
      notify(
        [
          {
            id: `quake-${q.key}`,
            kind: "速報",
            category: "地震",
            title: `${tsunami ? `${TSUNAMI[tsunami.grade].label} ` : ""}${q.hypocenter?.name ?? "震源は調査中"} 最大震度${scaleLabel(q.maxScale)}`,
            link: "https://www.jma.go.jp/bosai/map.html#contents=earthquake_map",
            date: q.time,
            source: "気象庁",
          },
        ],
        alertSettings,
      ),
  );
  useEffect(() => {
    importPopup().catch(() => {});
  }, []);
  const sample = useMemo(() => (testing ? sampleQuake(place) : null), [testing, place]);
  // 本物の地震を優先する
  const shown = popup.quake ?? sample;

  return (
    <div className="app">
      <header className="topbar">
        <h1>
          <span className="logo">◆</span> News Desktop
        </h1>
        <span className="live">
          <span className="dot" /> LIVE
        </span>
        <span className="topbar-loc">
          <Icon name="location_on" size={16} className={place.status === "gps" ? "loc-on" : ""} />
          {[place.pref, place.city].filter(Boolean).join(" ")}
          {place.status === "locating" && " 位置情報を取得中…"}
        </span>
        {ROUTER_URL && (
          <Link href="/router/" className="nav-btn" title="自宅の Wi-Fi の状態と接続端末">
            <Icon name="wifi" size={16} /> Wi-Fi
          </Link>
        )}
        <Link href="/speedtest/" className="nav-btn" title="回線スピードテストのページを開く">
          <Icon name="speed" size={16} /> スピードテスト
          {speed?.down != null && <span className="nav-btn-val">↓{fmtValue(speed.down, "Mbps")} Mbps</span>}
        </Link>
        <AlertControl settings={alertSettings} update={updateAlertSettings} onTest={testAlert} onTestQuake={() => setTesting(true)} />
        <LogoutMenu />
        <button
          className="fs-btn"
          onClick={() =>
            document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
          }
        >
          ⛶ 全画面
        </button>
      </header>

      <main className="grid">
        <div className="col col-left">
          <Clock />
          {power.nowPanel}
        </div>
        <div className="col col-mid">
          <WeatherPanel place={place} />
          <TransitPanel place={place} />
        </div>
        <div className="col col-main">
          {power.graph}
          <HomePanel />
        </div>
      </main>

      <Ticker items={tickerItems} />
      <AlertPopups alerts={alerts} onDismiss={(id) => setAlerts((prev) => prev.filter((a) => a.id !== id))} />
      {shown && (
        <QuakePopup
          key={shown.key}
          quake={shown}
          tsunami={quakes.data?.tsunami ?? null}
          place={place}
          onClose={(byHand) => {
            setTesting(false);
            popup.close(byHand);
          }}
        />
      )}
    </div>
  );
}
