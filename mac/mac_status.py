"""この Mac の稼働情報を、同じ Mac の Chrome で開いた Mac Console に渡す小さなプログラム。

使い方:
  python mac_status.py test       # 今の値を表示するだけ
  python mac_status.py install    # 開始し、ログイン時に自動で始まるようにする
  python mac_status.py uninstall  # 止めて、自動起動を解除する

この Mac の中 (127.0.0.1) からの接続だけを受け、外には何も送らない。
計測するのは画面が読みに来たときだけ。通信は量とパケットの数だけを数え、中身や接続先は見ない。
"""

import json
import os
import plistlib
import re
import subprocess
import sys
import threading
import time
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import psutil

PORT = 47811  # 変えたら lib/mac.ts も変える
# 読み取りを許す画面
ORIGINS = {"https://yuuri1229.github.io", "http://localhost:3000"}
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
LABEL = "com.newsdesktop.mac"
PLIST = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"

MIN_GAP = 1.5  # これより短い間隔の要求には、前の値を返す [秒]
MAX_GAP = 30  # これより間が空いたら、平均が意味を持たないので測り直す [秒]
SLOW = 10  # アプリ一覧・ディスク・バッテリーを読み直す間隔 [秒]


def computer_name():
    """システム設定の「名前」。画面の見出しに使うだけで、外には送らない"""
    try:
        out = subprocess.run(["/usr/sbin/scutil", "--get", "ComputerName"], capture_output=True, timeout=5).stdout
        return out.decode("utf-8", "replace").strip()[:60] or "Mac"
    except (OSError, subprocess.SubprocessError):
        return "Mac"


NAME = computer_name()


def counters():
    """CPU 時間と、有線・Wi-Fi の累計。VPN などの仮想の口は二重に数えるので除く。"""
    cpu = psutil.cpu_times()
    idle = cpu.idle + getattr(cpu, "iowait", 0)
    real = r"en\d+$" if sys.platform == "darwin" else r"(?!lo$)"
    nets = {name: n for name, n in psutil.net_io_counters(pernic=True).items() if re.match(real, name)}
    try:
        disk = psutil.disk_io_counters()
    except (OSError, RuntimeError):
        disk = None
    return {"time": time.time(), "cores": psutil.cpu_times(percpu=True), "disk": disk, "cpu": sum(cpu[:4]) + getattr(cpu, "iowait", 0), "idle": idle, "nets": nets}


def core_usage(a, b):
    """コアごとの使用率 [%]"""
    result = []
    for x, y in zip(a["cores"], b["cores"]):
        idle = y.idle - x.idle
        total = sum(y[:4]) - sum(x[:4])
        result.append(round(min(100, max(0, 100 * (1 - idle / total)))) if total > 0 else 0)
    return result


def rates(a, b):
    seconds = b["time"] - a["time"]
    total = b["cpu"] - a["cpu"]

    def per_second(field):
        # カウンターが 0 に戻ったときや、つなぎ直した直後のものは数えない
        moved = (getattr(n, field) - getattr(a["nets"][k], field) for k, n in b["nets"].items() if k in a["nets"])
        return round(sum(max(0, m) for m in moved) / seconds, 1)

    def disk(field):
        if not a["disk"] or not b["disk"]:
            return None
        return round(max(0, getattr(b["disk"], field) - getattr(a["disk"], field)) / seconds, 1)

    return {
        "t": round(b["time"] * 1000),
        "cpu": round(min(100, max(0, 100 * (1 - (b["idle"] - a["idle"]) / total))), 1) if total > 0 else None,
        "mem": psutil.virtual_memory().percent,
        "down": per_second("bytes_recv"),
        "up": per_second("bytes_sent"),
        "packetsIn": per_second("packets_recv"),
        "packetsOut": per_second("packets_sent"),
        "lost": sum(per_second(f) for f in ("errin", "errout", "dropin", "dropout")),
        "read": disk("read_bytes"),
        "write": disk("write_bytes"),
    }


def app_name(path):
    """…/Google Chrome.app/…/Google Chrome Helper → Google Chrome"""
    found = re.search(r"([^/]+)\.app(?:/|$)", path)
    return found[1] if found else path.rsplit("/", 1)[-1]


def parse_apps(text, cores):
    """ps の出力をアプリごとに合計し、CPU とメモリの多い順に 5 つずつ返す"""
    apps = defaultdict(lambda: [0.0, 0])
    for line in text.splitlines():
        cols = line.split(None, 2)
        if len(cols) == 3:
            app = apps[app_name(cols[2].strip())]
            app[0] += float(cols[0].replace(",", ".")) / cores
            app[1] += int(cols[1]) * 1024
    rows = [{"name": k, "cpu": round(v[0], 1), "mem": v[1]} for k, v in apps.items()]
    return {
        "byCpu": sorted(rows, key=lambda r: -r["cpu"])[:5],
        "byMem": sorted(rows, key=lambda r: -r["mem"])[:5],
    }


