# Cloudflare 版の収集処理 (試作)

GitHub Actions の定期実行は数時間空くことがあるため、収集を Cloudflare Workers で行う試作です。

```
Cron (毎分) → Worker → R2 → Worker の URL → ブラウザ (GitHub Pages)
```

## 公開手順 (ブラウザだけで完了)

1. Cloudflare のアカウントを作り、R2 を有効にする (支払い方法の登録が必要)
2. Workers & Pages を一度開き、`workers.dev` のサブドメインを決める
3. API トークンを「Edit Cloudflare Workers」テンプレートで作り、アカウント ID を控える
4. GitHub の Settings → Secrets and variables → Actions → **Secrets** に
   `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を登録する
5. この変更をマージする。Actions の `Deploy Cloudflare Worker` が公開する
   (マージ後に登録した場合は Run workflow で実行する)

## 画面の接続先を切り替える

GitHub の Settings → Secrets and variables → Actions → Variables に
`DATA_BASE = https://newsdesktop-collector.<アカウント>.workers.dev` を追加し、デプロイを再実行します。
変数を削除すれば元の方式に戻ります。

## 公開後に確認すること

- Workers のログで CPU 時間超過が出ないか (無料枠は 1 回 10ms)
- YouTube の配信状態が `unknown` ばかりにならないか
