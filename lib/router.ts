"use client";

import { useEffect, useState } from "react";
import { dropSession, useSession } from "./auth";

// 自宅ルーターの状態。自宅の Home Assistant か Mac が Cloudflare に送った値を読む。
export const ROUTER_URL = process.env.NEXT_PUBLIC_ROUTER_URL || "";
const INTERVAL = 15_000;
/** これより古い値は「停止中」とみなす [秒] (送信は 30 秒ごと) */
export const STALE_S = 180;

/** ping値・ジッターの計測先。router/router_agent.py の measure() と合わせる */
export const PING_TARGET = { name: "Cloudflare DNS", address: "1.1.1.1:443", method: "TCP計測" };
/** Home Assistant の Ping で計測する場合。homeassistant/README.md と合わせる */
export const PING_TARGET_HA = { ...PING_TARGET, address: "1.1.1.1", method: "ping計測" };

export type RouterData = {
  updatedAt: string;
  data: {
    source?: "homeassistant";
    clients: number | null;
    cpu: number | null;
    mem: number | null;
    /** インターネットにつながり続けている時間 [秒] */
    wanUptime: number | null;
    ping: number | null;
    jitter: number | null;
    /** ルーターの VPN 機能。Home Assistant 経由のときだけ届く */
    vpn?: {
      server: { type: string | null; on: boolean | null; clients: number | null }[];
      client: boolean | null;
      /** 使うことにしている接続先 */
      profiles: { type: string | null; status: string | null }[];
      devices: number | null;
    };
    ipv4Type?: string | null;
    ipv6Type?: string | null;
    ipv6Enabled?: boolean | null;
    loss: number | null;
    /** この Mac の通信量 [バイト/秒]。約 30 秒間の平均 */
    down: number | null;
    up: number | null;
    devices: { name: string; band: string; down: number | null; up: number | null }[];
    history: { t: number; ping: number | null; jitter: number | null; cpu?: number | null; mem?: number | null; down: number | null; up: number | null; clients: number | null }[];
  };
};

// ルーターが返す接続方式の名前を読みやすくする。知らない名前はそのまま表示する。
const IPV4: Record<string, string> = {
  dhcp: "DHCP",
  static: "固定IP",
  pppoe: "PPPoE",
  v6plus: "v6プラス (IPv4 over IPv6)",
  ocn: "OCNバーチャルコネクト (IPv4 over IPv6)",
  dslite: "DS-Lite (IPv4 over IPv6)",
  "ds-lite": "DS-Lite (IPv4 over IPv6)",
  mape: "MAP-E (IPv4 over IPv6)",
  "map-e": "MAP-E (IPv4 over IPv6)",
};
const IPV6: Record<string, string> = {
  dhcpv6: "DHCPv6",
  dhcp6c: "DHCPv6",
  slaac: "SLAAC",
  static: "固定IP",
  pppoev6: "PPPoE",
  passthrough: "パススルー",
};

// IPv4 over IPv6 のサービスは IPv6 IPoE の回線で動く
const OVER_IPOE = ["v6plus", "ocn", "dslite", "ds-lite", "mape", "map-e"];

export function connectionLabels(data: RouterData["data"] | undefined) {
  const name = (table: Record<string, string>, value?: string | null) => (value ? table[value.toLowerCase()] ?? value : "—");
  return {
    ipv4: name(IPV4, data?.ipv4Type),
    ipv6:
      data?.ipv6Enabled === false
        ? "無効"
        : OVER_IPOE.includes(data?.ipv4Type?.toLowerCase() ?? "")
          ? `IPoE (${name(IPV6, data?.ipv6Type)})`
          : name(IPV6, data?.ipv6Type),
  };
}

const VPN: Record<string, string> = { openvpn: "OpenVPN", pptp: "PPTP", ipsec: "IPsec", l2tpipsec: "L2TP/IPsec", wireguard: "WireGuard" };
const VPN_STATUS: Record<string, string> = { connected: "接続中", connecting: "接続処理中", disconnected: "未接続", none: "状態不明" };