def slow_values():
    try:
        out = subprocess.run(
            ["/bin/ps", "-Ao", "pcpu=,rss=,comm="], capture_output=True, timeout=5, env={**os.environ, "LC_ALL": "en_US.UTF-8"}
        ).stdout.decode("utf-8", "replace")
        apps = parse_apps(out, psutil.cpu_count() or 1)
    except (OSError, ValueError, subprocess.SubprocessError):
        apps = {"byCpu": [], "byMem": []}
    # macOS では "/" は書き換えできない領域なので、利用者のデータがある側を見る
    data = Path("/System/Volumes/Data")
    disk = psutil.disk_usage(str(data if data.exists() else "/"))
    battery = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    return {
        "apps": apps,
        "disk": {"total": disk.total, "free": disk.free},
        "battery": battery and {"percent": round(battery.percent), "charging": bool(battery.power_plugged)},
    }


class Meter:
    def __init__(self):
        self.lock = threading.Lock()
        self.last = None
        self.history = deque(maxlen=1200)  # 3 秒ごとなら直近 1 時間
        self.cores = []
        self.slow = None
        self.slow_at = 0.0

    def read(self, since=0):
        with self.lock:
            now = time.time()
            restart = self.last is None or not 0 <= now - self.last["time"] <= MAX_GAP
            if restart:
                self.last = counters()
                time.sleep(0.5)
            if restart or now - self.last["time"] >= MIN_GAP:
                current = counters()
                self.history.append(rates(self.last, current))
                self.cores = core_usage(self.last, current)
                self.last = current
            if not 0 <= now - self.slow_at < SLOW:
                self.slow, self.slow_at = slow_values(), now
            memory = psutil.virtual_memory()
            nets = self.last["nets"].values()
            return {
                "name": NAME,
                "history": [p for p in self.history if p["t"] > since],
                "cores": self.cores,
                "load": round(psutil.getloadavg()[0], 2),
                "memory": {"total": memory.total, "used": memory.total - memory.available, "swap": psutil.swap_memory().used},
                # 起動してからの累計
                "packets": {
                    "in": sum(n.packets_recv for n in nets),
                    "out": sum(n.packets_sent for n in nets),
                    "errors": sum(n.errin + n.errout for n in nets),
                    "drops": sum(n.dropin + n.dropout for n in nets),
                },
                "uptime": round(now - psutil.boot_time()),
                **self.slow,
            }


METER = Meter()


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body=b""):
        origin = self.headers.get("origin")
        self.send_response(status)
        if origin in ORIGINS:
            self.send_header("access-control-allow-origin", origin)
            self.send_header("access-control-allow-private-network", "true")
        self.send_header("vary", "origin")
        self.send_header("cache-control", "no-store")
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        # 他のサイトからの読み取りと、名前を偽った接続を断る
        return self.headers.get("origin") in ORIGINS and self.headers.get("host") in HOSTS

    def do_OPTIONS(self):
        self.reply(204 if self.allowed() else 403)

    def do_GET(self):
        if not self.allowed():
            return self.reply(403, b'{"error":"forbidden"}')
        # since: これより新しい記録だけを返す [ミリ秒]
        path = re.fullmatch(r"/status(?:\?since=(\d{1,15}))?", self.path)
        if not path:
            return self.reply(404, b'{"error":"not found"}')
        self.reply(200, json.dumps(METER.read(int(path[1] or 0)), ensure_ascii=False).encode())

    def log_message(self, *_):
        pass


def install():
    if sys.platform != "darwin":
        sys.exit("install は Mac 専用です")
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    PLIST.write_bytes(
        plistlib.dumps(
            {
                "Label": LABEL,
                "ProgramArguments": [sys.executable, os.path.abspath(__file__)],
                "RunAtLoad": True,
                "KeepAlive": True,
                "Nice": 5,
            }
        )
    )
    subprocess.run(["launchctl", "unload", str(PLIST)], capture_output=True)
    subprocess.run(["launchctl", "load", str(PLIST)], check=True)
    print("開始しました。次からはログイン時に自動で始まります")


def uninstall():
    subprocess.run(["launchctl", "unload", str(PLIST)], capture_output=True)
    PLIST.unlink(missing_ok=True)
    print("止めました。自動起動も解除しました")


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else "run"
    if command == "install":
        return install()
    if command == "uninstall":
        return uninstall()
    if command == "test":
        return print(json.dumps(METER.read(), ensure_ascii=False, indent=2))
    if command != "run":
        sys.exit("使えるのは test / install / uninstall です")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
