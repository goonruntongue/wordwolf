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
const binFiles = {
  "icon-master.png": "image/png",
  "icon-192.png": "image/png",
  "icon-512.png": "image/png",
  "icon-512-maskable.png": "image/png",
  "apple-touch-icon.png": "image/png",
  "favicon-32.png": "image/png",
};
const out = {};
for (const [name, type] of Object.entries(textFiles)) out[name] = { type, body: await readFile(join(DIR, name), "utf8") };
for (const [name, type] of Object.entries(binFiles)) out[name] = { type, base64: (await readFile(join(DIR, name))).toString("base64") };
await writeFile(join(DIR, "assets.js"), `// 自動生成: node build-assets.mjs（直接編集しない）\nexport const ASSETS = ${JSON.stringify(out, null, 2)};\n`);
console.log("assets.js generated:", Object.keys(out).join(", "));
