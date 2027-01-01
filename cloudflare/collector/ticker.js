// 画面下部に流す株価。TradingView の公式の部品をそのまま置いたページ。
// 外部のスクリプトがダッシュボード側の保存データや Mac の稼働情報に触れないよう、別のサイト (この Worker) に分けて iframe で表示する。
// 東証の個別株と TOPIX は、取引所の規約により部品では表示できない。

const SYMBOLS = [
  "OANDA:JP225USD", // 日経225 (CFD)
  "FX:USDJPY",
  "FOREXCOM:SPXUSD", // S&P500 (CFD)
  "FOREXCOM:DJI", // ダウ平均 (CFD)
  "FOREXCOM:NSXUSD", // NASDAQ100 (CFD)
  "NASDAQ:AAPL",
  "NASDAQ:NVDA",
  "NASDAQ:MSFT",
  "NASDAQ:GOOGL",
  "NASDAQ:AMZN",
  "NASDAQ:TSLA",
  "NYSE:TM", // トヨタ (米国上場・ドル建て)
  "NYSE:SONY", // ソニー (米国上場・ドル建て)
];

const HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<title>株価</title>
<style>body { margin: 0; overflow: hidden; }</style>
</head>
<body>
<script type="module" src="https://widgets.tradingview-widget.com/w/ja/tv-ticker-tape.js"></script>
<tv-ticker-tape symbols="${SYMBOLS.join(",")}" item-size="compact"></tv-ticker-tape>
</body>
</html>`;

export const tickerPage = () =>
  new Response(HTML, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
      "content-security-policy": "frame-ancestors https://yuuri1229.github.io http://localhost:3000",
    },
  });
