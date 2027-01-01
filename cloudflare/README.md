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
- Yahoo!ニュースの取得が 403 で拒否される頻度

## 家電の操作 (SwitchBot)

```
画面 (HOME_KEY を登録した端末) → Worker の /home → SwitchBot の公式 API → 照明・プラグ
```

Cloudflare の Workers & Pages → `newsdesktop-collector` → Settings → Variables and Secrets に、種類 **Secret** で 3 つ追加します。

| 名前 | 値 |
|---|---|
| `SWITCHBOT_TOKEN` | SwitchBot アプリの「開発者向けオプション」にあるトークン |
| `SWITCHBOT_SECRET` | 同じ画面のクライアントシークレット |
| `HOME_KEY` | 家電操作の合言葉。ルーター表示の `VIEW_KEY` とは別の、長いランダムな文字列 |

- 操作できるのは照明とプラグだけです。鍵・ガレージ・リレーなどは一覧にも出しません。
- 名前に「ヒーター」「こたつ」「アイロン」などを含むプラグは、切ることだけができます。
  名前で見分けているため、電熱器具をつないだプラグにはその名前を付けてください。
- SwitchBot の鍵と機器番号は画面に渡しません。
- 状態の読み直しは 1 分以上の間隔です。SwitchBot の上限 (1 日 10,000 回) を超えないよう、台数が多いほど間隔を空けます。
