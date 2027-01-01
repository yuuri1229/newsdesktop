# この Mac の稼働状況を表示する

```
Mac の小さなプログラム → 同じ Mac の Chrome (127.0.0.1 の中だけ)
```

CPU・メモリ・パケット・通信量・ディスクの読み書き・アプリ別の使用量を表示します。外には何も送りません。

- 表示できるのは、プログラムを動かしている Mac の Chrome だけです。Safari、iPad、ほかの PC では見られません。
- 計測するのは画面を開いている間だけです。記録は直近 1 時間分で、ファイルには残しません。
- パケットは数だけを数え、中身と接続先は見ません。
- 読み取れるのは公開画面 (`https://yuuri1229.github.io`) だけで、ほかのサイトからの読み取りは断ります。

## 入れる (Mac のターミナルで、1 つずつ)

```bash
mkdir -p ~/.newsdesktop-mac && curl -fsSL -o ~/.newsdesktop-mac/mac_status.py https://raw.githubusercontent.com/yuuri1229/newsdesktop/HEAD/mac/mac_status.py
```

```bash
python3 -m venv ~/.newsdesktop-mac/venv && ~/.newsdesktop-mac/venv/bin/pip install psutil
```

```bash
~/.newsdesktop-mac/venv/bin/python ~/.newsdesktop-mac/mac_status.py install
```

画面で「この Mac の情報を表示」を押し、Chrome に聞かれたら「許可」を選びます。

## 止める

```bash
~/.newsdesktop-mac/venv/bin/python ~/.newsdesktop-mac/mac_status.py uninstall
```

ファイルも消す場合は、止めてから `~/.newsdesktop-mac` フォルダをゴミ箱に入れます。

## 状態の判定

| 表示 | 条件 |
|---|---|
| ✓ 正常 | 下のどれにも当てはまらない |
| ▲ 注意 | CPU 90% 以上かメモリ 85% 以上が 15 秒続く、ディスクの空きが 10% 未満、パケットのエラー・取りこぼし |
| ✕ 異常 | CPU 95% 以上が 1 分続く、メモリ 95% 以上が続く、ディスクの空きが 5% 未満 |
| ■ 停止中 | プログラムが応答しない |

条件は `lib/mac.ts` の `LIMITS` と `CRITICAL` で変えられます。
