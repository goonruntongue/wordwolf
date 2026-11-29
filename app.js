// ワードウルフ／ワードエルフ フロントエンド（ポーリング同期 1.5秒）
// このアプリのフレーバーはサーバーが window.WW_FLAVOR に注入する（"wolf" | "elf"、既定 wolf）
const APP_FLAVOR = window.WW_FLAVOR || "wolf";
const IS_ELF = APP_FLAVOR === "elf";
const FLAVOR_INFO = {
  wolf: {
    emoji: "🐺", name: "ワードウルフ", title: "ワードウルフ｜オンライン対戦",
    sub: "みんなと少しだけ違うお題を持つ「ウルフ」を探せ！",
    footer: "3〜12人／市民勝利は市民全員+1点、ウルフ勝利はウルフ全員+2点",
    otherUrl: "https://wordelf.goonruntongue.workers.dev", otherEmoji: "🧝", otherName: "ワードエルフ",
  },
  elf: {
    emoji: "🧝", name: "ワードエルフ", title: "ワードエルフ｜協力型",
    sub: "エルフだけが知る「本当のお題」を、みんなで探して当てよう！",
    footer: "3〜12人／協力型：大成功で全員+2点、成功で全員+1点＋個人ボーナス",
    otherUrl: "https://wordwolf.goonruntongue.workers.dev", otherEmoji: "🐺", otherName: "ワードウルフ",
  },
};
const FI = FLAVOR_INFO[APP_FLAVOR] || FLAVOR_INFO.wolf;
(function applyFlavorChrome() {
  const h1 = document.querySelector("header h1"); if (h1) h1.textContent = `${FI.emoji} ${FI.name}`;
  const sub = document.querySelector("header .sub"); if (sub) sub.textContent = FI.sub;
  const ft = document.querySelector("footer small"); if (ft) ft.textContent = FI.footer;
  document.title = FI.title;
})();
const app = document.getElementById("app");
const THEMES = ["それを使う／行く頻度は？","どんな場面で使う？","好きなところ・嫌いなところは？","値段のイメージは？","子どもの頃の思い出は？","最近いつ使った／行った？","一緒に使うものは？","色や形のイメージは？（お題そのものは言わない）","誰におすすめしたい？","ないと困る度は10点中何点？"];
let S = JSON.parse(localStorage.getItem("ww_session") || "null"); // {code, token, name}
let view = null, pollTimer = null, pass = null;
let talkTheme = null; // トークテーマ例の表示状態（再描画で消えないよう保持し、議論フェーズを離れたらリセット）
let topNotice = null; // トップ画面に一度だけ出すお知らせ（例：部屋が終了しました）
let topTimer = null; // トップ画面表示中の部屋リスト自動更新タイマー

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || "エラーが発生しました"); e.status = r.status; throw e; }
  return j;
}
function saveSession() { S ? localStorage.setItem("ww_session", JSON.stringify(S)) : localStorage.removeItem("ww_session"); }

// ---------- 確認オーバーレイ（汎用） ----------
let confirmResolve = null;
function showConfirm(message) {
  return new Promise(resolve => {
    confirmResolve = resolve;
    const ov = document.getElementById("confirmOverlay");
    if (!ov) return resolve(false);
    document.getElementById("confirmMessage").textContent = message;
    ov.hidden = false;
  });
}
function answerConfirm(ans) {
  const ov = document.getElementById("confirmOverlay");
  if (ov) ov.hidden = true;
  if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(!!ans); }
}

