// 共通ゲームロジック（server.mjs と worker.js の両方が使う）
import { WORD_PAIRS, randomPair, defaultWolfCount, maxWolfCount, shuffle, makeReversalChoices } from "./words.js";

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
export function newRoom(code, hostName, opts = {}) {
  const host = { id: uid(), name: String(hostName || "ホスト").slice(0, 20), token: uid() + uid(), score: 0, word: null, role: null, voteFor: null, guess: null, isBot: false };
  const room = {
    code, hostId: host.id, players: [host], phase: "lobby", round: 1,
    mode: opts.mode === "elf" ? "elf" : "wolf",
    password: opts.password ? String(opts.password).slice(0, 50) : null,
    wolfCountSetting: opts.wolfCount ? clampWolf(opts.wolfCount, 3) : null,
    minutes: [3, 5, 7].includes(opts.minutes) ? opts.minutes : 5,
    pair: null, talkEndsAt: null, exiledId: null, winner: null, reason: null,
    reversal: null, scored: false, lastDelta: {}, lastBonus: {}, lastHeroes: [],
    suspectedId: null, elfFound: null, guessChoices: null, elfOutcome: null,
  };
  return { room, host };
}
export function makePlayer(name, isBot = false) {
  return { id: uid(), name: String(name).slice(0, 20), token: uid() + uid(), score: 0, word: null, role: null, voteFor: null, guess: null, isBot: !!isBot };
}
function clampWolf(w, n) { return Math.max(1, Math.min(maxWolfCount(n), Math.floor(w) || 1)); }

export function findPlayer(room, token) { return room.players.find(p => p.token === token); }

export function startRound(room) {
  const n = room.players.length;
  if (n < 3) throw new Error("3人以上でスタートできます");
  if (n > 12) throw new Error("最大12人までです");
  room.pair = randomPair();
  const idx = shuffle(room.players.map((_, i) => i));
  if (room.mode === "elf") {
    const elfIdx = idx[0];
    room.players.forEach((p, i) => {
      p.role = i === elfIdx ? "elf" : "villager";
      p.word = p.role === "elf" ? room.pair.citizen : room.pair.wolf;
      p.voteFor = null; p.guess = null;
    });
  } else {
    const wc = room.wolfCountSetting ? clampWolf(room.wolfCountSetting, n) : defaultWolfCount(n);
    room.wolfCountSetting = wc;
    const wolfIdx = new Set(idx.slice(0, wc));
    room.players.forEach((p, i) => {
      p.role = wolfIdx.has(i) ? "wolf" : "citizen";
      p.word = p.role === "wolf" ? room.pair.wolf : room.pair.citizen;
      p.voteFor = null; p.guess = null;
    });
  }
  room.phase = "word"; room.talkEndsAt = null; room.exiledId = null;
  room.winner = null; room.reason = null; room.reversal = null; room.scored = false; room.lastDelta = {}; room.lastBonus = {}; room.lastHeroes = [];
  room.suspectedId = null; room.elfFound = null; room.guessChoices = null; room.elfOutcome = null;
}

export function setPhase(room, phase) {
  const allowed = { word: ["talk"], talk: ["vote"], vote: [], lobby: [], result: [], reversal: [] };
  if (!allowed[room.phase]?.includes(phase)) throw new Error(`今のフェーズ(${room.phase})から ${phase} へは進めません`);
  room.phase = phase;
  if (phase === "talk") room.talkEndsAt = Date.now() + room.minutes * 60 * 1000;
  if (phase === "vote") room.talkEndsAt = null;
}

function applyScore(room, winner, reason) {
  if (room.scored) return;
  room.scored = true; room.winner = winner; room.reason = reason; room.lastDelta = {};
  for (const p of room.players) {
    let d = 0;
    if (winner === "citizen" && p.role === "citizen") d = 1;
    if (winner === "wolf" && p.role === "wolf") d = 2;
    p.score += d; room.lastDelta[p.id] = d;
  }
  room.phase = "result";
}

