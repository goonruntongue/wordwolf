// assets.js に base64 で埋め込まれたアイコンPNGを取り出す（GitHubにはテキストで保存しているため）
// 使い方: node extract-icons.mjs
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSETS } from "./assets.js";
const DIR = dirname(fileURLToPath(import.meta.url));
for (const [name, asset] of Object.entries(ASSETS)) {
  if (asset.base64) {
    await writeFile(join(DIR, name), Buffer.from(asset.base64, "base64"));
    console.log("extracted:", name);
  }
}
