# ルーター状態の表示 (Mac 起動中のみ)

```
BE450 → Mac (30 秒ごとに読み取り) → Cloudflare Worker → News Desktop
```

## 1. Worker に合言葉を 2 つ登録する

Cloudflare の画面で Workers & Pages → `newsdesktop-collector` → Settings → Variables and Secrets を開き、
種類 **Secret** で `INGEST_TOKEN` (送信用) と `VIEW_KEY` (閲覧用) を追加します。
それぞれ別の、長いランダムな文字列にしてください。

## 2. Mac で設定する (この `router` フォルダで実行)

```bash
python3 -m venv .venv
```

```bash
.venv/bin/pip install -r requirements.txt
```

```bash
.venv/bin/python router_agent.py setup
```

```bash
.venv/bin/python router_agent.py test
```

パスワードと合言葉はキーチェーンに保存します。

## 3. 自動起動を登録する

数値が表示されたら実行します。以後はログインするたびに自動で始まり、30 秒ごとに送ります。

```bash
.venv/bin/python router_agent.py install
```

解除は `.venv/bin/python router_agent.py uninstall` です。このフォルダを移動した場合は登録し直してください。
読み取りのたびにルーターへログインするため、管理画面を開いているとログアウトされる可能性があります。

## 4. 画面で表示する

News Desktop のヘッダーの「📶 ルーター表示を設定」を押して `VIEW_KEY` を入力します
(GitHub の変数 `DATA_BASE` を設定してデプロイした場合だけ表示されます)。

ログは `~/.newsdesktop-router/agent.log` です。
