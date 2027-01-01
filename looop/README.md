# 試作: Looopでんきの使用量 (Mac)

`looop_agent.py` は、マイページから 30 分ごとの使用量 (CSV) を取得できるかを試すものです。まだ送信も画面表示もしません。
ログイン情報は Mac のキーチェーンだけに保存し、looop-denki.com 以外には送りません。

この `looop` フォルダで実行します。

```bash
python3 -m venv .venv
```

```bash
.venv/bin/pip install -r requirements.txt
```

```bash
.venv/bin/python looop_agent.py setup
```

```bash
.venv/bin/python looop_agent.py test
```

`test` の表示には、氏名・契約番号・使用量の値を含めません。ログイン情報を消すときは `looop_agent.py forget` です。