export function tallyVotes(room) {
  const counts = {};
  for (const p of room.players) if (p.voteFor) counts[p.voteFor] = (counts[p.voteFor] || 0) + 1;
  const max = Math.max(...Object.values(counts));
  const tops = Object.keys(counts).filter(id => counts[id] === max);
  if (tops.length > 1) {
    room.exiledId = null;
    applyScore(room, "wolf", "tie");
    return;
  }
  const exiled = room.players.find(p => p.id === tops[0]);
  room.exiledId = exiled.id;
  if (exiled.role === "wolf") {
    room.phase = "reversal";
    room.reversal = { playerId: exiled.id, choices: makeReversalChoices(room.pair), done: false, success: null, picked: null };
  } else {
    applyScore(room, "wolf", "citizen_exiled");
  }
}

export function doVote(room, player, targetId) {
  if (room.phase !== "vote") throw new Error("投票フェーズではありません");
  if (targetId === player.id) throw new Error("自分には投票できません");
  if (!room.players.some(p => p.id === targetId)) throw new Error("相手が見つかりません");
  player.voteFor = targetId;
  if (room.players.every(p => p.voteFor)) {
    if (room.mode === "elf") tallyElf(room); else tallyVotes(room);
  }
}

// エルフモード：投票集計 → guess フェーズへ
export function tallyElf(room) {
  const counts = {};
  for (const p of room.players) if (p.voteFor) counts[p.voteFor] = (counts[p.voteFor] || 0) + 1;
  const max = Math.max(...Object.values(counts));
  const tops = Object.keys(counts).filter(id => counts[id] === max);
  if (tops.length > 1) {
    room.suspectedId = null; room.elfFound = false;
  } else {
    room.suspectedId = tops[0];
    const suspected = room.players.find(p => p.id === tops[0]);
    room.elfFound = suspected?.role === "elf";
  }
  room.guessChoices = makeReversalChoices(room.pair);
  room.phase = "guess";
}

export function doGuess(room, player, word) {
  if (room.mode !== "elf") throw new Error("エルフモード専用です");
  if (room.phase !== "guess") throw new Error("予想フェーズではありません");
  if (player.role === "elf") throw new Error("エルフ本人は予想できません");
  if (!room.guessChoices?.includes(word)) throw new Error("選択肢にありません");
  player.guess = word;
  const guessers = room.players.filter(p => p.role !== "elf");
  if (guessers.every(p => p.guess)) finalizeElf(room);
}

function finalizeElf(room) {
  if (room.scored) return;
  const guessers = room.players.filter(p => p.role !== "elf");
  const correct = guessers.filter(p => p.guess === room.pair.citizen).length;
  const majority = correct * 2 > guessers.length;
  let team = 0;
  if (majority && room.elfFound) { room.elfOutcome = "great"; team = 2; }
  else if (majority) { room.elfOutcome = "success"; team = 1; }
  else room.elfOutcome = "fail";
  // 個人ボーナス：発見（エルフ発見時にエルフへ投票した人）／的中（予想を当てた人。成否に関係なく付ける）／誘導（発見＋大成功のときのエルフ本人）
  const elf = room.players.find(p => p.role === "elf");
  room.scored = true; room.winner = majority ? "all" : null; room.lastDelta = {}; room.lastBonus = {};
  for (const p of room.players) {
    const find = room.elfFound && elf && p.voteFor === elf.id ? 1 : 0;
    const hit = p.role !== "elf" && p.guess === room.pair.citizen ? 1 : 0;
    const guide = p.role === "elf" && room.elfFound && room.elfOutcome === "great" ? 1 : 0;
    const bonus = find + hit + guide;
    const total = team + bonus;
    room.lastBonus[p.id] = { team, find, hit, guide, bonus, total };
    p.score += total; room.lastDelta[p.id] = total;
  }
  const maxBonus = Math.max(...room.players.map(p => room.lastBonus[p.id].bonus));
  room.lastHeroes = maxBonus > 0 ? room.players.filter(p => room.lastBonus[p.id].bonus === maxBonus).map(p => p.id) : [];
  room.phase = "result";
}

