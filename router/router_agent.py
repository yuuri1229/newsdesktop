"""自宅ルーター (TP-Link) の状態を読み取り、News Desktop の Worker へ 30 秒ごとに送る。

使い方:
  python router_agent.py setup   # 最初に 1 回。設定を入力する
  python router_agent.py home    # 自宅のルーターを登録し直す (自宅で実行)
  python router_agent.py test    # 読み取った内容を表示するだけ (送信しない)
  python router_agent.py         # 送り続ける
  python router_agent.py install # Mac: ログイン時に自動で始める (uninstall で解除)
送るのは台数・使用率・稼働時間・遅延・この Mac の通信量と端末名。MAC・IP アドレスは送らない。
端末名はログインしないと見られない。
登録した自宅のルーターにつながっているときだけ、ルーターにログインして送信する。
"""

import getpass
import json
import logging
import os
import plistlib
import re
import socket
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from collections import deque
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


# 計測先を変えたら、画面の表示 (lib/router.ts の PING_TARGET) も変える
def measure(host="1.1.1.1", port=443, count=5):
    """TCP 接続にかかる時間で遅延を測る。戻り値は (平均ms, ゆらぎms, 失敗率%)。"""
    times = []
    for _ in range(count):
        start = time.perf_counter()
        try:
            with socket.create_connection((host, port), timeout=2):
                times.append((time.perf_counter() - start) * 1000)
        except OSError:
            pass
    loss = round(100 * (count - len(times)) / count)
    if not times:
        return None, None, loss
    jitter = sum(abs(a - b) for a, b in zip(times, times[1:])) / max(1, len(times) - 1)
    return round(sum(times) / len(times), 1), round(jitter, 1), loss


def summarize(status):
    devices = [
        {
            "name": (d.hostname or "名前なし")[:40],
            "band": d.type.value,
            # BE450 は IPv4 の通信だけを数え、IPv6 は含めない
            "down": d.down_speed,
            "up": d.up_speed,
        }
        for d in status.devices
        if d.active
    ]
    devices.sort(key=lambda d: (d["down"] or 0) + (d["up"] or 0), reverse=True)
    return {
        "devices": devices[:50],
        "clients": status.clients_total,
        "wired": status.wired_total,
        "wifi": status.wifi_clients_total,
        "guest": status.guest_clients_total,
        "cpu": percent(status.cpu_usage),
        "mem": percent(status.mem_usage),
        "wanUptime": status.wan_ipv4_uptime,
    }


def step(message):
    """test のときだけ、どこまで進んだかを表示する。"""
    if len(sys.argv) > 1 and sys.argv[1] == "test":
        print(message, file=sys.stderr, flush=True)


def connection(router):
    """インターネットの接続方式。方式の名前だけを返し、IP アドレスは送らない。"""
    result = {"ipv4Type": None, "ipv6Type": None, "ipv6Enabled": None}
    try:
        result["ipv4Type"] = router.get_ipv4_status().wan_ipv4_conntype or None
    except Exception:
        pass
    try:
        ipv6 = router.get_ipv6_status()
        result["ipv6Enabled"] = ipv6.wan_ipv6_enabled
        result["ipv6Type"] = ipv6.wan_ipv6_conntype or None
    except Exception:
        pass
    return result


class NotHome(Exception):
    """自宅のルーターにつながっていない。"""


