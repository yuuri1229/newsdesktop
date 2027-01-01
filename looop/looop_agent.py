"""Looopでんきのマイページから 30 分ごとの使用量 (CSV) を取得する試作。

  python looop_agent.py setup    # 最初に 1 回。ログイン情報をキーチェーンに保存する
  python looop_agent.py test     # 1 回だけ取得を試し、結果の概要を表示する (どこにも送信しない)
  python looop_agent.py forget   # 保存したログイン情報を消す

ログイン情報は looop-denki.com 以外に送らない。test の表示には、氏名・住所・契約番号・使用量の値を含めない。
"""

import csv
import getpass
import http.cookiejar
import io
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

SERVICE = "newsdesktop-looop"
BASE = "https://looop-denki.com"
LOGIN = BASE + "/mypage/auth/login/"
MAX_PAGES = 8
WAIT = 1.5  # サイトに負担をかけないよう、ページごとに空ける秒数

# たどってよいのは使用量に関係するリンクだけ。契約の変更や手続きのページは開かない
FOLLOW = re.compile(r"ご?利用(履歴|明細|料金|状況)|使用量|請求明細|CSV", re.IGNORECASE)
AVOID = re.compile(r"ログアウト|解約|変更|削除|申し?込|手続|退会|再発行|停止|支払|logout|delete|cancel|edit|regist", re.IGNORECASE)
# 表示してよい言葉。これ以外の文字は「文字」とだけ表示する
SAFE_WORD = re.compile(
    r"(ご|お)?(利用|使用|電力|電気|請求|料金|履歴|明細|一覧|詳細|量|額|日付|日時|時刻|時間|時間帯|対象|年月日?|年|月|日|時|分|"
    r"開始|終了|合計|単価|円|単位|曜日|区分|確定|速報|全量|CSV|PDF|ダウンロード|を|の|見る|へ|k?Wh|[\s　()（）\[\]【】/:：~〜・_.-])+",
    re.IGNORECASE,
)


class Stop(Exception):
    """利用者に理由を伝えて終わる。"""