// プレイヤー退出。ホストが退出したら部屋終了（{closed:true}）を返し、実際の削除は呼び出し側が行う。
// ゲスト退出時は残り人数で投票・予想の完了判定をやり直し、集計が詰まらないようにする。
export function leavePlayer(room, player) {
  if (player.id === room.hostId) return { closed: true };
  room.players = room.players.filter(p => p.id !== player.id);
  if (room.phase === "vote" && room.players.length > 0 && room.players.every(p => p.voteFor)) {
    if (room.mode === "elf") tallyElf(room); else tallyVotes(room);
  } else if (room.phase === "guess" && room.mode === "elf") {
    const guessers = room.players.filter(p => p.role !== "elf");
    if (guessers.length > 0 && guessers.every(p => p.guess)) finalizeElf(room);
  } else if (room.phase === "reversal" && room.reversal && room.reversal.playerId === player.id) {
    // 追放されたウルフが逆転チャンスの途中で退出したら、逆転失敗として確定させる（部屋が止まらないように）
    room.reversal.done = true; room.reversal.picked = null; room.reversal.success = false;
    applyScore(room, "citizen", "reversal_fail");
  }
  return { closed: false, playerCount: room.players.length };
}

export function doReverse(room, player, word) {
  if (room.phase !== "reversal" || !room.reversal) throw new Error("逆転チャンスではありません");
  if (room.reversal.playerId !== player.id) throw new Error("追放されたウルフ本人だけが選べます");
  if (!room.reversal.choices.includes(word)) throw new Error("選択肢にありません");
  room.reversal.done = true; room.reversal.picked = word;
  const success = word === room.pair.citizen;
  room.reversal.success = success;
  applyScore(room, success ? "wolf" : "citizen", success ? "reversal_success" : "reversal_fail");
}

export function nextRound(room) {
  if (room.phase !== "result") throw new Error("結果フェーズでのみ次へ進めます");
  room.phase = "lobby"; room.round += 1; room.pair = null; room.talkEndsAt = null;
  room.exiledId = null; room.winner = null; room.reason = null; room.reversal = null; room.scored = false; room.lastDelta = {}; room.lastBonus = {}; room.lastHeroes = [];
  room.suspectedId = null; room.elfFound = null; room.guessChoices = null; room.elfOutcome = null;
  for (const p of room.players) { p.word = null; p.role = null; p.voteFor = null; p.guess = null; }
}

