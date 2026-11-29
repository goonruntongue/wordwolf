// 依存なし Node.js ローカルサーバー（静的配信 + /api） ポート8787
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { newRoom, findPlayer, startRound, setPhase, doVote, doReverse, doGuess, nextRound, publicView, passRound, uid, makePlayer, debugView, botsAct, addBots, debugAllAct, leavePlayer } from "./game.js";
import { DEBUG_KEY } from "./debug-config.js";
import { FLAVOR, flavorizeHtml, flavorizeManifest, flavorizeSw } from "./flavor.js";
import { makeRegistryEntry, pruneAndList } from "./registry.js";

const DIR = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8787;
const rooms = new Map();
const registry = {}; // {code: entry} 公開情報のみ（worker.js の RegistryDO と同じ役割）
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".md": "text/plain; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };

function send(res, status, obj) { const b = JSON.stringify(obj); res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }); res.end(b); }
async function body(req) { let s = ""; for await (const c of req) s += c; try { return JSON.parse(s || "{}"); } catch { return {}; } }
function newCode() { let c; do { c = String(Math.floor(100000 + Math.random() * 900000)); } while (rooms.has(c)); return c; }
function closeLocalRoom(code) { rooms.delete(code); delete registry[code]; }
// 期限切れの部屋・レジストリを掃除する（本番では RoomDO の alarm と RegistryDO の prune が担当）
function pruneExpiredRooms() {
  const { rooms: alive } = pruneAndList(registry);
  const aliveCodes = new Set(alive.map(r => r.code));
  for (const code of [...rooms.keys()]) {
    const e = registry[code];
    if (e && !aliveCodes.has(code)) rooms.delete(code);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  try {
    if (path === "/api/pass-round" && req.method === "POST") {
      const b = await body(req); return send(res, 200, passRound(b.count, b.wolfCount, FLAVOR));
    }
    // ---- 開発者用デバッグAPI（キー必須） ----
    if (path === "/api/debug/test-room" && req.method === "POST") {
      const b = await body(req);
      if (b.key !== DEBUG_KEY) return send(res, 401, { error: "debug key が違います" });
      const code = newCode();
      const { room, host } = newRoom(code, "デバッグホスト", { mode: FLAVOR });
      const bots = [];
      for (let i = 1; i <= 4; i++) { const bot = makePlayer(`ボット${i}`, true); room.players.push(bot); bots.push(bot); }
      rooms.set(code, room);
      const brief = p => ({ name: p.name, playerId: p.id, token: p.token });
      return send(res, 200, { code, host: brief(host), bots: bots.map(brief) });
    }
    const dm = path.match(/^\/api\/debug\/rooms\/(\d{6})(?:\/(bots-act|add-bots|all-act))?$/);
    if (dm) {
      const room = rooms.get(dm[1]);
      if (req.method === "GET" && !dm[2]) {
        if (url.searchParams.get("key") !== DEBUG_KEY) return send(res, 401, { error: "debug key が違います" });
        if (!room) return send(res, 404, { error: "ルームが見つかりません" });
        return send(res, 200, debugView(room));
      }
      if (req.method === "POST" && dm[2]) {
        const b = await body(req);
        if (b.key !== DEBUG_KEY) return send(res, 401, { error: "debug key が違います" });
        if (!room) return send(res, 404, { error: "ルームが見つかりません" });
        if (dm[2] === "bots-act") botsAct(room);
        else if (dm[2] === "add-bots") addBots(room, b.count);
        else if (dm[2] === "all-act") {
          const note = debugAllAct(room);
          return send(res, 200, { ...debugView(room), debugAction: note });
        }
        return send(res, 200, debugView(room));
      }
    }
    if (path === "/api/rooms" && req.method === "GET") {
      pruneExpiredRooms();
      return send(res, 200, { rooms: pruneAndList(registry).rooms });
    }
    if (path === "/api/rooms" && req.method === "POST") {
      const b = await body(req);
      if (!b.name) return send(res, 400, { error: "名前を入力してください" });
      const code = newCode();
      const { room, host } = newRoom(code, b.name, { wolfCount: b.wolfCount, minutes: b.minutes, password: b.password, mode: FLAVOR });
      rooms.set(code, room);
      registry[code] = makeRegistryEntry({ code, mode: room.mode, hostName: host.name, playerCount: 1, createdAt: Date.now() });
      return send(res, 200, { code, playerId: host.id, token: host.token });
    }
    const m = path.match(/^\/api\/rooms\/(\d{6})(?:\/(join|start|vote|reverse|guess|next|phase|settings|leave))?$/);
    if (m) {
      const room = rooms.get(m[1]);
      if (!room) return send(res, 404, { error: "ルームが見つかりません" });
      const action = m[2];
      if (req.method === "GET" && !action) return send(res, 200, publicView(room, url.searchParams.get("token")));
      if (req.method === "DELETE" && !action) {
        const b = await body(req);
        const player = findPlayer(room, b.token);
        if (!player || player.id !== room.hostId) return send(res, 403, { error: "ホスト本人のみ削除できます" });
        closeLocalRoom(m[1]);
        return send(res, 200, { closed: true });
      }
      if (req.method !== "POST") return send(res, 405, { error: "method" });
      const b = await body(req);
      if (action === "join") {
        if (room.phase !== "lobby") return send(res, 400, { error: "ゲーム進行中は参加できません" });
        if (room.players.length >= 12) return send(res, 400, { error: "満員です（12人まで）" });
        if (!b.name) return send(res, 400, { error: "名前を入力してください" });
        if (room.password && b.password !== room.password) return send(res, 400, { error: "合言葉が違います" });
        const p = makePlayer(b.name);
        room.players.push(p);
        if (registry[m[1]]) registry[m[1]].playerCount = room.players.length;
        return send(res, 200, { code: room.code, playerId: p.id, token: p.token });
      }
      const player = findPlayer(room, b.token);
      if (!player) return send(res, 401, { error: "認証エラー（token）" });
      if (action === "leave") {
        const r = leavePlayer(room, player);
        if (r.closed) { closeLocalRoom(m[1]); return send(res, 200, { left: true, closed: true }); }
        if (registry[m[1]]) registry[m[1]].playerCount = room.players.length;
        return send(res, 200, { left: true, closed: false });
      }
      const hostOnly = ["start", "next", "phase", "settings"].includes(action);
      if (hostOnly && player.id !== room.hostId) return send(res, 403, { error: "ホストのみ操作できます" });
      if (action === "start") startRound(room);
      else if (action === "vote") doVote(room, player, b.targetId);
      else if (action === "reverse") doReverse(room, player, b.word);
      else if (action === "guess") doGuess(room, player, b.word);
      else if (action === "next") nextRound(room);
      else if (action === "phase") setPhase(room, b.phase);
      else if (action === "settings") {
        if (room.phase !== "lobby") return send(res, 400, { error: "ロビーでのみ変更できます" });
        if (b.wolfCount) room.wolfCountSetting = Math.max(1, Math.min(Math.floor((room.players.length - 1) / 2) || 1, b.wolfCount));
        if ([3, 5, 7].includes(b.minutes)) room.minutes = b.minutes;
      } else return send(res, 404, { error: "unknown action" });
      return send(res, 200, publicView(room, b.token));
    }
    if (path.startsWith("/api/")) return send(res, 404, { error: "not found" });
    // 静的ファイル（words.js / game.js はサーバー側専用なので配信しない）
    const name = path === "/" ? "index.html" : path.slice(1);
    if (["words.js", "game.js", "registry.js", "server.mjs", "worker.js", "assets.js", "debug-config.js", "flavor.js"].includes(name)) return send(res, 404, "not found");
    let data = await readFile(join(DIR, name));
    if (name === "index.html" || name === "debug.html") data = Buffer.from(flavorizeHtml(data.toString("utf8"), name));
    else if (name === "manifest.webmanifest") data = Buffer.from(flavorizeManifest(data.toString("utf8")));
    else if (name === "sw.js") data = Buffer.from(flavorizeSw(data.toString("utf8")));
    res.writeHead(200, { "Content-Type": MIME[extname(name)] || "application/octet-stream" });
    res.end(data);
  } catch (e) {
    if (e.code === "ENOENT") { res.writeHead(404); return res.end("not found"); }
    return send(res, 400, { error: e.message || "error" });
  }
});
server.listen(PORT, () => console.log(`Wordwolf local server: http://localhost:${PORT}`));