class SameSite(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not same_site(newurl):
            raise Stop("looop-denki.com 以外へ移動しようとしたため中止しました")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def same_site(url):
    a, b = urllib.parse.urlsplit(url), urllib.parse.urlsplit(BASE)
    return (a.scheme, a.netloc) == (b.scheme, b.netloc)


class Page(HTMLParser):
    """リンクとフォームだけを取り出す。"""

    def __init__(self, text):
        super().__init__()
        self.links, self.forms, self._link, self._form, self._button = [], [], None, None, None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "a":
            self._link = {"href": a.get("href", ""), "text": ""}
            self.links.append(self._link)
        elif tag == "form":
            self._form = {"action": a.get("action", ""), "method": a.get("method", "get").lower(), "fields": {}, "text": "", "password": False}
            self.forms.append(self._form)
        elif self._form is not None and tag == "input":
            kind = a.get("type", "text").lower()
            self._form["password"] |= kind == "password"
            if kind == "submit":
                self._form["text"] += a.get("value", "") + " "
            elif kind == "hidden" and a.get("name"):
                self._form["fields"][a["name"]] = a.get("value", "")
        elif self._form is not None and tag == "button":
            self._button = self._form

    def handle_endtag(self, tag):
        if tag == "a":
            self._link = None
        elif tag == "form":
            self._form = self._button = None
        elif tag == "button":
            self._button = None

    def handle_data(self, data):
        if self._link is not None:
            self._link["text"] += data.strip()
        if self._button is not None:
            self._button["text"] += data.strip() + " "


class Site:
    def __init__(self):
        self.opener = urllib.request.build_opener(
            SameSite, urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        self.opener.addheaders = [("User-Agent", "Mozilla/5.0 (Macintosh) newsdesktop-looop/0.1")]

    def get(self, url, fields=None):
        if not same_site(url):
            raise Stop("looop-denki.com 以外のアドレスのため中止しました")
        data = urllib.parse.urlencode(fields).encode() if fields is not None else None
        time.sleep(WAIT)
        with self.opener.open(url, data, timeout=30) as r:
            return r.geturl(), r.headers, r.read()

    def login(self, user, password):
        _, _, body = self.get(LOGIN)
        form = next((f for f in Page(decode(body)).forms if f["password"]), None)
        if not form or "_token" not in form["fields"]:
            raise Stop("ログイン画面の形が想定と違います")
        # 続けて失敗するとロックされるおそれがあるため、ログインは 1 回しか試さない
        url, _, body = self.get(LOGIN, {**form["fields"], "login_id": user, "password": password})
        if any(f["password"] for f in Page(decode(body)).forms):
            raise Stop("ログインできませんでした。setup でメールアドレスとパスワードを入れ直してください")
        return url, body


def decode(body):
    for encoding in ("utf-8-sig", "cp932"):
        try:
            return body.decode(encoding)
        except UnicodeDecodeError:
            pass
    return body.decode("utf-8", "replace")


def label(text):
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\d+", "0", text)
    return text if SAFE_WORD.fullmatch(text.replace("0", "")) or not text.replace("0", "") else "文字"


def shape(url):
    """アドレスの番号や記号を伏せて、形だけを示す。"""
    parts = urllib.parse.urlsplit(url)
    path = "/".join(p if re.fullmatch(r"[a-z_-]{0,24}(\.[a-z]{2,4})?", p) else "*" for p in parts.path.split("/"))
    names = [re.sub(r"[^a-z_]", "*", k) for k, _ in urllib.parse.parse_qsl(parts.query, keep_blank_values=True)]
    return path + ("?" + "&".join(names) if names else "")


def is_csv(headers, body):
    kind = (headers.get("content-type", "") + headers.get("content-disposition", "")).lower()
    return "html" not in kind and ("csv" in kind or "octet-stream" in kind) and not body.lstrip().startswith(b"<")


def find_csv(site, url, body):
    """使用量に関係するページを順に開き、最初に見つかった CSV を返す。"""
    queue, seen = [(url, body)], {url}
    opened = 0
    while queue and opened < MAX_PAGES:
        url, body = queue.pop(0)
        if body is None:
            url, headers, body = site.get(url)
            opened += 1
            if is_csv(headers, body):
                return body
        page = Page(decode(body))
        print(f"  開いたページ: {shape(url)}")
        for form in page.forms:
            target = urllib.parse.urljoin(url, form["action"])
            words = form["text"] + form["action"]
            if "csv" in words.lower() and not AVOID.search(words) and same_site(target):
                print(f"    CSV のボタン: [{label(form['text'])}] {form['method']} {shape(target)} 項目 {sorted(form['fields'])}")
                if form["method"] == "get":
                    target = urllib.parse.urlsplit(target)._replace(query=urllib.parse.urlencode(form["fields"])).geturl()
                _, headers, data = site.get(target, form["fields"] if form["method"] == "post" else None)
                if is_csv(headers, data):
                    return data
                print("    → CSV ではない内容が返りました")
        found = []
        for link in page.links:
            target = urllib.parse.urldefrag(urllib.parse.urljoin(url, link["href"]))[0]
            words = link["text"] + " " + link["href"]
            hit = FOLLOW.search(words)
            if hit and "pdf" not in words.lower():
                print(f"    関係しそうなリンク: [{label(link['text'])}] {shape(target) if same_site(target) else '(画面の操作が必要)'}")
            if not hit or AVOID.search(words) or not same_site(target) or "pdf" in words.lower() or target in seen:
                continue
            if "/mypage" not in urllib.parse.urlsplit(target).path:
                continue
            seen.add(target)
            found.append(("csv" not in words.lower(), target))
        # CSV のリンクを先に試す
        found.sort(key=lambda f: f[0])
        queue = [(t, None) for late, t in found if not late] + queue + [(t, None) for late, t in found if late]
    return None


def describe(body):
    rows = [r for r in csv.reader(io.StringIO(decode(body))) if any(c.strip() for c in r)]
    print(f"CSV を取得しました: {len(rows)} 行")

    def cell(value):
        value = value.strip()
        if not value:
            return "空"
        if re.fullmatch(r"\d{4}[/-]?\d{1,2}([/-]?\d{1,2})?( \d{1,2}:\d{2}(:\d{2})?)?", value) and value[:2] == "20" and len(value) <= 19:
            return re.sub(r"\d", "9", value) + "(日付)"
        if re.fullmatch(r"\d{1,2}:\d{2}.*", value):
            return "時刻"
        if re.fullmatch(r"-?[\d,]+(\.\d+)?", value):
            return "番号" if len(value) > 9 else ("小数" if "." in value else "整数")
        return label(value)

    print("  1 行の項目数:", sorted({len(r) for r in rows}))
    for i, row in enumerate(rows[:4]):
        print(f"  {i + 1} 行目の形:", [cell(c) for c in row[:12]], "…" if len(row) > 12 else "")
    print("  最後の行の形:", [cell(c) for c in rows[-1][:12]] if rows else "なし")
    days = sorted(
        {
            "{}-{:0>2}-{:0>2}".format(*m)
            for r in rows
            for c in r
            for m in re.findall(r"^(20\d\d)[/-]?(\d{1,2})[/-]?(\d{1,2})(?:\D.*)?$", c.strip())
        }
    )
    print("  いちばん新しい日付:", days[-1] if days else "見つかりません", "/ いちばん古い日付:", days[0] if days else "見つかりません")


def setup(keyring):
    user = input("マイページのメールアドレス: ").strip()
    password = getpass.getpass("マイページのパスワード (表示されません): ")
    if not user or not password:
        raise Stop("入力がないため保存しませんでした")
    keyring.set_password(SERVICE, "user", user)
    keyring.set_password(SERVICE, "password", password)
    print("キーチェーンに保存しました")


def forget(keyring):
    for name in ("user", "password"):
        try:
            keyring.delete_password(SERVICE, name)
        except keyring.errors.PasswordDeleteError:
            pass
    print("保存したログイン情報を消しました")


def test(keyring):
    user, password = (keyring.get_password(SERVICE, name) for name in ("user", "password"))
    if not user or not password:
        raise Stop("先に setup を実行してください")
    site = Site()
    print("1/3 ログイン中")
    url, body = site.login(user, password)
    print("2/3 CSV を探しています (1 分ほど)")
    data = find_csv(site, url, body)
    if data is None:
        raise Stop("CSV は見つかりませんでした。ここまでの表示を Claude に貼り付けてください")
    print("3/3 内容を確認中")
    describe(data)


def main():
    import keyring
    import keyring.errors

    commands = {"setup": setup, "test": test, "forget": forget}
    command = commands.get(sys.argv[1] if len(sys.argv) > 1 else "")
    if not command:
        sys.exit("使えるのは setup / test / forget です")
    try:
        command(keyring)
    except Stop as e:
        sys.exit(str(e))
    except urllib.error.HTTPError as e:
        sys.exit(f"サイトがエラーを返しました: HTTP {e.code}")
    except (urllib.error.URLError, TimeoutError) as e:
        sys.exit(f"サイトに接続できませんでした: {type(e).__name__}")


if __name__ == "__main__":
    main()
