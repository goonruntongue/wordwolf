// 静的資産を assets.js に埋め込む（Worker単体デプロイ用）
// 使い方: node build-assets.mjs
// テキスト資産は {type, body}、PNGアイコンは {type, base64} で埋め込む
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const DIR = dirname(fileURLToPath(import.meta.url));
const textFiles = {
  "index.html": "text/html; charset=utf-8",
  "style.css": "text/css; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "manifest.webmanifest": "application/manifest+json",
  "sw.js": "text/javascript; charset=utf-8",
  "debug.html": "text/html; charset=utf-8",
};
// アイコンはフレーバー別セット（wolf / elf）を両方埋め込む。マスター画像は容量のため含めない
const binFiles = {};
for (const f of ["wolf", "elf"]) {
  for (const s of ["192", "512", "512-maskable", "180", "32"]) binFiles[`icon-${f}-${s}.png`] = "image/png";
}
const out = {};
for (const [name, type] of Object.entries(textFiles)) out[name] = { type, body: await readFile(join(DIR, name), "utf8") };
for (const [name, type] of Object.entries(binFiles)) out[name] = { type, base64: (await readFile(join(DIR, name))).toString("base64") };
await writeFile(join(DIR, "assets.js"), `// 自動生成: node build-assets.mjs（直接編集しない）\nexport const ASSETS = ${JSON.stringify(out, null, 2)};\n`);
console.log("assets.js generated:", Object.keys(out).join(", "));