export function publicView(room, token) {
  const me = token ? findPlayer(room, token) : null;
  const inGame = ["word", "talk", "vote", "reversal", "guess"].includes(room.phase);
  const view = {
    code: room.code, phase: room.phase, round: room.round, hostId: room.hostId, mode: room.mode || "wolf",
    hasPassword: !!room.password,
    isHost: me ? me.id === room.hostId : false,
    me: me ? { id: me.id, name: me.name } : null,
    minutes: room.minutes,
    wolfCount: room.wolfCountSetting ?? (room.players.length ? defaultWolfCount(room.players.length) : 1),
    maxWolf: maxWolfCount(Math.max(3, room.players.length)),
    talkEndsAt: room.phase === "talk" ? room.talkEndsAt : null,
    votedCount: room.players.filter(p => p.voteFor).length,
    playerCount: room.players.length,
    players: room.players.map(p => ({ id: p.id, name: p.name, score: p.score, isHost: p.id === room.hostId, hasVoted: !!p.voteFor, hasGuessed: !!p.guess })),
    myWord: me && inGame ? me.word : null,
    category: me && inGame && room.pair ? room.pair.category : null,
    myVote: me ? me.voteFor : null,
  };
  // 合言葉そのものはホスト本人にだけ返す（他の参加者には hasPassword のみ）
  if (me && me.id === room.hostId) view.password = room.password;
  if (room.phase === "reversal" && room.reversal) {
    view.reversal = { playerId: room.reversal.playerId, playerName: room.players.find(p => p.id === room.reversal.playerId)?.name };
    if (me && me.id === room.reversal.playerId) view.reversal.choices = room.reversal.choices;
  }
  if (room.phase === "guess" && room.mode === "elf") {
    const elf = room.players.find(p => p.role === "elf");
    const guessers = room.players.filter(p => p.role !== "elf");
    view.guess = {
      elfFound: !!room.elfFound,
      // エルフの正体は「発見できた場合のみ」開示する。未発見なら名前を出さない
      elfName: room.elfFound ? elf?.name || null : null,
      amElf: me ? me.role === "elf" : false,
      choices: me && me.role !== "elf" ? room.guessChoices : null,
      myGuess: me ? me.guess : null,
      guessedCount: guessers.filter(p => p.guess).length,
      guessTotal: guessers.length,
    };
  }
  if (room.phase === "result") {
    view.result = {
      winner: room.winner, reason: room.reason, exiledId: room.exiledId,
      exiledName: room.players.find(p => p.id === room.exiledId)?.name || null,
      citizenWord: room.pair?.citizen, wolfWord: room.pair?.wolf, category: room.pair?.category,
      reversal: room.reversal ? { success: room.reversal.success, picked: room.reversal.picked, playerId: room.reversal.playerId } : null,
      delta: room.lastDelta,
      bonus: room.mode === "elf" ? room.lastBonus : undefined,
      heroes: room.mode === "elf" ? (room.lastHeroes || []).map(id => room.players.find(p => p.id === id)?.name).filter(Boolean) : undefined,
      elfFound: room.mode === "elf" ? !!room.elfFound : undefined,
      elfOutcome: room.mode === "elf" ? room.elfOutcome : undefined,
      suspectedName: room.mode === "elf" ? (room.players.find(p => p.id === room.suspectedId)?.name || null) : undefined,
      elfName: room.mode === "elf" ? (room.players.find(p => p.role === "elf")?.name || null) : undefined,
      players: room.players.map(p => ({ id: p.id, name: p.name, word: p.word, role: p.role, guess: p.guess, score: p.score, delta: room.lastDelta[p.id] || 0, bonus: room.mode === "elf" ? (room.lastBonus[p.id] || null) : undefined })),
    };
  }
  return view;
}

// デバッグ用：秘匿情報を含む完全な内部状態（debug API 専用。通常の画面には絶対に使わない）
export function debugView(room) {
  const voteCounts = {};
  for (const p of room.players) if (p.voteFor) voteCounts[p.voteFor] = (voteCounts[p.voteFor] || 0) + 1;
  return {
    code: room.code, phase: room.phase, mode: room.mode || "wolf", round: room.round,
    hostId: room.hostId, password: room.password, minutes: room.minutes,
    wolfCountSetting: room.wolfCountSetting, pair: room.pair, talkEndsAt: room.talkEndsAt,
    exiledId: room.exiledId, suspectedId: room.suspectedId, elfFound: room.elfFound,
    elfOutcome: room.elfOutcome, guessChoices: room.guessChoices,
    winner: room.winner, reason: room.reason, reversal: room.reversal, scored: room.scored,
    lastDelta: room.lastDelta, lastBonus: room.lastBonus, lastHeroes: room.lastHeroes, voteCounts,
    players: room.players.map(p => ({ id: p.id, name: p.name, token: p.token, word: p.word, role: p.role, voteFor: p.voteFor, voteForName: room.players.find(x => x.id === p.voteFor)?.name || null, guess: p.guess, score: p.score, isBot: !!p.isBot, isHost: p.id === room.hostId })),
  };
}

