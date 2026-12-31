# ルーター状態の表示 (Mac 起動中のみ)

```
BE450 → Mac (30 秒ごとに読み取り) → Cloudflare Worker → News Desktop
```

表示するもの: 遅延・ゆらぎ、全端末の通信量、接続端末の一覧 (名前・帯域・通信量)、直近 1 時間のグラフ。
接続方式 (IPv4 / IPv6 の種類) も表示します。端末名は閲覧用の合言葉がないと見られません。MAC アドレスと IP アドレスは送りません。
通信量の単位 (バイト/秒とみなしています) と、BE450 が端末ごとの値を返すかは実機で未確認です。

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

News Desktop のヘッダーの「📶 ネットワーク」を開き、「合言葉を入力」で `VIEW_KEY` を入力します
(GitHub の変数 `DATA_BASE` を設定してデプロイした場合だけ表示されます)。

ログは `~/.newsdesktop-router/agent.log` です。
