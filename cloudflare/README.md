# Cloudflare 版の収集処理 (試作)

GitHub Actions の定期実行は数時間空くことがあるため、収集を Cloudflare Workers で行う試作です。

```
Cron (毎分) → Worker → R2 → Worker の URL → ブラウザ (GitHub Pages)
```

## 公開手順

`cloudflare/collector` で実行します。R2 の利用開始には Cloudflare 側で支払い方法の登録が必要です。

```bash
npx wrangler login
```

```bash
npx wrangler r2 bucket create newsdesktop-data
```

```bash
npx wrangler deploy
```

## 画面の接続先を切り替える

GitHub の Settings → Secrets and variables → Actions → Variables に
`DATA_BASE = https://newsdesktop-collector.<アカウント>.workers.dev` を追加し、デプロイを再実行します。
変数を削除すれば元の方式に戻ります。

## 公開後に確認すること

- Workers のログで CPU 時間超過が出ないか (無料枠は 1 回 10ms)
- YouTube の配信状態が `unknown` ばかりにならないか
