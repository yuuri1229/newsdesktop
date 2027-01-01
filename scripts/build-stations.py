"""国土数値情報 (鉄道) の駅データから public/stations.json を作る。

使い方: python3 -I scripts/build-stations.py N02-24_Station.geojson
元データ: 国土交通省 国土数値情報 鉄道データ 令和6年度 (CC BY 4.0)
https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html
"""
import json
import pathlib
import sys

lines: dict[tuple[str, str], int] = {}
stations: dict[tuple[int, str], list] = {}
for f in json.load(open(sys.argv[1], encoding="utf-8"))["features"]:
    p = f["properties"]
    line = lines.setdefault((p["N02_003"], p["N02_004"]), len(lines))
    points = f["geometry"]["coordinates"]
    lon, lat = points[len(points) // 2]
    # 同じ路線の同じ駅にホームが複数あるときは 1 つにする
    stations.setdefault((line, p["N02_005"]), [line, p["N02_005"], round(lat, 4), round(lon, 4)])

out = pathlib.Path(__file__).resolve().parent.parent / "public" / "stations.json"
out.write_text(json.dumps({"lines": list(lines), "stations": list(stations.values())}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(lines), "路線", len(stations), "駅", out.stat().st_size, "バイト")