// ---------- 自分がホストの部屋（トップの部屋リストで削除できるように保持） ----------
function getHosted() { try { const l = JSON.parse(localStorage.getItem("ww_hosted") || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } }
function setHosted(list) { localStorage.setItem("ww_hosted", JSON.stringify(list)); }
function rememberHosted(code, token) { const l = getHosted().filter(h => h.code !== code); l.push({ code, token }); setHosted(l); }
function forgetHosted(code) { setHosted(getHosted().filter(h => h.code !== code)); }

// ---------- オンライン ----------
async function createRoom() {
  const name = document.getElementById("name").value.trim(); if (!name) return alert("名前を入力してください");
  const password = document.getElementById("createPass").value.trim();
  try {
    const j = await api("/api/rooms", "POST", { name, password: password || undefined, mode: APP_FLAVOR });
    S = { code: j.code, token: j.token, name }; saveSession(); rememberHosted(j.code, j.token); startPolling();
  } catch (e) { alert(e.message); }
}
async function joinRoom() {
  const name = document.getElementById("name").value.trim();
  const code = document.getElementById("code").value.trim();
  const password = document.getElementById("joinPass").value.trim();
  if (!name || !code) return alert("名前とルームコードを入力してください");
  try {
    const j = await api(`/api/rooms/${code}/join`, "POST", { name, password: password || undefined });
    S = { code: j.code, token: j.token, name }; saveSession(); startPolling();
  } catch (e) { alert(e.message); }
}
async function post(action, body = {}) {
  try { view = await api(`/api/rooms/${S.code}/${action}`, "POST", { token: S.token, ...body }); render(); }
  catch (e) { alert(e.message); }
}
function startPolling() {
  clearInterval(pollTimer); clearInterval(topTimer); topTimer = null;
  const tick = async () => {
    try {
      view = await api(`/api/rooms/${S.code}?token=${encodeURIComponent(S.token)}`);
      if (view.me?.name && S.name !== view.me.name) { S.name = view.me.name; saveSession(); }
      render();
    } catch (e) {
      if (e.status === 404) return onRoomClosed(); // ホスト退出・期限切れ等で部屋が無くなった
      /* それ以外は次回再試行 */
    }
  };
  tick(); pollTimer = setInterval(tick, 1500);
}
function onRoomClosed() {
  topNotice = "部屋が終了しました";
  S = null; view = null; saveSession(); clearInterval(pollTimer);
  renderTop();
}
function leave() { if (S) forgetHosted(S.code); S = null; view = null; saveSession(); clearInterval(pollTimer); renderTop(); }
// 🚪 退出ボタン：確認してからサーバーへ退出を伝える（ホストが退出すると部屋が終了する）
async function confirmLeave() {
  if (!S || !view) return;
  const msg = view.isHost
    ? "あなたはホストです。退出すると部屋が終了し、全員が退出になります。よろしいですか？"
    : "ゲームから退出しますか？";
  if (!(await showConfirm(msg))) return;
  try { await api(`/api/rooms/${S.code}/leave`, "POST", { token: S.token }); } catch (e) { /* 部屋が既に無い場合もトップへ戻る */ }
  leave();
}
// 🚪 1台回し：トップへ戻るだけ（サーバー状態なし）
async function confirmLeavePass() {
  if (!(await showConfirm("ゲームをやめてトップに戻りますか？"))) return;
  pass = null; renderTop();
}
// ルーム画面の全フェーズ共通ヘッダー（部屋情報＋🚪ボタン）
function roomBar(v) {
  return `<div class="room-bar"><span>🏠 ルーム ${esc(v.code)}／第${v.round}ラウンド／${v.playerCount}人</span><button type="button" class="door-btn" title="退出する" onclick="confirmLeave()">🚪</button></div>`;
}

function renderTop() {
  const q = new URLSearchParams(location.search).get("room") || "";
  const notice = topNotice; topNotice = null; // 一度だけ表示する
  app.innerHTML = `${notice ? `<div class="card center"><p>🏠 <b>${esc(notice)}</b></p><p class="small muted">ホストが部屋を終了したか、作成から24時間たって自動削除されました。</p></div>` : ""}<div class="card">
    <p class="center">${FI.emoji} <b>${FI.name}（${IS_ELF ? "協力型" : "対立型"}）</b></p>
    <p class="small muted center">${IS_ELF ? "エルフ1人だけが「本当のお題」を知っていて、他の全員は少しズレたお題を持っています。みんなで話してエルフを見つけ、最後に全員で本当のお題を当てる協力ゲームです。" : "少数派（ウルフ）だけ少し違うお題を持っています。話し合いでウルフを見つけましょう。"}</p>
    <label>あなたの名前</label><input id="name" placeholder="例：むらかみ" maxlength="20">
    <label>合言葉（任意・ルームを作るとき）</label><input id="createPass" placeholder="空欄なら合言葉なし" maxlength="50">
    <button onclick="createRoom()">ルームを作る（ホスト）</button>
    <hr><label>ルームコード（6桁）</label><input id="code" inputmode="numeric" placeholder="123456" maxlength="6" value="${esc(q)}">
    <label>合言葉（必要な場合）</label><input id="joinPass" placeholder="合言葉つきルームは入力" maxlength="50">
    <button class="secondary" onclick="joinRoom()">コードで参加</button>
    <hr><button class="secondary" onclick="startPassSetup()">📱 1台で回して遊ぶ</button>
    <button class="secondary" onclick="openIntro()">🎬 イントロ・あそびかた</button>
    <p class="small muted">その場に集まったみんなで遊ぶのが基本。リンクを送ればリモート参加もできます。</p>
    <p class="small muted center">${FI.otherEmoji} もう一方のゲームはこちら → <a href="${FI.otherUrl}">${FI.otherName}</a></p></div>
    <div class="card"><p class="center">🏠 <b>現在開かれている部屋</b></p>
    <div id="roomList"><p class="small muted center">読み込み中…</p></div>
    <p class="small muted center">部屋は作成から24時間で自動的に削除されます。</p></div>`;
  loadRoomList();
  clearInterval(topTimer);
  topTimer = setInterval(() => { if (!S && !pass) loadRoomList(); else { clearInterval(topTimer); topTimer = null; } }, 30000);
}

// ---------- トップ画面の部屋リスト ----------
function formatRemaining(expiresAt) {
  const ms = Math.max(0, expiresAt - Date.now());
  const h = Math.floor(ms / 3600000), min = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `あと${h}時間${min}分` : `あと${min}分`;
}
async function loadRoomList() {
  const el = document.getElementById("roomList");
  if (!el) return;
  try {
    const j = await api("/api/rooms");
    paintRoomList(j.rooms || []);
  } catch (e) { /* 取得できないときは表示をそのままにする */ }
}
function paintRoomList(rooms) {
  const el = document.getElementById("roomList");
  if (!el) return;
  // リストに無い自分ホスト部屋の記録は掃除する
  const codes = new Set(rooms.map(r => r.code));
  const hosted = getHosted();
  const kept = hosted.filter(h => codes.has(h.code));
  if (kept.length !== hosted.length) setHosted(kept);
  const hostedCodes = new Set(kept.map(h => h.code));
  if (!rooms.length) { el.innerHTML = `<p class="small muted center">いま開かれている部屋はありません</p>`; return; }
  el.innerHTML = rooms.map(r => `<div class="room-row"><span>${r.mode === "elf" ? "🧝" : "🐺"} <b>${esc(r.hostName)}</b> さんの部屋<br><span class="meta">コード ${esc(r.code)}／${r.playerCount}人参加中／${formatRemaining(r.expiresAt)}で自動削除</span></span>${hostedCodes.has(r.code) ? `<button type="button" class="secondary small-btn" onclick="confirmDeleteRoom('${esc(r.code)}')">削除</button>` : ""}</div>`).join("");
}
async function confirmDeleteRoom(code) {
  const mine = getHosted().find(h => h.code === code);
  if (!mine) return;
  if (!(await showConfirm("部屋を削除しますか？参加者は全員退出になります"))) return;
  try {
    await api(`/api/rooms/${code}`, "DELETE", { token: mine.token });
    forgetHosted(code);
  } catch (e) {
    if (e.status === 404 || e.status === 403) forgetHosted(code); // 既に無い・権限が無い記録は掃除する
    else return alert(e.message);
  }
  loadRoomList();
}
function playerList(v, extra = "") {
  return `<ul class="players">${v.players.map(p => `<li><span>${esc(p.name)} ${p.isHost ? '<span class="badge">ホスト</span>' : ""} ${extra === "vote" && p.hasVoted ? "✅" : ""}</span><span>${p.score}点</span></li>`).join("")}</ul>`;
}
function render() {
  if (pass) return renderPass();
  if (!S || !view) return renderTop();
  const v = view;
  if (v.phase !== "talk") talkTheme = null;
  if (v.phase === "lobby") {
    const link = `${location.origin}${location.pathname}?room=${v.code}`;
    app.innerHTML = `<div class="card"><p class="center muted">ルームコード</p><div class="code">${v.code}</div>
      <p class="center">${v.mode === "elf" ? "🧝 <b>ワードエルフ（協力型）</b>" : "🐺 <b>ワードウルフ（対立型）</b>"}</p>
      <p class="small muted">${v.mode === "elf" ? "エルフ1人だけが「本当のお題」を知っていて、他の全員は少しズレたお題を持っています。みんなで話してエルフを見つけ、最後に全員で本当のお題を当てましょう。全員で協力して得点するゲームです。" : "少数派（ウルフ）だけ少し違うお題を持っています。話し合いでウルフを見つけましょう。"}</p>
      ${v.hasPassword ? `<p class="center">🔒 合言葉つきルーム${v.isHost && v.password ? `／合言葉：<b>${esc(v.password)}</b>（ホストだけに表示）` : ""}</p>` : ""}
      <button class="secondary" onclick="navigator.clipboard.writeText('${link}').then(()=>alert('参加リンクをコピーしました'))">参加リンクをコピー</button>
      ${v.hasPassword ? `<p class="small muted center">※合言葉はリンクに含まれません。参加者には別途、口頭やメッセージで伝えてください。</p>` : ""}
      <p class="center">第${v.round}ラウンド／${v.playerCount}人参加中（3〜12人）</p>${playerList(v)}</div>
      ${v.isHost ? `<div class="card">${v.mode === "elf" ? `<p class="small muted">🧝 エルフは常に1人です</p><input id="wc" type="hidden" value="${v.wolfCount}">` : `<label>ウルフの数（最大${v.maxWolf}人）</label>
        <input id="wc" type="number" min="1" max="${v.maxWolf}" value="${v.wolfCount}">`}
        <label>議論時間</label><select id="mins"><option ${v.minutes===3?"selected":""}>3</option><option ${v.minutes===5?"selected":""}>5</option><option ${v.minutes===7?"selected":""}>7</option></select>
        <button class="secondary" onclick="saveSettings()">設定を保存</button>
        <button ${v.playerCount < 3 ? "disabled" : ""} onclick="post('start')">ゲームスタート</button>
        ${v.playerCount < 3 ? '<p class="small muted">あと' + (3 - v.playerCount) + '人でスタートできます</p>' : ""}</div>`
      : `<div class="card center muted">ホストがスタートするのを待っています…</div>`}
      <button class="secondary" onclick="confirmLeave()">退出する</button>`;
  } else if (v.phase === "word") {
    app.innerHTML = `<div class="card center"><p class="small muted">カテゴリ：${esc(v.category)}</p><p class="word-label">あなたのお題：</p><div class="word">${esc(v.myWord)}</div>
      <p class="small muted">${v.mode === "elf" ? "自分がエルフかどうかは分かりません。もしかしたら、あなたのお題だけが「本当のお題」かもしれません。" : "自分が市民かウルフかは分かりません。周りに見せないでください。"}</p></div>
      ${v.isHost ? `<button onclick="post('phase',{phase:'talk'})">議論をはじめる（全員）</button>` : `<div class="card center muted">ホストが議論をはじめるのを待っています…</div>`}`;
  } else if (v.phase === "talk") {
    app.innerHTML = `<div class="card"><p class="center">議論タイム</p><div class="timer" id="timer">--:--</div>
      <p class="center muted small">カテゴリ：${esc(v.category)}</p><p class="center word-label">あなたのお題：</p><div class="word talk-word">${esc(v.myWord)}</div>
      <div class="card" id="theme"><p class="center muted">トークテーマ例</p><p class="center" id="themeText">${talkTheme ? esc(talkTheme) : "ボタンを押すと例が出ます"}</p><button class="secondary" id="themeBtn" onclick="showTheme()">${talkTheme ? "別のテーマにする" : "テーマをランダム表示"}</button>${talkTheme ? `<button class="secondary" id="themeHideBtn" onclick="hideTheme()">隠す</button>` : ""}</div></div>
      <div class="card warn"><b>🚫 以下のことは禁止です</b><p class="small">・お題そのものを言うこと<br>・文字数や読み方を聞く・答えること</p></div>
      ${v.isHost ? `<button onclick="post('phase',{phase:'vote'})">投票へ進める（全員）</button>` : `<div class="card center muted">時間になったらホストが投票へ進めます</div>`}`;
    updateTimer();
  } else if (v.phase === "vote") {
    app.innerHTML = v.myVote
      ? `<div class="card center"><p>投票しました ✅</p><p class="muted">投票済み ${v.votedCount} / ${v.playerCount} 人</p><p class="small muted">全員の投票が終わると結果に進みます</p></div>`
      : `<div class="card"><p class="center"><b>${v.mode === "elf" ? "エルフだと思う人を選んでください" : "誰がウルフだと思う？"}</b>（自分には投票できません）</p>
         ${v.players.filter(p => p.id !== v.me.id).map(p => `<button class="secondary" onclick="post('vote',{targetId:'${p.id}'})">${esc(p.name)} に投票</button>`).join("")}
         <p class="small muted">投票済み ${v.votedCount} / ${v.playerCount} 人</p></div>`;
  } else if (v.phase === "guess") {
    const g = v.guess || {};
    if (g.amElf) {
      app.innerHTML = `<div class="card center"><p>🧝 <b>あなたはエルフでした！</b></p>
        ${g.elfFound ? `<p>みんなに見つけてもらえました！<br><b>エルフはヒントを出してOKです</b>。みんなが「本当のお題」を当てるのを見守ってください。</p>` : `<p>みんなにはまだ見つかっていません。<br>正体がバレないよう、ヒントは出さずに見守ってください。</p>`}
        <p class="muted">予想済み ${g.guessedCount} / ${g.guessTotal} 人</p></div>`;
    } else if (g.myGuess) {
      app.innerHTML = `<div class="card center"><p>予想しました ✅（${esc(g.myGuess)}）</p><p class="muted">予想済み ${g.guessedCount} / ${g.guessTotal} 人</p><p class="small muted">全員が予想すると結果に進みます</p></div>`;
    } else {
      app.innerHTML = `<div class="card center"><p>🎯 <b>最終予想：本当のお題はどれ？</b></p>
        ${g.elfFound ? `<p>エルフは <b>${esc(g.elfName)}</b> さんでした！<br><b>エルフはヒントを出してOKです</b>。よく聞いてから選んでください。</p>` : `<p>エルフは見つかりませんでした…。話し合いを思い出して当てましょう。</p>`}
        ${(g.choices || []).map(c => `<button class="secondary" onclick="post('guess',{word:'${esc(c)}'})">${esc(c)}</button>`).join("")}
        <p class="small muted">予想済み ${g.guessedCount} / ${g.guessTotal} 人</p></div>`;
    }
  } else if (v.phase === "reversal") {
    if (v.reversal?.choices) {
      app.innerHTML = `<div class="card center"><p>🎯 <b>大逆転チャンス！</b></p><p>あなたは追放されましたが、実はウルフでした。<br>市民のお題を当てれば逆転勝ち（ウルフ+2点）です！</p>
        ${v.reversal.choices.map(c => `<button class="secondary" onclick="post('reverse',{word:'${esc(c)}'})">${esc(c)}</button>`).join("")}</div>`;
    } else {
      app.innerHTML = `<div class="card center"><p>${esc(v.reversal?.playerName || "")} さんが追放されました…</p><p class="muted">もしかしてウルフ？ 大逆転チャンスの結果を待っています…</p></div>`;
    }
  } else if (v.phase === "result" && v.mode === "elf") {
    const r = v.result;
    const outcomeText = { great: "🌟 大成功！", success: "🎉 成功！", fail: "💦 残念、失敗…" }[r.elfOutcome] || "";
    const roleLabel = role => role === "elf" ? '<span class="badge">エルフ</span>' : "みんな";
    app.innerHTML = `<div class="card"><p class="win">${outcomeText}</p>
      <p class="center">${r.elfFound ? `エルフ（${esc(r.elfName)}さん）を見つけられました！` : `エルフは ${esc(r.elfName)} さんでした（見つけられず）`}</p>
      <p class="center">本当のお題：<b>${esc(r.citizenWord)}</b>（${esc(r.category)}）／ズレたお題：<b>${esc(r.wolfWord)}</b></p>
      <p class="center small muted">${r.elfOutcome === "great" ? "エルフ発見＋過半数が正解 → 全員+2点" : r.elfOutcome === "success" ? "過半数が正解 → 全員+1点" : "過半数が当てられませんでした → チーム点なし"}</p>
      ${r.heroes?.length ? `<p class="center">⭐ 今回の立役者：<b>${r.heroes.map(h => esc(h)).join("さん、")}さん</b></p>` : ""}
      <table><tr><th>名前</th><th>お題</th><th>役職</th><th>予想</th><th>今回</th><th>合計</th></tr>
      ${r.players.map(p => { const b = p.bonus; const parts = b ? [["チーム", b.team], ["発見", b.find], ["的中", b.hit], ["誘導", b.guide]].filter(x => x[1] > 0).map(x => `${x[0]}+${x[1]}`).join("、") : ""; return `<tr><td>${esc(p.name)}</td><td>${esc(p.word)}</td><td>${roleLabel(p.role)}</td><td>${p.role === "elf" ? "―" : esc(p.guess || "―") + (p.guess === r.citizenWord ? " ⭕" : " ❌")}</td><td>+${p.delta}${parts ? `<br><span class="small muted">${parts}</span>` : ""}</td><td>${p.score}点</td></tr>`; }).join("")}</table></div>
      ${v.isHost ? `<button onclick="post('next')">次のラウンドへ（ロビーに戻る）</button>` : `<div class="card center muted">ホストが次のラウンドを始めるのを待っています…</div>`}
      <button class="secondary" onclick="confirmLeave()">退出する</button>`;
  } else if (v.phase === "result") {
    const r = v.result;
    const reasonText = { tie: "同点トップのためウルフの逃げ切り勝ち！", citizen_exiled: "追放されたのは市民でした。ウルフの逃げ切り勝ち！", reversal_success: "ウルフが市民のお題を当てて大逆転勝ち！", reversal_fail: "ウルフは市民のお題を当てられませんでした。市民の勝ち！" }[r.reason] || "";
    app.innerHTML = `<div class="card"><p class="win">${r.winner === "citizen" ? "🎉 市民の勝ち！" : "🐺 ウルフの勝ち！"}</p>
      <p class="center">${esc(reasonText)}</p>
      <p class="center">市民のお題：<b>${esc(r.citizenWord)}</b>／ウルフのお題：<b>${esc(r.wolfWord)}</b>（${esc(r.category)}）</p>
      <table><tr><th>名前</th><th>お題</th><th>役職</th><th>今回</th><th>合計</th></tr>
      ${r.players.map(p => `<tr><td>${esc(p.name)}${p.id === r.exiledId ? "（追放）" : ""}</td><td>${esc(p.word)}</td><td>${p.role === "wolf" ? '<span class="badge wolf">ウルフ</span>' : "市民"}</td><td>+${p.delta}</td><td>${p.score}点</td></tr>`).join("")}</table></div>
      ${v.isHost ? `<button onclick="post('next')">次のラウンドへ（ロビーに戻る）</button>` : `<div class="card center muted">ホストが次のラウンドを始めるのを待っています…</div>`}
      <button class="secondary" onclick="confirmLeave()">退出する</button>`;
  }
  // 全フェーズ共通：先頭にルーム情報バー（🚪退出ボタン）を差し込む
  if (app.firstChild) { const bar = document.createElement("div"); bar.innerHTML = roomBar(v); app.prepend(bar.firstChild); }
}
function saveSettings() { post("settings", { wolfCount: Number(document.getElementById("wc").value), minutes: Number(document.getElementById("mins").value) }); }
function paintTheme() {
  const t = document.getElementById("themeText"); if (!t) return;
  t.textContent = talkTheme ?? "ボタンを押すと例が出ます";
  const b = document.getElementById("themeBtn"); if (b) b.textContent = talkTheme ? "別のテーマにする" : "テーマをランダム表示";
  const h = document.getElementById("themeHideBtn");
  if (talkTheme && !h) { const btn = document.createElement("button"); btn.className = "secondary"; btn.id = "themeHideBtn"; btn.textContent = "隠す"; btn.onclick = hideTheme; b?.after(btn); }
  if (!talkTheme && h) h.remove();
}
function showTheme() {
  let next = THEMES[Math.floor(Math.random() * THEMES.length)];
  if (talkTheme && THEMES.length > 1) while (next === talkTheme) next = THEMES[Math.floor(Math.random() * THEMES.length)];
  talkTheme = next; // 次にタップするまで表示し続ける（自動では戻らない）
  paintTheme();
}
function hideTheme() { talkTheme = null; paintTheme(); }
function updateTimer() {
  const el = document.getElementById("timer"); if (!el || !view?.talkEndsAt) return;
  const left = Math.max(0, Math.floor((view.talkEndsAt - Date.now()) / 1000));
  el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  if (left > 0) setTimeout(updateTimer, 500);
}
setInterval(updateTimer, 1000);

// ---------- 1台回しモード ----------
function startPassSetup() {
  pass = { step: "setup" };
  app.innerHTML = `<div class="room-bar"><span>📱 1台回しモード</span><button type="button" class="door-btn" title="トップに戻る" onclick="confirmLeavePass()">🚪</button></div><div class="card"><h2>1台で回して遊ぶ</h2>
    <p class="center">${FI.emoji} <b>${FI.name}（${IS_ELF ? "協力型" : "対立型"}）</b></p>
    <label>人数（3〜12）</label><input id="pcount" type="number" min="3" max="12" value="5">
    ${IS_ELF ? `<p class="small muted">🧝 エルフは常に1人です</p><input id="pwolf" type="hidden" value="1">` : `<label>ウルフの数</label><input id="pwolf" type="number" min="1" value="1">`}
    <label>名前（カンマ区切り・空欄なら自動）</label><input id="pnames" placeholder="A,B,C,D,E">
    <button onclick="beginPass()">割り当てを作る</button>
    <button class="secondary" onclick="pass=null;renderTop()">戻る</button></div>`;
}
async function beginPass(namesOverride) {
  const count = Number(document.getElementById("pcount")?.value || pass.count);
  const wolf = Number(document.getElementById("pwolf")?.value || pass.wolfCount || 1);
  const mode = APP_FLAVOR;
  let names = namesOverride || (document.getElementById("pnames")?.value || "").split(",").map(s => s.trim()).filter(Boolean);
  while (names.length < count) names.push(`プレイヤー${names.length + 1}`);
  const j = await api("/api/pass-round", "POST", { count, wolfCount: wolf, mode });
  if (!pass.scores) pass.scores = Array(count).fill(0);
  pass = { ...pass, step: "confirm", idx: 0, show: false, names, assignments: j.assignments, category: j.category, reversalChoices: j.reversalChoices, guessChoices: j.guessChoices, citizenWord: j.citizenWord, wolfWord: j.wolfWord, votes: {}, guesses: {}, count, wolfCount: wolf, mode, vi: 0, gi: 0, elfFound: null, elfOutcome: null, bonus: null, heroes: [] };
  renderPass();
}
// 1台回しの各画面にも🚪ボタン（トップへ戻る）を常時出す
function renderPass() {
  renderPassScreen();
  if (pass && app.firstChild) {
    const bar = document.createElement("div");
    bar.innerHTML = `<div class="room-bar"><span>📱 1台回しモード</span><button type="button" class="door-btn" title="トップに戻る" onclick="confirmLeavePass()">🚪</button></div>`;
    app.prepend(bar.firstChild);
  }
}
function renderPassScreen() {
  const p = pass; if (!p) return;
  if (p.step === "confirm") {
    const a = p.assignments[p.idx];
    app.innerHTML = p.show
      ? `<div class="card center"><p class="small muted">カテゴリ：${esc(p.category)}</p><p class="word-label">${esc(p.names[p.idx])} さんのお題：</p><div class="word">${esc(a.word)}</div><button onclick="pass.show=false;pass.idx++;if(pass.idx>=pass.count){pass.step='talk';pass.endsAt=Date.now()+5*60*1000}renderPass()">隠して${p.idx + 1 >= p.count ? "議論へ" : "次の人へ"}</button></div>`
      : `<div class="card center"><p>📱 端末を回してください</p><h2>${esc(p.names[p.idx])} さんの番です</h2><button onclick="pass.show=true;renderPass()">タップでワード表示</button></div>`;
  } else if (p.step === "talk") {
    const left = Math.max(0, Math.floor((p.endsAt - Date.now()) / 1000));
    app.innerHTML = `<div class="card"><p class="center">議論タイム（5分）</p><div class="timer">${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}</div>
      <div class="card warn"><b>🚫 以下のことは禁止です</b><p class="small">・お題そのものを言うこと<br>・文字数や読み方を聞くこと</p></div>
      <button onclick="pass.step='vote';renderPass()">投票へ進む</button></div>`;
    if (left > 0) setTimeout(() => { if (pass?.step === "talk") renderPass(); }, 1000);
  } else if (p.step === "vote") {
    const vi = p.vi;
    app.innerHTML = `<div class="card center"><h2>${esc(p.names[vi])} さんの投票</h2><p class="muted">${p.mode === "elf" ? "エルフだと思う人を選んでください（秘密投票）" : "誰がウルフだと思う？（秘密投票）"}</p>
      ${p.names.map((n, i) => i === vi ? "" : `<button class="secondary" onclick="pass.votes[${vi}]=${i};pass.vi++;if(pass.vi>=pass.count)finishPassVote();renderPass()">${esc(n)} に投票</button>`).join("")}</div>`;
  } else if (p.step === "guess") {
    const elfIdx = p.assignments.findIndex(a => a.role === "elf");
    const order = p.names.map((_, i) => i).filter(i => i !== elfIdx);
    const gi = order[p.gi];
    app.innerHTML = `<div class="card center"><h2>${esc(p.names[gi])} さんの最終予想</h2>
      ${p.gi === 0 ? `<p>${p.elfFound ? `エルフは <b>${esc(p.names[elfIdx])}</b> さんでした！<b>エルフはヒントを出してOKです</b>。` : "エルフは見つかりませんでした…。"}</p>` : ""}
      <p class="muted">本当のお題はどれ？（秘密予想）</p>
      ${p.guessChoices.map(c => `<button class="secondary" onclick="pass.guesses[${gi}]='${esc(c)}';pass.gi++;if(pass.gi>=${order.length})finishPassGuess();renderPass()">${esc(c)}</button>`).join("")}</div>`;
  } else if (p.step === "reversal") {
    app.innerHTML = `<div class="card center"><p>🎯 ${esc(p.names[p.exiled])} さんはウルフでした！大逆転チャンス</p><p>市民のお題はどれ？</p>
      ${p.reversalChoices.map(c => `<button class="secondary" onclick="finishPassReversal('${esc(c)}')">${esc(c)}</button>`).join("")}</div>`;
  } else if (p.step === "result" && p.mode === "elf") {
    const outcomeText = { great: "🌟 大成功！", success: "🎉 成功！", fail: "💦 残念、失敗…" }[p.elfOutcome] || "";
    app.innerHTML = `<div class="card"><p class="win">${outcomeText}</p>
      <p class="center">${esc(p.reasonText)}</p><p class="center">本当のお題：<b>${esc(p.citizenWord)}</b>／ズレたお題：<b>${esc(p.wolfWord)}</b></p>
      ${p.heroes?.length ? `<p class="center">⭐ 今回の立役者：<b>${p.heroes.map(h => esc(h)).join("さん、")}さん</b></p>` : ""}
      <table><tr><th>名前</th><th>お題</th><th>役職</th><th>予想</th><th>今回</th><th>合計</th></tr>
      ${p.names.map((n, i) => { const b = p.bonus?.[i]; const parts = b ? [["チーム", b.team], ["発見", b.find], ["的中", b.hit], ["誘導", b.guide]].filter(x => x[1] > 0).map(x => `${x[0]}+${x[1]}`).join("、") : ""; return `<tr><td>${esc(n)}</td><td>${esc(p.assignments[i].word)}</td><td>${p.assignments[i].role === "elf" ? "エルフ" : "みんな"}</td><td>${p.assignments[i].role === "elf" ? "―" : esc(p.guesses[i] || "―") + (p.guesses[i] === p.citizenWord ? " ⭕" : " ❌")}</td><td>${b ? `+${b.total}` : "―"}${parts ? `<br><span class="small muted">${parts}</span>` : ""}</td><td>${p.scores[i]}点</td></tr>`; }).join("")}</table></div>
      <button onclick="beginPassNext()">次のラウンド</button><button class="secondary" onclick="pass=null;renderTop()">トップへ戻る</button>`;
  } else if (p.step === "result") {
    app.innerHTML = `<div class="card"><p class="win">${p.winner === "citizen" ? "🎉 市民の勝ち！" : "🐺 ウルフの勝ち！"}</p>
      <p class="center">${esc(p.reasonText)}</p><p class="center">市民：<b>${esc(p.citizenWord)}</b>／ウルフ：<b>${esc(p.wolfWord)}</b></p>
      <table><tr><th>名前</th><th>お題</th><th>役職</th><th>合計</th></tr>
      ${p.names.map((n, i) => `<tr><td>${esc(n)}${i === p.exiled ? "（追放）" : ""}</td><td>${esc(p.assignments[i].word)}</td><td>${p.assignments[i].role === "wolf" ? "ウルフ" : "市民"}</td><td>${p.scores[i]}点</td></tr>`).join("")}</table></div>
      <button onclick="beginPassNext()">次のラウンド</button><button class="secondary" onclick="pass=null;renderTop()">トップへ戻る</button>`;
  }
}
function finishPassVote() {
  const counts = {}; Object.values(pass.votes).forEach(t => counts[t] = (counts[t] || 0) + 1);
  const max = Math.max(...Object.values(counts)); const tops = Object.keys(counts).filter(k => counts[k] === max).map(Number);
  if (pass.mode === "elf") {
    pass.elfFound = tops.length === 1 && pass.assignments[tops[0]].role === "elf";
    pass.gi = 0; pass.guesses = {}; pass.step = "guess";
    return;
  }
  if (tops.length > 1) { pass.exiled = null; return finishPass("wolf", "同点トップのためウルフの逃げ切り勝ち！"); }
  pass.exiled = tops[0];
  if (pass.assignments[tops[0]].role === "wolf") { pass.step = "reversal"; }
  else finishPass("wolf", "追放されたのは市民でした。ウルフの逃げ切り勝ち！");
}
function finishPassGuess() {
  const guessers = pass.assignments.map((a, i) => i).filter(i => pass.assignments[i].role !== "elf");
  const correct = guessers.filter(i => pass.guesses[i] === pass.citizenWord).length;
  const majority = correct * 2 > guessers.length;
  let team = 0;
  if (majority && pass.elfFound) { pass.elfOutcome = "great"; team = 2; }
  else if (majority) { pass.elfOutcome = "success"; team = 1; }
  else pass.elfOutcome = "fail";
  // 個人ボーナス（オンライン版と同ルール）：発見／的中（成否に関係なく付ける）／誘導（発見＋大成功のエルフのみ）
  const elfIdx = pass.assignments.findIndex(a => a.role === "elf");
  pass.bonus = pass.assignments.map((a, i) => {
    const find = pass.elfFound && pass.votes[i] === elfIdx ? 1 : 0;
    const hit = a.role !== "elf" && pass.guesses[i] === pass.citizenWord ? 1 : 0;
    const guide = a.role === "elf" && pass.elfFound && pass.elfOutcome === "great" ? 1 : 0;
    const bonus = find + hit + guide;
    return { team, find, hit, guide, bonus, total: team + bonus };
  });
  pass.scores = pass.scores.map((s, i) => s + pass.bonus[i].total);
  const maxBonus = Math.max(...pass.bonus.map(b => b.bonus));
  pass.heroes = maxBonus > 0 ? pass.names.filter((_, i) => pass.bonus[i].bonus === maxBonus) : [];
  pass.reasonText = pass.elfOutcome === "great" ? "エルフ発見＋過半数が正解 → 全員+2点" : pass.elfOutcome === "success" ? "過半数が正解 → 全員+1点" : "過半数が当てられませんでした → チーム点なし";
  pass.step = "result";
}
function finishPassReversal(word) {
  if (word === pass.citizenWord) finishPass("wolf", "ウルフが市民のお題を当てて大逆転勝ち！");
  else finishPass("citizen", "ウルフは当てられませんでした。市民の勝ち！");
  renderPass();
}
function finishPass(winner, reasonText) {
  pass.assignments.forEach((a, i) => { if (winner === "citizen" && a.role === "citizen") pass.scores[i] += 1; if (winner === "wolf" && a.role === "wolf") pass.scores[i] += 2; });
  pass.winner = winner; pass.reasonText = reasonText; pass.step = "result";
}
function beginPassNext() { const names = pass.names; beginPass(names); }

window.createRoom = createRoom; window.joinRoom = joinRoom; window.post = post; window.leave = leave;
window.answerConfirm = answerConfirm; window.showConfirm = showConfirm;
window.confirmLeave = confirmLeave; window.confirmLeavePass = confirmLeavePass; window.confirmDeleteRoom = confirmDeleteRoom;
window.saveSettings = saveSettings; window.showTheme = showTheme; window.hideTheme = hideTheme; window.startPassSetup = startPassSetup; window.beginPass = beginPass; window.renderPass = renderPass; window.finishPassReversal = finishPassReversal; window.beginPassNext = beginPassNext;
Object.defineProperty(window, "pass", { get: () => pass, set: v => { pass = v; } });

// デバッグ等：?room=CODE&token=TOKEN で開いたらそのプレイヤーとして入室
(function initFromUrl() {
  const q = new URLSearchParams(location.search);
  const room = q.get("room"), token = q.get("token");
  if (room && token) S = { code: room, token, name: "" };
  if (S) { saveSession(); startPolling(); } else renderTop();
  // 初回訪問時のイントロ自動表示は、INTRO_SLIDES 定義後のファイル末尾で行う（ここで呼ぶと未初期化エラーになる）
})();

// ---------- イントロ（オープニング＋あそびかたスライド） ----------
const INTRO_VIDEOS = {
  wolf: { portrait: "https://flashmelody.sakura.ne.jp/wordwolf/opening-wolf.mp4", wide: "https://flashmelody.sakura.ne.jp/wordwolf/opening-wolf-wide.mp4" },
  elf: { portrait: "https://flashmelody.sakura.ne.jp/wordwolf/opening-elf.mp4", wide: "https://flashmelody.sakura.ne.jp/wordwolf/opening-elf-wide.mp4" },
};
// 縦長・横長の2本を用意し、画面の向き（CSSメディアクエリ）で表示を切り替える。読み込むのは表示中の一方だけ。
const introVideoTag = kind => `<video class="intro-video v-portrait" muted loop playsinline controls preload="none" poster="icon-${APP_FLAVOR}-512.png" data-intro-video data-orient="portrait" data-src="${INTRO_VIDEOS[kind].portrait}"></video><video class="intro-video v-wide" muted loop playsinline controls preload="none" poster="icon-${APP_FLAVOR}-512.png" data-intro-video data-orient="wide" data-src="${INTRO_VIDEOS[kind].wide}"></video><p class="small muted center">🔊 動画の音量ボタンで、ナレーションが聞けます</p>`;
function syncIntroVideos() {
  const mount = document.getElementById("introMount"); if (!mount) return;
  const wide = window.matchMedia("(orientation: landscape)").matches;
  mount.querySelectorAll("video[data-intro-video]").forEach(vid => {
    const use = (vid.dataset.orient === "wide") === wide;
    if (use) {
      if (!vid.getAttribute("src")) {
        vid.src = vid.dataset.src; vid.load();
        // iOSでは load() と同じタイミングの play() が読み込みを止めることがあるため、再生可能になってから再生する
        vid.addEventListener("canplay", () => vid.play?.().catch(() => {}), { once: true });
        // 読み込みが止まったままなら一度だけ読み直す
        setTimeout(() => {
          if (vid.isConnected && vid.getAttribute("src") && vid.readyState < 2 && !vid.dataset.retried) {
            vid.dataset.retried = "1"; vid.load();
            vid.addEventListener("canplay", () => vid.play?.().catch(() => {}), { once: true });
          }
        }, 4000);
      } else {
        vid.play?.().catch(() => {});
      }
    } else { vid.pause?.(); }
  });
}
window.matchMedia("(orientation: landscape)").addEventListener?.("change", () => {
  const el = document.getElementById("intro");
  if (el && !el.hidden) syncIntroVideos();
});
// 最終スライド（共通）：もう一方のアプリへのリンク付き
const introFinalSlide = () => ({
  html: `<div class="intro-slide-inner center">
    <div class="intro-final-emoji floaty">${FI.emoji}</div>
    <h2 class="intro-title pop-in">準備はOK？</h2>
    <p class="intro-lead fade-up">ルームを作ってコードを共有すれば、<br>すぐに始められます（3〜12人）。</p>
    <button onclick="closeIntro()">🎮 さっそくはじめる</button>
    <button class="secondary" onclick="introGo(0)">最初から見る</button>
    <p class="fade-up">${FI.otherEmoji} もう一方のゲームはこちら → <a href="${FI.otherUrl}">${FI.otherName}</a></p>
    <p class="small muted">このイントロは、トップ画面の「🎬 イントロ・あそびかた」からいつでも見られます。</p></div>`
});
const WOLF_INTRO_SLIDES = [
  { // 1. 表紙（ウルフ）
    html: `<div class="intro-slide-inner center">${introVideoTag("wolf")}
      <h2 class="intro-title pop-in">🐺 ワードウルフ</h2>
      <p class="intro-lead fade-up">みんなと少しだけ違うお題を持つ<br>「ウルフ」を探すゲームです。</p>
      <p class="small muted">「つぎへ」で読み進められます。</p></div>`
  },
  { // 2. ウルフ説明1：お題が配られる
    html: `<div class="intro-slide-inner center"><h2 class="intro-title">① お題が配られます</h2>
      <div class="intro-cards">
        <div class="mini-card deal" style="animation-delay:.05s">コーヒー</div>
        <div class="mini-card deal" style="animation-delay:.25s">コーヒー</div>
        <div class="mini-card deal wolf-card" style="animation-delay:.45s">ウーロン茶<span class="mini-tag">ウルフ？</span></div>
        <div class="mini-card deal" style="animation-delay:.65s">コーヒー</div>
      </div>
      <p class="intro-lead fade-up">全員にお題カードが配られますが、<br><b>1〜2人だけ少し違うお題</b>です。</p>
      <p class="fade-up">しかも、<b>自分がウルフかどうかは分かりません</b>。<br>全員が「自分は多数派のはず」と思って話します。</p></div>`
  },
  { // 3. ウルフ説明2：話し合う
    html: `<div class="intro-slide-inner center"><h2 class="intro-title">② 話し合おう</h2>
      <div class="intro-bubbles"><span class="bubble pop" style="animation-delay:.1s">よく飲む？</span><span class="bubble pop" style="animation-delay:.4s">温かいのが好き</span><span class="bubble pop" style="animation-delay:.7s">朝に合うよね</span></div>
      <div class="intro-timer bounce-soft">⏱ 5:00</div>
      <p class="intro-lead fade-up">話していいのは、お題の<b>特徴だけ</b>。</p>
      <div class="card warn fade-up"><b>🚫 以下のことは禁止です</b><p class="small">・お題そのものを言うこと<br>・文字数や読み方を聞く・答えること</p></div></div>`
  },
  { // 4. ウルフ説明3：投票と逆転
    html: `<div class="intro-slide-inner center"><h2 class="intro-title">③ 投票でウルフを当てる</h2>
      <div class="intro-vote"><span class="vote-arrow">👉</span><span class="vote-arrow" style="animation-delay:.2s">👉</span><span class="vote-target">😈？</span><span class="vote-arrow" style="animation-delay:.4s">👈</span><span class="vote-arrow" style="animation-delay:.6s">👈</span></div>
      <p class="intro-lead fade-up">せーので一斉に投票。<br>最多得票の人が追放されます。</p>
      <div class="card fade-up"><b>🎯 ウルフの大逆転</b><p class="small">追放されたウルフは、市民のお題を言い当てれば<b>逆転勝ち</b>できます。最後まで気が抜けません。</p></div></div>`
  },
  { // 5. ウルフ説明4：得点
    html: `<div class="intro-slide-inner center"><h2 class="intro-title">④ 得点</h2>
      <div class="intro-score pop-in"><span>🎉 市民の勝ち</span><b>市民全員 +1点</b></div>
      <div class="intro-score wolf-score pop-in" style="animation-delay:.25s"><span>🐺 ウルフの勝ち</span><b>ウルフ全員 +2点</b></div>
      <p class="intro-lead fade-up">スコアはラウンドをまたいで累積。<br>何回も遊んで、合計点を競いましょう。</p></div>`
  },
  introFinalSlide(),
];
const ELF_INTRO_SLIDES = [
  { // 1. エルフ表紙
    html: `<div class="intro-slide-inner center">${introVideoTag("elf")}
      <h2 class="intro-title pop-in">🧝 ワードエルフ</h2>
      <p class="intro-lead fade-up">こちらは<b>協力型</b>。<br>エルフは敵ではなく、みんなの味方です。</p>
      <p class="fade-up">エルフを見つけて、全員でゴールを目指しましょう。</p></div>`
  },
  { // 2. エルフ説明1：本当のお題
    html: `<div class="intro-slide-inner center"><h2 class="intro-title">① エルフだけが本当のお題</h2>
      <div class="intro-cards">
        <div class="mini-card deal dim" style="animation-delay:.05s">かき氷</div>
        <div class="mini-card deal elf-card glow" style="animation-delay:.25s">アイスクリーム<span class="mini-tag">本当のお題</span></div>
        <div class="mini-card deal dim" style="animation-delay:.45s">かき氷</div>
        <div class="mini-card deal dim" style="animation-delay:.65s">かき氷</div>
      </div>
      <p class="intro-lead fade-up"><b>エルフ1人だけ</b>が「本当のお題」を持ち、<br>他の全員は少しズレたお題です。</p>
      <p class="fade-up">自分がエルフかどうかは、やっぱり分かりません。</p></div>`
  },
  { // 3. エルフ説明2：エルフを探す
    html: `<div class="intro-slide-inner center"><h2 class="intro-title">② 話し合ってエルフを探す</h2>
      <div class="intro-bubbles"><span class="bubble pop" style="animation-delay:.1s">冷たくて甘い</span><span class="bubble pop" style="animation-delay:.4s">コーンに乗る？</span><span class="bubble pop" style="animation-delay:.7s">🔍 この人かも…</span></div>
      <p class="intro-lead fade-up">会話のズレを手がかりに、<br>投票で「エルフだと思う人」を指名します。</p>
      <p class="fade-up">見つけてもらうことは、エルフにとっても嬉しいこと。<br>疑うのではなく、<b>信じて探す</b>ゲームです。</p></div>`
  },
  { // 4. エルフ説明3：4択予想と得点
    html: `<div class="intro-slide-inner center"><h2 class="intro-title">③ 全員で本当のお題を当てる</h2>
      <div class="intro-choices"><span class="choice-chip pop" style="animation-delay:.1s">アイスクリーム</span><span class="choice-chip pop" style="animation-delay:.3s">かき氷</span><span class="choice-chip pop" style="animation-delay:.5s">プリン</span><span class="choice-chip pop" style="animation-delay:.7s">ゼリー</span></div>
      <p class="intro-lead fade-up">エルフ以外の全員が、4択から最終予想。<br>見つかったエルフは<b>ヒントを出してOK</b>です。</p>
      <div class="intro-score pop-in"><span>🌟 大成功（発見＋正解）</span><b>全員 +2点</b></div>
      <div class="intro-score pop-in" style="animation-delay:.25s"><span>🎉 成功（正解）</span><b>全員 +1点</b></div>
      <p class="small fade-up">さらに、エルフを見つけた人・予想を当てた人には<b>個人ボーナス+1</b>（上手に誘導したエルフにも+1）！</p></div>`
  },
  introFinalSlide(),
];
const INTRO_SLIDES = IS_ELF ? ELF_INTRO_SLIDES : WOLF_INTRO_SLIDES;
let introIdx = 0;
function renderIntro() {
  const mount = document.getElementById("introMount");
  const dots = document.getElementById("introDots");
  if (!mount || !dots) return;
  mount.innerHTML = `<div class="intro-slide" key="${introIdx}">${INTRO_SLIDES[introIdx].html}</div>`;
  dots.innerHTML = INTRO_SLIDES.map((_, i) => `<button type="button" class="intro-dot${i === introIdx ? " active" : ""}" aria-label="スライド${i + 1}" onclick="introGo(${i})"></button>`).join("");
  document.getElementById("introCount").textContent = `${introIdx + 1} / ${INTRO_SLIDES.length}`;
  document.getElementById("introPrev").disabled = introIdx === 0;
  document.getElementById("introNext").style.visibility = introIdx === INTRO_SLIDES.length - 1 ? "hidden" : "visible";
  // 動画の読み込み失敗時はポスター画像に差し替える（src未設定の非表示側や、一時的なエラーでは差し替えない）
  mount.querySelectorAll("video[data-intro-video]").forEach(vid => {
    const toImg = () => {
      if (!vid.getAttribute("src")) return; // 向きが合わず読み込んでいない動画のエラーは無視
      if (vid.readyState >= 2) return; // 再生できるデータがある場合はそのまま使う
      const img = document.createElement("img");
      img.className = vid.className; // 向きクラス（v-portrait / v-wide）を引き継いで枠内に収める
      img.src = `icon-${APP_FLAVOR}-512.png`; img.alt = FI.name;
      vid.replaceWith(img);
    };
    vid.addEventListener("error", toImg);
  });
  syncIntroVideos();
  document.querySelector(".intro-wrap")?.scrollTo({ top: 0 });
}
function openIntro(start = 0) {
  const el = document.getElementById("intro"); if (!el) return;
  introIdx = Math.max(0, Math.min(INTRO_SLIDES.length - 1, start));
  el.hidden = false; document.body.style.overflow = "hidden";
  renderIntro();
}
function closeIntro() {
  const el = document.getElementById("intro"); if (!el) return;
  el.hidden = true; document.body.style.overflow = "";
  localStorage.setItem("ww_intro_seen", "1");
}
function introNext() { if (introIdx < INTRO_SLIDES.length - 1) { introIdx++; renderIntro(); } }
function introPrev() { if (introIdx > 0) { introIdx--; renderIntro(); } }
function introGo(i) { introIdx = Math.max(0, Math.min(INTRO_SLIDES.length - 1, i)); renderIntro(); }
function introSkip() { closeIntro(); }
window.openIntro = openIntro; window.closeIntro = closeIntro;
window.introNext = introNext; window.introPrev = introPrev; window.introGo = introGo; window.introSkip = introSkip;

// 初回訪問時のみイントロを自動表示（INTRO_SLIDES の定義が済んだこの位置で呼ぶ）
if (!localStorage.getItem("ww_intro_seen")) openIntro(0);

// PWA: Service Worker 登録
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
