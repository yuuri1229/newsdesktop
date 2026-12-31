import MAP from "@/lib/japan-map.json";
import { prefScales, scaleClass, type Quake } from "@/lib/quake";

const PREFS = Object.entries(MAP);
const rad = Math.PI / 180;

/** 緯度経度を地図の座標にする (地図データと同じ、東経 138.5 度・北緯 35.7 度を中心とする正積方位図法) */
function project(lat: number, lon: number): [number, number] {
  const [f, f0, d] = [lat * rad, 35.7 * rad, (lon - 138.5) * rad];
  const k = 1700 * Math.sqrt(2 / (1 + Math.sin(f0) * Math.sin(f) + Math.cos(f0) * Math.cos(f) * Math.cos(d)));
  return [432.9 + k * Math.cos(f) * Math.sin(d), 311.3 - k * (Math.cos(f0) * Math.sin(f) - Math.sin(f0) * Math.cos(f) * Math.cos(d))];
}

type Box = { x: number; y: number; w: number; h: number };
const MAIN: Box = { x: 195, y: 5, w: 480, h: 445 };
/** 南西諸島 (奄美〜八重山・大東) は左上の枠に縮めて表示する */
const SOUTH: Box = { x: -25, y: 455, w: 270, h: 190 };
const FRAME: Box = { x: 203, y: 13, w: 150, h: 105.6 };
const inside = ([x, y]: number[], b: Box, m = 0) => x >= b.x + m && x <= b.x + b.w - m && y >= b.y + m && y <= b.y + b.h - m;

/** 地図上の位置。どちらの範囲にも入らない場合は端に寄せて outside にする。 */
function locate(lat: number, lon: number) {
  const p = project(lat, lon);
  if (inside(p, MAIN, 12)) return { x: p[0], y: p[1], outside: false };
  if (inside(p, SOUTH)) {
    return { x: FRAME.x + ((p[0] - SOUTH.x) / SOUTH.w) * FRAME.w, y: FRAME.y + ((p[1] - SOUTH.y) / SOUTH.h) * FRAME.h, outside: false };
  }
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  return { x: clamp(p[0], MAIN.x + 20, MAIN.x + MAIN.w - 20), y: clamp(p[1], MAIN.y + 20, MAIN.y + MAIN.h - 20), outside: true };
}

const viewBox = (b: Box) => `${b.x} ${b.y} ${b.w} ${b.h}`;

export function QuakeMap({ quake, place }: { quake: Quake; place: { lat: number; lon: number } }) {
  const scales = prefScales(quake);
  const land = PREFS.map(([name, d]) => <path key={name} d={d} className={`qm-pref ${scaleClass(scales.get(name) ?? 0)}`} />);
  const here = locate(place.lat, place.lon);
  const h = quake.hypocenter;
  const at = h && locate(h.lat, h.lon);
  const label = h ? `震源 ${h.name}` : "";
  const width = Math.max(96, label.length * 11.5 + 16);
  // 引き出し線の先のラベルが地図からはみ出さない向きに置く
  const left = at && at.x + 40 + width > MAIN.x + MAIN.w;
  const up = at && at.y + 62 > MAIN.y + MAIN.h;

  return (
    <svg className="qm" viewBox={viewBox(MAIN)} role="img" aria-label={h ? `日本地図。震源は${h.name}` : "日本地図。震源は調査中"}>
      {land}
      <rect {...{ x: FRAME.x, y: FRAME.y, width: FRAME.w, height: FRAME.h }} rx={5} className="qm-frame" />
      <svg x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} viewBox={viewBox(SOUTH)} className="qm-south">
        {land}
      </svg>
      <text x={FRAME.x + 7} y={FRAME.y + FRAME.h - 7} className="qm-note">
        沖縄・奄美
      </text>
      {!here.outside && (
        <g transform={`translate(${here.x - 11} ${here.y - 20.5}) scale(${22 / 24})`}>
          <path
            className="qm-here"
            d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"
          />
        </g>
      )}
      {at && (
        <g>
          {[16, 30, 46].map((r, i) => (
            <circle key={r} cx={at.x} cy={at.y} r={r} className="qm-ring" opacity={0.85 - i * 0.25} />
          ))}
          {["qm-x-edge", "qm-x"].map((c) => (
            <path key={c} className={c} d={`M${at.x - 8} ${at.y - 8}l16 16m0 -16l-16 16`} />
          ))}
          <path className="qm-lead" d={`M${at.x + (left ? -12 : 12)} ${at.y + (up ? -10 : 10)}l${left ? -24 : 24} ${up ? -18 : 18}`} />
          <g transform={`translate(${at.x + (left ? -36 - width : 36)} ${at.y + (up ? -60 : 22)})`} className="qm-label">
            <rect width={width} height={34} rx={5} />
            <text x={width / 2} y={14} fontWeight={700}>
              {label}
            </text>
            <text x={width / 2} y={28}>
              {at.outside ? "地図の範囲の外" : depthLabel(quake)}
            </text>
          </g>
        </g>
      )}
    </svg>
  );
}

export const depthLabel = (q: Quake) => {
  const d = q.hypocenter?.depth;
  return d == null ? "深さ 調査中" : d === 0 ? "深さ ごく浅い" : `深さ ${d}km`;
};
