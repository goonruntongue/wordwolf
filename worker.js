// Cloudflare Worker + Durable Object 版（server.mjs と同じAPIを提供）
import { ASSETS } from "./assets.js";
import { newRoom, findPlayer, startRound, setPhase, doVote, doReverse, doGuess, nextRound, publicView, passRound, uid, makePlayer, debugView, botsAct, addBots, debugAllAct, leavePlayer } from "./game.js";
import { DEBUG_KEY } from "./debug-config.js";
import { FLAVOR, flavorizeHtml, flavorizeManifest, flavorizeSw } from "./flavor.js";
import { ROOM_TTL_MS, makeRegistryEntry, pruneAndList } from "./registry.js";

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

// 部屋一覧レジストリ（単一インスタンス）。公開情報だけを保持し、期限切れは一覧取得時に掃除する。
export class RegistryDO {
  constructor(state, env) { this.state = state; this.env = env; }
  async loadAll() { return (await this.state.storage.get("rooms")) || {}; }
  async saveAll(all) { await this.state.storage.put("rooms", all); }
  async fetch(req) {
    const url = new URL(req.url); const path = url.pathname;
    try {
      const all = await this.loadAll();
      const { pruned } = pruneAndList(all);
      let dirty = pruned;
      if (path === "/register" && req.method === "POST") {
        const b = await req.json();
        all[b.code] = makeRegistryEntry(b);
        dirty = true;
      } else if (path === "/update" && req.method === "POST") {
        const b = await req.json();
        if (all[b.code]) { all[b.code].playerCount = Math.max(0, Math.floor(b.playerCount) || 0); dirty = true; }
      } else if (path === "/unregister" && req.method === "POST") {
        const b = await req.json();
        if (all[b.code]) { delete all[b.code]; dirty = true; }
      } else if (path === "/list" && req.method === "GET") {
        if (dirty) await this.saveAll(all);
        return json({ rooms: pruneAndList(all).rooms });
      } else {
        return json({ error: "unknown registry action" }, 404);
      }
      if (dirty) await this.saveAll(all);
      return json({ ok: true });
    } catch (e) { return json({ error: e.message || "error" }, 400); }
  }
}