/** ルーターの VPN を「入る側」「出る側」の表示用にする。届いていない側は出さない */
export function vpnRows(data: RouterData["data"] | undefined) {
  const vpn = data?.vpn;
  const label = (table: Record<string, string>, v: string | null) => (v ? table[v.toLowerCase()] ?? v : "不明");
  const rows: { title: string; hint: string; on: boolean; text: string }[] = [];
  if (vpn?.server.length) {
    const on = vpn.server.filter((s) => s.on);
    rows.push({
      title: "自宅に入る",
      hint: "外出先 → ルーター",
      on: on.length > 0,
      text: on.map((s) => `${label(VPN, s.type)}${s.clients === null ? "" : ` ${s.clients} 台が接続中`}`).join("・") || "使っていません",
    });
  }
  if (vpn && vpn.client !== null) {
    const to = vpn.profiles.map((p) => `${label(VPN, p.type)} ${label(VPN_STATUS, p.status)}`).join("・") || "接続先の選択なし";
    rows.push({
      title: "外へ出る",
      hint: "ルーター → 外の VPN",
      on: vpn.client,
      text: vpn.client ? `${to}（VPN を通る端末 ${vpn.devices ?? 0} 台）` : "使っていません",
    });
  }
  return rows;
}

/** 秒を「1日10時間」のように短くする */
export function duration(seconds: number | null | undefined) {
  if (seconds == null || seconds < 0) return "";
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d ? `${d}日${h % 24}時間` : h ? `${h}時間${m % 60}分` : `${m}分`;
}

/** バイト/秒を表示用の [値, 単位] にする。1 Mbps 未満は kbps。 */
export function rate(bytesPerSec: number | null | undefined): [string, string] {
  if (bytesPerSec == null) return ["—", "kbps"];
  const kbps = (bytesPerSec * 8) / 1000;
  return kbps < 1000 ? [kbps.toFixed(1), "kbps"] : [(kbps / 1000).toFixed(1), "Mbps"];
}

/** ルーターが返す帯域名 (host_5g など) を読みやすくする。 */
export function bandLabel(band: string) {
  return band
    .replace("host_", "")
    .replace("mlo", "MLO")
    .replace("iot_", "IoT ")
    .replace("guest_", "ゲスト ")
    .replace(/(\d)g(?:_?(\d))?/, (_, g, n) => `${g === "2" ? "2.4" : g}GHz${n ? `-${n}` : ""}`)
    .replace("wired", "有線");
}

/** 端末一覧の順番が更新のたびに変わらないよう、名前順にする。 */
export function byName(devices: RouterData["data"]["devices"] = []) {
  return [...devices].sort((a, b) => a.name.localeCompare(b.name, "ja") || a.band.localeCompare(b.band));
}

/** グラフ用。全体の最大値に合わせて単位をそろえる。 */
export function rateScale(values: (number | null)[]) {
  const max = Math.max(0, ...values.map((v) => v ?? 0));
  const unit = max * 8 < 1_000_000 ? "kbps" : "Mbps";
  const div = unit === "kbps" ? 1000 : 1_000_000;
  return { unit, scale: (v: number | null) => (v === null ? null : (v * 8) / div) };
}

export function useRouterStatus() {
  const token = useSession();
  const [status, setStatus] = useState<RouterData | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    setStatus(null);
    setProblem("");
    if (!ROUTER_URL || !token) return;
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(ROUTER_URL, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
        if (res.status === 401) dropSession(token);
        if (!res.ok) throw new Error(res.status === 401 ? "ログインし直してください" : res.status === 404 ? "データ待ち" : "取得失敗");
        const json = (await res.json()) as RouterData;
        if (active) {
          setStatus(json);
          setProblem("");
        }
      } catch (e) {
        if (active) setProblem(e instanceof Error && !(e instanceof TypeError) ? e.message : "取得失敗");
      }
    };
    load();
    const id = setInterval(load, INTERVAL);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [token]);

  return { token, status, problem };
}
