const BASE = process.env.NEXT_PUBLIC_DATA_BASE;

/** 画面下部の株価。中身は Worker の /ticker (cloudflare/collector/ticker.js) */
export function Ticker() {
  return (
    <footer className="ticker">
      <span className="ticker-tag">株価</span>
      {BASE ? (
        <iframe src={`${BASE.replace(/\/$/, "")}/ticker`} title="株価（TradingView）" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" />
      ) : (
        <p>DATA_BASE が未設定のため表示できません</p>
      )}
    </footer>
  );
}
