"use client";

import { Empty, Panel } from "./Panel";
import { usePolling } from "@/lib/hooks";
import { fetchSnapshot, type Snap } from "@/lib/snapshot";

// 収集処理 (scripts/core.mjs) が保存した Google トレンドの急上昇ワード。検索数の多い順
type Trend = { word: string; traffic: number; date: string; news: { title: string; link: string; source: string } | null };

const load = (): Promise<Snap<Trend[]>> => fetchSnapshot<Trend[]>("trends.json");
const POLL_MS = 60_000;
/** 検索数がこの値以上で、目盛りが 1 つずつ点く */
const HEAT = [1, 500, 2_000, 10_000, 50_000];

function ago(iso: string): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  return min < 60 ? `${min}分前` : `${Math.floor(min / 60)}時間前`;
}

const count = (n: number) => (n >= 10_000 ? `${n / 10_000}万+` : `${n.toLocaleString("ja-JP")}+`);

/** 検索の急上昇ワードの順位。言葉を押すと Google、X を押すと X の検索結果を開く。 */
export function TrendsPanel() {
  const feed = usePolling(load, POLL_MS);
  const trends = feed.data?.data ?? [];
  return (
    <Panel
      title="トレンド"
      sub="Google検索 12時間"
      updatedAt={feed.updatedAt}
      asOf={feed.data?.asOf}
      error={feed.error}
      loading={feed.loading}
      onRefresh={feed.refresh}
      className="trends"
    >
      {!trends.length ? (
        <Empty error={feed.error} loading={feed.loading} />
      ) : (
        <ol className="tr-list">
          {trends.map((t, i) => {
            const q = encodeURIComponent(t.word);
            return (
              <li key={t.word} className={i < 3 ? "tr-top" : ""}>
                <span className="tr-rank">{i + 1}</span>
                <a className="tr-word" href={`https://www.google.com/search?q=${q}`} target="_blank" rel="noreferrer" title={t.word}>
                  {t.word}
                </a>
                <span className="tr-heat" title="おおよその検索数">
                  {HEAT.map((h) => (
                    <i key={h} className={t.traffic >= h ? "on" : ""} />
                  ))}
                  <span>{count(t.traffic)}</span>
                </span>
                <span className="tr-sub">
                  <time>{ago(t.date)}</time>
                  {t.news && (
                    <a className="tr-news" href={t.news.link} target="_blank" rel="noreferrer" title={`${t.news.title}（${t.news.source}）`}>
                      {t.news.title}
                    </a>
                  )}
                  <a className="tr-x" href={`https://x.com/search?q=${q}&f=live`} target="_blank" rel="noreferrer" aria-label={`${t.word} を X で検索`}>
                    X で見る
                  </a>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
