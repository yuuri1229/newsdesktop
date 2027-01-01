# 自宅の Wi-Fi の状態を Home Assistant から送る

```
BE450 → Home Assistant (30 秒ごと) → Cloudflare Worker → News Desktop
```

送るもの: 接続端末の名前と電波、台数、ping 値・ジッター・接続失敗率、ルーターの CPU・メモリ使用率、連続接続時間、IPv4 の接続方式、ルーターの VPN 機能の状態 (オン/オフ、方式、台数)。
IP アドレス、MAC アドレス、ルーターのパスワードは送りません。名前のない端末は「名前なし」にします。
Home Assistant から外へ送るだけなので、ルーターのポート開放は要りません。

Mac から直接送る方法 (`router/`) との違い:

- Mac の通信量 (下り・上り) と IPv6 の接続方式は表示しません
- 端末ごとの通信量は、どちらの方法でも正しく取れないため表示しません
- ルーターの VPN 機能の状態を表示します。自宅に入る側は OpenVPN・PPTP・IPsec だけで、WireGuard と L2TP は部品が対応していません
- Mac の中で動かす場合、Mac のスリープ中と持ち出し中は更新が止まります

## 1. Home Assistant を Mac に入れる

Apple シリコン (M1 以降) と macOS 14.5 以降が必要です。メモリ 4 GB とディスク 32 GB を使います。

1. [Home Assistant Installer](https://www.home-assistant.io/installer/) を入れて開き、Virtual machine を選ぶ ([公式の手順](https://www.home-assistant.io/installation/macos/))
2. 終わったら <http://homeassistant.local> を開き、利用者を作る (開けない場合は <http://homeassistant.local:8123>)

## 2. ルーターと ping をつなぐ

1. 設定 → Marketplace (ない版では HACS) で「TP-Link Router」([配布元](https://github.com/AlexandrErohin/home-assistant-tplink-router)、有志の部品) を入れ、再起動する
2. 設定 → デバイスとサービス → 統合を追加 → 「TP-Link Router」。ルーターの管理画面のパスワードを入れる
3. 同じ画面で「Ping」を追加し、ホストに `1.1.1.1` を入れる
4. 追加した Ping の中で、初めは無効になっている次の 3 つを有効にする: Round-trip time average、Jitter、Packet loss

## 3. News Desktop へ送る設定を入れる

Home Assistant のアプリ「File editor」で、`configuration.yaml` と同じ場所に置きます。

1. `configuration.yaml` に次を足す (`homeassistant:` がすでにあれば、その中に `packages:` の行だけを足す)

   ```yaml
   homeassistant:
     packages: !include_dir_named packages
   ```

2. `packages` フォルダを作り、[`newsdesktop.yaml`](newsdesktop.yaml) を入れる
3. `secrets.yaml` に次の 2 行を足す。合言葉は Worker に登録した `INGEST_TOKEN` と同じもの

   ```yaml
   newsdesktop_url: https://（Worker の住所）/router-status.json
   newsdesktop_authorization: "Bearer （合言葉）"
   ```

4. 開発者ツール → YAML → 設定を確認 → 再起動

`sensor.newsdesktop_status` が「送信中」になれば、送信が始まっています。

| 表示 | すること |
|---|---|
| ルーターを読めません | 自宅の外なら正常。自宅なら TP-Link Router の設定を見直す。直らなければ、その設定の「Include support for VPN server and client」を切る (VPN を読めないと全体が止まることがある) |
| ルーターの読み取りを停止中 | TP-Link Router の「Router data fetching」を入れる |
| ping の設定が必要です | 手順 2 の 4 を行う |

「送信中」なのに画面が変わらない場合は、設定 → システム → ログで `rest_command` を探します。`Status code 401` は合言葉の間違いです。

## 4. Mac の古い送信プログラムを止める

両方を動かすと、ルーターのログインを取り合い、画面の表示も交互に入れ替わります。Home Assistant で表示できたら、`router` フォルダで実行します。

```bash
.venv/bin/python router_agent.py uninstall
```

戻すときは `install` を実行し、Home Assistant の自動化「News Desktop へネットワークの状態を送る」を切ります。
