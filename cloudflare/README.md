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

## ログイン (パスキー)

家電の操作と自宅の Wi-Fi の表示には、Touch ID / Face ID などのパスキーでのログインが必要です。

```
画面 → パスキーで本人確認 → Worker が確かめて通行証を発行 (30 日) → 家電・Wi-Fi
```

Cloudflare の Workers & Pages → `newsdesktop-collector` → Settings → Variables and Secrets に、種類 **Secret** で追加します。

| 名前 | 値 |
|---|---|
| `LOGIN_KEY` | パスキーを登録するときの合言葉。20 文字以上のランダムな文字列 (`openssl rand -hex 16`) |

- `LOGIN_KEY` はパスキーの登録にだけ使います。知っている人は登録できるので、他の人に見せないでください。
- `LOGIN_KEY` がないか短いと、ログインも操作もできません。
- 登録したパスキーは、同じ Apple アカウントの iCloud キーチェーンを使う端末で共有されます。
- 端末をなくしたときは、画面の「ログイン中 → すべての端末をログアウト」を押します。
  パスキーの登録も消すには、R2 の `newsdesktop-data` にある `auth.json` を削除して登録し直します。
- 操作を受け付けるのは `wrangler.toml` の `SITE_ORIGIN` のページだけです。

## 家電の操作 (SwitchBot)

```
ログインした画面 → Worker の /home → SwitchBot の公式 API → 照明・プラグ
```

Cloudflare の Workers & Pages → `newsdesktop-collector` → Settings → Variables and Secrets に、種類 **Secret** で 2 つ追加します。

| 名前 | 値 |
|---|---|
| `SWITCHBOT_TOKEN` | SwitchBot アプリの「開発者向けオプション」にあるトークン |
| `SWITCHBOT_SECRET` | 同じ画面のクライアントシークレット |

- 操作できるのは照明とプラグだけです。鍵・ガレージ・リレーなどは一覧にも出しません。
- 名前に「ヒーター」「こたつ」「アイロン」などを含むプラグは、切ることだけができます。
  名前で見分けているため、電熱器具をつないだプラグにはその名前を付けてください。
- SwitchBot の鍵と機器番号は画面に渡しません。
- 状態の読み直しは 1 分以上の間隔です。SwitchBot の上限 (1 日 10,000 回) を超えないよう、台数が多いほど間隔を空けます。