def router_macs(url):
    """今つながっているネットワークのルーターのうち、url の相手の MAC アドレスを返す。パスワードは送らない。

    arp コマンドは Python から呼ぶと何も返さないことがあるため、macOS のネットワーク設定情報 (scutil) から読む。
    """
    try:
        ip = re.escape(socket.gethostbyname(urllib.parse.urlsplit(url).hostname))
        out = subprocess.run(
            ["/usr/sbin/scutil"],
            input="show State:/Network/Service/.*/IPv4 pattern\n",
            capture_output=True,
            text=True,
            timeout=5,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    macs = set()
    for service in out.split("State:/Network/Service/")[1:]:  # 有線・Wi-Fi など接続ごと
        mac = re.search(r"ARPResolvedHardwareAddress : ([0-9a-f:]+)", service, re.IGNORECASE)
        if mac and re.search(rf"(?:ARPResolvedIPAddress|Router) : {ip}\s", service):
            macs.add(":".join(part.zfill(2) for part in mac[1].lower().split(":")))
    return sorted(macs)


def check_home(config):
    """登録した自宅のルーターでなければ、パスワードを使う前に止める。"""
    if not config.get("home"):
        raise NotHome("自宅のルーターが未登録です。自宅で python router_agent.py home を実行してください")
    macs = router_macs(config["router"])
    if not macs:
        raise NotHome("ルーターを確認できません (外出中、またはネットワークに未接続)")
    if not set(macs) <= set(config["home"]):
        raise NotHome("自宅とは別のルーターにつながっています")


def register_home(config):
    if input("今、自宅のネットワークにつながっていますか？ [y/N]: ").strip().lower() != "y":
        sys.exit("登録しませんでした。自宅で実行してください")
    macs = router_macs(config["router"])
    if not macs:
        sys.exit("ルーターが見つかりません。VPN を切り、ルーターのアドレスを確認してください")
    CONFIG.write_text(json.dumps({**config, "home": macs}), encoding="utf-8")
    print("自宅のルーターを登録しました")


def read_router(config):
    check_home(config)
    from tplinkrouterc6u import TplinkRouterProvider

    step("1/4 キーチェーンからパスワードを読み込み中 (許可の画面が出たら「常に許可」)")
    password = keyring.get_password(SERVICE, "router")
    step(f"2/4 ルーター {config['router']} に接続中 (1〜2分かかることがあります)")
    router = TplinkRouterProvider.get_client(config["router"], password)
    step("3/4 ログイン中")
    router.authorize()
    try:
        step("4/4 状態を読み取り中")
        data = summarize(router.get_status())
        data.update(connection(router))
        return data
    finally:
        router.logout()


TRAFFIC = {}  # 前回の読み取り: {"time": 時刻, "bytes": {インターフェース: (受信, 送信)}}


def traffic():
    """この Mac の有線・Wi-Fi の通信量を、前回の呼び出しからの平均で返す (受信, 送信) [バイト/秒]。

    BE450 は IPv6 の通信を数えないため、Mac 自身のカウンターを使う。家の中の機器どうしの通信も含む。
    """
    try:
        out = subprocess.run(["/usr/sbin/netstat", "-ibn"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return None, None
    now, counters = time.time(), {}
    for line in out.splitlines():
        # 列の最後は … Ibytes Opkts Oerrs Obytes Coll
        if re.match(r"en\d+\s.*<Link#", line):
            cols = line.split()
            counters[cols[0]] = (int(cols[-5]), int(cols[-2]))
    last = dict(TRAFFIC)
    TRAFFIC.update(time=now, bytes=counters)
    # 最初の 1 回と、スリープなどで間が空いた後は、平均が意味を持たないので出さない
    if not last or not 0 < now - last["time"] <= 180:
        return None, None
    result = []
    for i in (0, 1):
        # カウンターが 0 に戻った場合や、つなぎ直した直後のものは数えない
        moved = [counters[n][i] - last["bytes"][n][i] for n in counters if n in last["bytes"]]
        result.append(round(sum(max(0, m) for m in moved) / (now - last["time"])))
    return tuple(result)


HISTORY = deque(maxlen=120)  # 30 秒 x 120 = 直近 1 時間


def collect(config):
    if not TRAFFIC:
        traffic()
    data = read_router(config)
    data["ping"], data["jitter"], data["loss"] = measure()
    data["down"], data["up"] = traffic()
    HISTORY.append({"t": int(time.time() * 1000), **{k: data[k] for k in ("ping", "jitter", "cpu", "mem", "down", "up", "clients")}})
    data["history"] = list(HISTORY)
    return data


def numbers_only(item):
    """端末 1 件から数値の項目だけを残す (名前・MAC・IP などの文字列は出さない)。"""
    hidden = ("mac", "ip", "name", "host", "ssid", "key", "serial")
    return {
        k: v
        for k, v in item.items()
        if not any(h in k.lower() for h in hidden)
        and (isinstance(v, (int, float)) or (isinstance(v, str) and v.replace(".", "", 1).isdigit()))
    }


def speeds(config):
    """通信量の調査用。ルーターが返す値をそのまま表示する (端末名・MAC・IP は出さない)。"""
    check_home(config)
    from tplinkrouterc6u import TplinkRouterProvider

    router = TplinkRouterProvider.get_client(config["router"], keyring.get_password(SERVICE, "router"))
    router.authorize()
    try:
        for count in range(6):
            try:
                status = router.get_status()
                rows = [
                    (i, d.type.value, d.down_speed, d.up_speed, d.traffic_usage)
                    for i, d in enumerate(status.devices)
                    if d.down_speed or d.up_speed or d.traffic_usage
                ]
                print(f"{count + 1}/6 (番号, 帯域, down, up, 累計):", rows, flush=True)
                if count in (0, 3):
                    raw = router.request("admin/smart_network?form=game_accelerator", "operation=loadDevice")
                    print("項目名:", sorted({k for item in raw for k in item}), flush=True)
                    print("数値:", [numbers_only(item) for item in raw], flush=True)
            except Exception as e:
                print(f"{count + 1}/6 読み取り失敗: {type(e).__name__}", flush=True)
            time.sleep(5)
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
    config = {"router": router, "url": worker + "/router-status.json"}
    CONFIG.write_text(json.dumps(config), encoding="utf-8")
    keyring.set_password(SERVICE, "router", getpass.getpass("ルーターの管理パスワード: "))
    keyring.set_password(SERVICE, "token", getpass.getpass("送信用の合言葉 (INGEST_TOKEN): ").strip())
    register_home(config)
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
    if command == "home":
        return register_home(config)
    if command == "install":
        return install()
    if command == "speeds":
        try:
            return speeds(config)
        except NotHome as e:
            sys.exit(str(e))
    if command == "test":
        step("開始します")
        try:
            print(json.dumps(collect(config), ensure_ascii=False, indent=2))
        except NotHome as e:
            sys.exit(str(e))
        return
    if command != "run":
        sys.exit("使えるのは setup / home / test / speeds / install / uninstall です")
    logging.basicConfig(filename=HOME / "agent.log", level=logging.INFO, format="%(asctime)s %(message)s")
    away = None
    while True:
        try:
            config = json.loads(CONFIG.read_text(encoding="utf-8"))  # 登録や設定の変更をすぐ反映する
            send(config, collect(config))
            away = None
        except NotHome as e:  # 外出中。同じ理由は一度だけ記録する
            if str(e) != away:
                away = str(e)
                logging.info(away)
        except Exception as e:  # 失敗しても次の回で再試行する
            logging.warning("failed: %s: %s", type(e).__name__, e)
        time.sleep(INTERVAL)  # 成功は記録しない (30 秒ごとなのでログが増え続けるため)


if __name__ == "__main__":
    main()