export class RoomDO {
  constructor(state, env) { this.state = state; this.env = env; }
  async load() { return (await this.state.storage.get("room")) || null; }
  async save(room) { await this.state.storage.put("room", room); }
  // 24時間自己削除：作成時刻＋24h に alarm をセットし、alarm で全消去する
  async setExpiry(code) {
    const createdAt = Date.now();
    await this.state.storage.put("createdAt", createdAt);
    await this.state.storage.put("code", code);
    await this.state.storage.setAlarm(createdAt + ROOM_TTL_MS);
  }
  async alarm() {
    const code = await this.state.storage.get("code");
    await this.state.storage.deleteAll();
    if (code) await this.registryCall("/unregister", { code });
  }
  async registryCall(pathname, payload) {
    if (!this.env?.REGISTRY) return;
    try {
      const stub = this.env.REGISTRY.get(this.env.REGISTRY.idFromName("global"));
      await stub.fetch(`https://registry${pathname}`, { method: "POST", body: JSON.stringify(payload) });
    } catch (e) { /* レジストリ連携の失敗でゲーム進行は止めない */ }
  }
  async closeRoom(code) {
    await this.state.storage.deleteAll();
    await this.registryCall("/unregister", { code });
  }
  async fetch(req) {
    const url = new URL(req.url); const path = url.pathname;
    try {
      if (path === "/init" && req.method === "POST") {
        const b = await req.json();
        const { room, host } = newRoom(b.code, b.name, { wolfCount: b.wolfCount, minutes: b.minutes, password: b.password, mode: FLAVOR });
        await this.save(room);
        await this.setExpiry(room.code);
        await this.registryCall("/register", { code: room.code, mode: room.mode, hostName: host.name, playerCount: 1, createdAt: Date.now() });
        return json({ code: room.code, playerId: host.id, token: host.token });
      }
      if (path === "/debug-init" && req.method === "POST") {
        const b = await req.json();
        const { room, host } = newRoom(b.code, "デバッグホスト", { mode: FLAVOR });
        const bots = [];
        for (let i = 1; i <= 4; i++) { const bot = makePlayer(`ボット${i}`, true); room.players.push(bot); bots.push(bot); }
        await this.save(room);
        const brief = p => ({ name: p.name, playerId: p.id, token: p.token });
        return json({ code: room.code, host: brief(host), bots: bots.map(brief) });
      }
      if (path === "/debug-state" && req.method === "GET") {
        const room = await this.load();
        if (!room) return json({ error: "ルームが見つかりません" }, 404);
        return json(debugView(room));
      }
      if (path === "/debug-bots-act" && req.method === "POST") {
        const room = await this.load();
        if (!room) return json({ error: "ルームが見つかりません" }, 404);
        botsAct(room); await this.save(room);
        return json(debugView(room));
      }
      if (path === "/debug-add-bots" && req.method === "POST") {
        const room = await this.load();
        if (!room) return json({ error: "ルームが見つかりません" }, 404);
        const b = await req.json().catch(() => ({}));
        addBots(room, b.count); await this.save(room);
        return json(debugView(room));
      }
      if (path === "/debug-all-act" && req.method === "POST") {
        const room = await this.load();
        if (!room) return json({ error: "ルームが見つかりません" }, 404);
        const note = debugAllAct(room); await this.save(room);
        return json({ ...debugView(room), debugAction: note });
      }
      let room = await this.load();
      if (!room) return json({ error: "ルームが見つかりません" }, 404);
      const m = path.match(/^\/api\/rooms\/\d{6}(?:\/(join|start|vote|reverse|guess|next|phase|settings|leave))?$/);
      const action = m?.[1];
      if (req.method === "GET" && !action) return json(publicView(room, url.searchParams.get("token")));
      const b = await req.json().catch(() => ({}));
      // 部屋の削除（ホスト本人の token 照合が必須）
      if (req.method === "DELETE" && !action) {
        const player = findPlayer(room, b.token);
        if (!player || player.id !== room.hostId) return json({ error: "ホスト本人のみ削除できます" }, 403);
        await this.closeRoom(room.code);
        return json({ closed: true });
      }
      if (action === "join") {
        if (room.phase !== "lobby") return json({ error: "ゲーム進行中は参加できません" }, 400);
        if (room.players.length >= 12) return json({ error: "満員です（12人まで）" }, 400);
        if (!b.name) return json({ error: "名前を入力してください" }, 400);
        if (room.password && b.password !== room.password) return json({ error: "合言葉が違います" }, 400);
        const p = makePlayer(b.name);
        room.players.push(p); await this.save(room);
        await this.registryCall("/update", { code: room.code, playerCount: room.players.length });
        return json({ code: room.code, playerId: p.id, token: p.token });
      }
      const player = findPlayer(room, b.token);
      if (!player) return json({ error: "認証エラー（token）" }, 401);
      if (action === "leave") {
        const res = leavePlayer(room, player);
        if (res.closed) {
          await this.closeRoom(room.code);
          return json({ left: true, closed: true });
        }
        await this.save(room);
        await this.registryCall("/update", { code: room.code, playerCount: room.players.length });
        return json({ left: true, closed: false });
      }
      if (["start", "next", "phase", "settings"].includes(action) && player.id !== room.hostId) return json({ error: "ホストのみ操作できます" }, 403);
      if (action === "start") startRound(room);
      else if (action === "vote") doVote(room, player, b.targetId);
      else if (action === "reverse") doReverse(room, player, b.word);
      else if (action === "guess") doGuess(room, player, b.word);
      else if (action === "next") nextRound(room);
      else if (action === "phase") setPhase(room, b.phase);
      else if (action === "settings") {
        if (room.phase !== "lobby") return json({ error: "ロビーでのみ変更できます" }, 400);
        if (b.wolfCount) room.wolfCountSetting = Math.max(1, Math.min(Math.floor((room.players.length - 1) / 2) || 1, b.wolfCount));
        if ([3, 5, 7].includes(b.minutes)) room.minutes = b.minutes;
      } else return json({ error: "unknown action" }, 404);
      await this.save(room);
      return json(publicView(room, b.token));
    } catch (e) { return json({ error: e.message || "error" }, 400); }
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url); const path = url.pathname;
    if (path === "/api/pass-round" && req.method === "POST") {
      const b = await req.json().catch(() => ({})); return json(passRound(b.count, b.wolfCount, FLAVOR));
    }
    // ---- 開発者用デバッグAPI（キー必須） ----
    if (path === "/api/debug/test-room" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      if (b.key !== DEBUG_KEY) return json({ error: "debug key が違います" }, 401);
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch("https://do/debug-init", { method: "POST", body: JSON.stringify({ code, mode: FLAVOR }) });
    }
    const dm = path.match(/^\/api\/debug\/rooms\/(\d{6})(?:\/(bots-act|add-bots|all-act))?$/);
    if (dm) {
      const stub = env.ROOMS.get(env.ROOMS.idFromName(dm[1]));
      if (req.method === "GET" && !dm[2]) {
        if (url.searchParams.get("key") !== DEBUG_KEY) return json({ error: "debug key が違います" }, 401);
        return stub.fetch("https://do/debug-state");
      }
      if (req.method === "POST" && dm[2]) {
        const b = await req.json().catch(() => ({}));
        if (b.key !== DEBUG_KEY) return json({ error: "debug key が違います" }, 401);
        const inner = { "bots-act": "debug-bots-act", "add-bots": "debug-add-bots", "all-act": "debug-all-act" }[dm[2]];
        return stub.fetch(`https://do/${inner}`, { method: "POST", body: JSON.stringify(b) });
      }
    }
    if (path === "/api/rooms" && req.method === "GET") {
      const stub = env.REGISTRY.get(env.REGISTRY.idFromName("global"));
      return stub.fetch("https://registry/list");
    }
    if (path === "/api/rooms" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      if (!b.name) return json({ error: "名前を入力してください" }, 400);
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch("https://do/init", { method: "POST", body: JSON.stringify({ ...b, code }) });
    }
    const m = path.match(/^\/api\/rooms\/(\d{6})/);
    if (m) {
      const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
      return stub.fetch(req);
    }
    if (path.startsWith("/api/")) return json({ error: "not found" }, 404);
    const name = path === "/" ? "index.html" : path.slice(1);
    const asset = ASSETS[name];
    if (!asset) return new Response("not found", { status: 404 });
    if (asset.base64) {
      const bin = atob(asset.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { "Content-Type": asset.type } });
    }
    let body = asset.body;
    if (name === "index.html" || name === "debug.html") body = flavorizeHtml(body, name);
    else if (name === "manifest.webmanifest") body = flavorizeManifest(body);
    else if (name === "sw.js") body = flavorizeSw(body);
    return new Response(body, { headers: { "Content-Type": asset.type } });
  },
};
