// 部屋レジストリの共有ロジック（worker.js の RegistryDO と server.mjs の両方が使う）
// レジストリは「いま開かれている部屋」の公開一覧だけを保持する。
// 合言葉・token などの秘密情報は絶対に含めない。
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000; // 部屋の有効期限：作成から24時間

export function makeRegistryEntry({ code, mode, hostName, playerCount, createdAt }) {
  const ts = Number.isFinite(createdAt) ? createdAt : Date.now();
  return {
    code: String(code),
    mode: mode === "elf" ? "elf" : "wolf",
    hostName: String(hostName || "ホスト").slice(0, 20),
    playerCount: Math.max(0, Math.floor(playerCount) || 0),
    createdAt: ts,
    expiresAt: ts + ROOM_TTL_MS,
  };
}

export function isExpired(entry, now = Date.now()) {
  return !entry || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= now;
}

// 公開してよいフィールドだけに絞る
export function publicRoomEntry(e) {
  return {
    code: e.code, mode: e.mode, hostName: e.hostName,
    playerCount: e.playerCount, createdAt: e.createdAt, expiresAt: e.expiresAt,
  };
}

// {code: entry} 形式のオブジェクトから期限切れを取り除き、公開リスト（作成順）を返す。
// 掃除が発生したら true を返す（呼び出し側が保存し直す判断に使う）。
export function pruneAndList(all, now = Date.now()) {
  let pruned = false;
  for (const code of Object.keys(all)) {
    if (isExpired(all[code], now)) { delete all[code]; pruned = true; }
  }
  const rooms = Object.values(all)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(publicRoomEntry);
  return { rooms, pruned };
}
