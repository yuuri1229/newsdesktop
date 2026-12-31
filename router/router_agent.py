"""自宅ルーター (TP-Link) の状態を読み取り、News Desktop の Worker へ 30 秒ごとに送る。

使い方:
  python router_agent.py setup   # 最初に 1 回。設定を入力する
  python router_agent.py test    # 読み取った内容を表示するだけ (送信しない)
  python router_agent.py         # 送り続ける
  python router_agent.py install # Mac: ログイン時に自動で始める (uninstall で解除)
送るのは台数・使用率・稼働時間だけで、機器名・MAC・IP アドレスは送らない。
"""

import getpass
import json
import logging
import os
import plistlib
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import keyring

SERVICE = "newsdesktop-router"
HOME = Path.home() / ".newsdesktop-router"
CONFIG = HOME / "config.json"
INTERVAL = 30
LABEL = "com.newsdesktop.router"
PLIST = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def percent(value):
    if value is None:
        return None
    return round(value * 100 if value <= 1 else value)


def summarize(status):
    return {
        "clients": status.clients_total,
        "wired": status.wired_total,
        "wifi": status.wifi_clients_total,
        "guest": status.guest_clients_total,
        "cpu": percent(status.cpu_usage),
        "mem": percent(status.mem_usage),
        "wanUptime": status.wan_ipv4_uptime,
    }


def read_router(config):
    from tplinkrouterc6u import TplinkRouterProvider

    router = TplinkRouterProvider.get_client(config["router"], keyring.get_password(SERVICE, "router"))
    router.authorize()
    try:
        return summarize(router.get_status())
    finally:
        router.logout()


def send(config, data):
    request = urllib.request.Request(
        config["url"],
        data=json.dumps(data).encode(),
        method="POST",
        headers={
            "authorization": "Bearer " + keyring.get_password(SERVICE, "token"),
            "content-type": "application/json",
            "user-agent": "newsdesktop-router-agent/1.0",
        },
    )
    with urllib.request.urlopen(request, timeout=30):
        pass


def setup():
    HOME.mkdir(exist_ok=True)
    router = input("ルーターのアドレス [http://192.168.0.1]: ").strip() or "http://192.168.0.1"
    worker = input("Worker の URL (https://....workers.dev): ").strip().rstrip("/")
    if not worker.startswith("https://"):
        sys.exit("https:// で始まる URL を入力してください")
    CONFIG.write_text(json.dumps({"router": router, "url": worker + "/router-status.json"}), encoding="utf-8")
    keyring.set_password(SERVICE, "router", getpass.getpass("ルーターの管理パスワード: "))
    keyring.set_password(SERVICE, "token", getpass.getpass("送信用の合言葉 (INGEST_TOKEN): "))
    print("保存しました。次は: python router_agent.py test")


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
            }
        )
    )
    subprocess.run(["launchctl", "unload", str(PLIST)], capture_output=True)
    subprocess.run(["launchctl", "load", str(PLIST)], check=True)
    print("自動起動を登録して開始しました")


def uninstall():
    subprocess.run(["launchctl", "unload", str(PLIST)], capture_output=True)
    PLIST.unlink(missing_ok=True)
    print("自動起動を解除しました")


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else "run"
    if command == "setup":
        return setup()
    if command == "uninstall":
        return uninstall()
    if not CONFIG.exists():
        sys.exit("先に python router_agent.py setup を実行してください")
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    if command == "install":
        return install()
    if command == "test":
        print(json.dumps(read_router(config), ensure_ascii=False, indent=2))
        return
    if command != "run":
        sys.exit("使えるのは setup / test / install / uninstall です")
    logging.basicConfig(filename=HOME / "agent.log", level=logging.INFO, format="%(asctime)s %(message)s")
    while True:
        try:
            send(config, read_router(config))
        except Exception as e:  # 失敗しても次の回で再試行する
            logging.warning("failed: %s: %s", type(e).__name__, e)
        time.sleep(INTERVAL)  # 成功は記録しない (30 秒ごとなのでログが増え続けるため)


if __name__ == "__main__":
    main()