// デバッグ用：既存ルームのロビーにボットを追加する（名前は既存ボットと重ならない連番）
export function addBots(room, count) {
  if (room.phase !== "lobby") throw new Error("ボット追加はロビーフェーズでのみできます");
  const want = Math.max(1, Math.floor(count) || 4);
  const roomLeft = 12 - room.players.length;
  if (roomLeft <= 0) throw new Error("満員です（12人まで）");
  const n = Math.min(want, roomLeft);
  let maxNum = 0;
  for (const p of room.players) {
    const m = p.isBot && String(p.name).match(/^ボット(\d+)$/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  const added = [];
  for (let i = 1; i <= n; i++) {
    const bot = makePlayer(`ボット${maxNum + i}`, true);
    room.players.push(bot); added.push(bot);
  }
  return added;
}

// デバッグ用：ホストを含む全プレイヤー分を自動で1ステップ進める。何をしたかを文字列で返す
export function debugAllAct(room) {
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  switch (room.phase) {
    case "lobby":
      startRound(room); // 3人未満ならここでエラー（呼び出し側が内容を返す）
      return `ラウンド${room.round}を開始しました（${room.players.length}人）`;
    case "word":
      setPhase(room, "talk");
      return "フェーズを talk（議論）へ進めました";
    case "talk":
      setPhase(room, "vote");
      return "フェーズを vote（投票）へ進めました";
    case "vote": {
      for (const p of [...room.players]) {
        if (room.phase !== "vote") break;
        if (p.voteFor) continue;
        const targets = room.players.filter(x => x.id !== p.id);
        if (targets.length) { try { doVote(room, p, pick(targets).id); } catch (e) { /* 集計で進んだ場合などは無視 */ } }
      }
      return `全員が投票しました → フェーズは ${room.phase} です`;
    }
    case "reversal": {
      const wolf = room.players.find(p => p.id === room.reversal?.playerId);
      if (wolf && room.reversal) doReverse(room, wolf, pick(room.reversal.choices));
      return "追放されたウルフが逆転に挑戦しました";
    }
    case "guess": {
      for (const p of [...room.players]) {
        if (room.phase !== "guess") break;
        if (p.role === "elf" || p.guess) continue;
        try { doGuess(room, p, pick(room.guessChoices)); } catch (e) { /* 完了で進んだ場合などは無視 */ }
      }
      return `全員が予想しました → フェーズは ${room.phase} です`;
    }
    case "result":
      nextRound(room);
      return `次のラウンド（第${room.round}ラウンド）のロビーへ戻しました`;
    default:
      throw new Error(`フェーズ ${room.phase} では自動進行できません`);
  }
}

// デバッグ用：ボット全員に現在フェーズの行動をさせる
export function botsAct(room) {
  const bots = room.players.filter(p => p.isBot);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  for (const bot of bots) {
    try {
      if (room.phase === "vote" && !bot.voteFor) {
        const targets = room.players.filter(p => p.id !== bot.id);
        if (targets.length) doVote(room, bot, pick(targets).id);
      } else if (room.phase === "reversal" && room.reversal && room.reversal.playerId === bot.id) {
        doReverse(room, bot, pick(room.reversal.choices));
      } else if (room.phase === "guess" && room.mode === "elf" && bot.role !== "elf" && !bot.guess) {
        doGuess(room, bot, pick(room.guessChoices));
      }
    } catch (e) { /* フェーズが途中で進んだ場合などは無視 */ }
  }
}

export function passRound(count, wolfCount, mode) {
  const n = Math.max(3, Math.min(12, Math.floor(count) || 3));
  if (mode === "elf") {
    const pair = randomPair();
    const roles = shuffle(["elf", ...Array(n - 1).fill("villager")]);
    return { mode: "elf", category: pair.category, assignments: roles.map(role => ({ role, word: role === "elf" ? pair.citizen : pair.wolf })), guessChoices: makeReversalChoices(pair), reversalChoices: makeReversalChoices(pair), citizenWord: pair.citizen, wolfWord: pair.wolf };
  }
  const pair = randomPair();
  const wc = wolfCount ? clampWolf(wolfCount, n) : defaultWolfCount(n);
  const roles = shuffle([...Array(wc).fill("wolf"), ...Array(n - wc).fill("citizen")]);
  return { mode: "wolf", category: pair.category, assignments: roles.map(role => ({ role, word: role === "wolf" ? pair.wolf : pair.citizen })), reversalChoices: makeReversalChoices(pair), citizenWord: pair.citizen, wolfWord: pair.wolf };
}
export { WORD_PAIRS };
