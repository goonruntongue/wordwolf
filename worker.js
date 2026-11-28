// Cloudflare Worker + Durable Object 版（server.mjs と同じAPIを提供）
import { ASSETS } from "./assets.js";
import { newRoom, findPlayer, startRound, setPhase, doVote, doReverse, nextRound, publicView, passRound, uid } from "./game.js";

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

export class RoomDO {
  constructor(state, env) { this.state = state; }
  async load() { return (await this.state.storage.get("room")) || null; }
  async save(room) { await this.state.storage.put("room", room); }
  async fetch(req) {
    const url = new URL(req.url); const path = url.pathname;
    try {
      if (path === "/init" && req.method === "POST") {
        const b = await req.json();
        const { room, host } = newRoom(b.code, b.name, { wolfCount: b.wolfCount, minutes: b.minutes, password: b.password });
        await this.save(room);
        return json({ code: room.code, playerId: host.id, token: host.token });
      }
      let room = await this.load();
      if (!room) return json({ error: "ルームが見つかりません" }, 404);
      const m = path.match(/^\/api\/rooms\/\d{6}(?:\/(join|start|vote|reverse|next|phase|settings))?$/);
      const action = m?.[1];
      if (req.method === "GET" && !action) return json(publicView(room, url.searchParams.get("token")));
      const b = await req.json().catch(() => ({}));
      if (action === "join") {
        if (room.phase !== "lobby") return json({ error: "ゲーム進行中は参加できません" }, 400);
        if (room.players.length >= 12) return json({ error: "満員です（12人まで）" }, 400);
        if (!b.name) return json({ error: "名前を入力してください" }, 400);
        if (room.password && b.password !== room.password) return json({ error: "合言葉が違います" }, 400);
        const p = { id: uid(), name: String(b.name).slice(0, 20), token: uid() + uid(), score: 0, word: null, role: null, voteFor: null };
        room.players.push(p); await this.save(room);
        return json({ code: room.code, playerId: p.id, token: p.token });
      }
      const player = findPlayer(room, b.token);
      if (!player) return json({ error: "認証エラー（token）" }, 401);
      if (["start", "next", "phase", "settings"].includes(action) && player.id !== room.hostId) return json({ error: "ホストのみ操作できます" }, 403);
      if (action === "start") startRound(room);
      else if (action === "vote") doVote(room, player, b.targetId);
      else if (action === "reverse") doReverse(room, player, b.word);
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
      const b = await req.json().catch(() => ({})); return json(passRound(b.count, b.wolfCount));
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
    return new Response(asset.body, { headers: { "Content-Type": asset.type } });
  },
};
