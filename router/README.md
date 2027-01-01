# ルーター状態の表示 (Mac 起動中のみ)

```
BE450 → Mac (30 秒ごとに読み取り) → Cloudflare Worker → News Desktop
```

表示するもの: 稼働状況 (正常 / 異常)、ping値・ジッター (宛先は Cloudflare DNS 1.1.1.1:443)、ルーターの CPU・メモリ使用率、この Mac の通信量 (下り・上り)、接続端末の一覧 (名前・帯域)、直近 1 時間のグラフ。
接続方式 (IPv4 / IPv6 の種類) も表示します。端末名はログインしないと見られません。MAC アドレスと IP アドレスは送りません。
下り・上りは Mac 自身のカウンターから計算した約 30 秒間の平均で、家の中の機器どうしの通信も含みます。
端末ごとの通信量は表示しません。BE450 (ファームウェア 1.4.1) は IPv6 の通信を端末ごとの通信量に数えないためです
(90 MB のダウンロードで、IPv4 は 95.4 MB、IPv6 は 0.1 MB と集計されることを実機で確認)。

## 1. Worker に送信用の合言葉を登録する

Cloudflare の画面で Workers & Pages → `newsdesktop-collector` → Settings → Variables and Secrets を開き、
種類 **Secret** で `INGEST_TOKEN` (送信用) を追加します。
長いランダムな文字列にしてください。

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

`setup` は自宅のネットワークにつないで実行します。最後に自宅ルーターの MAC アドレスを Mac の中だけに記録し、
以後は同じルーターが見つかったときだけログインします。外出先や VPN 経由では何も送らず、帰宅すると再開します。
MAC アドレスは偽装できるため、自宅ルーターになりすます相手までは防げません。

ルーターを買い替えたときや、以前の版から更新したときは、自宅で登録し直してから `install` を実行してください。

```bash
.venv/bin/python router_agent.py home
```

## 3. 自動起動を登録する

数値が表示されたら実行します。以後はログインするたびに自動で始まり、30 秒ごとに送ります。

```bash
.venv/bin/python router_agent.py install
```

解除は `.venv/bin/python router_agent.py uninstall` です。このフォルダを移動した場合は登録し直してください。
読み取りのたびにルーターへログインするため、管理画面を開いているとログアウトされる可能性があります。

## 4. 画面で表示する

News Desktop の上にある「Wi-Fi」を開き、ログインします ([ログインの設定](../cloudflare/README.md))
(GitHub の変数 `DATA_BASE` を設定してデプロイした場合だけ表示されます)。

ログは `~/.newsdesktop-router/agent.log` です。

## 試作: Looopでんきの使用量

`looop_agent.py` は、マイページから 30 分ごとの使用量 (CSV) を取得できるかを試すものです。まだ送信も画面表示もしません。
ログイン情報は Mac のキーチェーンだけに保存し、looop-denki.com 以外には送りません。

```bash
.venv/bin/python looop_agent.py setup
```

```bash
.venv/bin/python looop_agent.py test
```

`test` の表示には、氏名・契約番号・使用量の値を含めません。ログイン情報を消すときは `looop_agent.py forget` です。
