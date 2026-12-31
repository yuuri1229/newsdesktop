// GitHub Actions 上で実行し、CORS 非対応のニュース RSS を取得して JSON に書き出す。
// 使い方: node scripts/collect.mjs <出力ディレクトリ>
// 出力ディレクトリには前回の結果が入っている前提で、取得に失敗した項目は前回値を残す。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NEWS_FILES, checkStreams } from "./core.mjs";

const OUT = process.argv[2] || "data-out";

// ---- 書き出し ----
async function save(file, fn) {
  const p = path.join(OUT, file);
  try {
    const data = await fn();
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, JSON.stringify({ updatedAt: new Date().toISOString(), data }));
    console.log("ok  ", file);
    return true;
  } catch (e) {
    console.warn("fail", file, e.message);
    return false;
  }
}

await mkdir(OUT, { recursive: true });

await Promise.all(Object.entries(NEWS_FILES).map(([file, fn]) => save(file, fn)));

const STREAMS = JSON.parse(await readFile(new URL("../lib/streams.json", import.meta.url), "utf8"));

// 前回結果 (チャンネル ID のキャッシュ)
let previousLive = [];
try {
  previousLive = JSON.parse(await readFile(path.join(OUT, "live-streams.json"), "utf8")).data ?? [];
} catch {}

await save("live-streams.json", () => checkStreams(STREAMS, previousLive));
