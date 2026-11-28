// ワードウルフ フロントエンド（ポーリング同期 1.5秒）
const app = document.getElementById("app");
const THEMES = ["それを使う／行く頻度は？","どんな場面で使う？","好きなところ・嫌いなところは？","値段のイメージは？","子どもの頃の思い出は？","最近いつ使った／行った？","一緒に使うものは？","色や形のイメージは？（お題そのものは言わない）","誰におすすめしたい？","ないと困る度は10点中何点？"];
let S = JSON.parse(localStorage.getItem("ww_session") || "null"); // {code, token, name}
let view = null, pollTimer = null, pass = null;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "エラーが発生しました");
  return j;
}
function saveSession() { S ? localStorage.setItem("ww_session", JSON.stringify(S)) : localStorage.removeItem("ww_session"); }

// ---------- オンライン ----------
async function createRoom() {
  const name = document.getElementById("name").value.trim(); if (!name) return alert("名前を入力してください");
  const password = document.getElementById("createPass").value.trim();
  const mode = document.querySelector('input[name="gamemode"]:checked')?.value || "wolf";
  try {
    const j = await api("/api/rooms", "POST", { name, password: password || undefined, mode });
    S = { code: j.code, token: j.token, name }; saveSession(); startPolling();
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
  clearInterval(pollTimer);
  const tick = async () => { try { view = await api(`/api/rooms/${S.code}?token=${encodeURIComponent(S.token)}`); if (view.me?.name && S.name !== view.me.name) { S.name = view.me.name; saveSession(); } render(); } catch (e) { /* 次回再試行 */ } };
  tick(); pollTimer = setInterval(tick, 1500);
}
function leave() { S = null; view = null; saveSession(); clearInterval(pollTimer); renderTop(); }

function renderTop() {
  const q = new URLSearchParams(location.search).get("room") || "";
  app.innerHTML = `<div class="card">
    <label>あなたの名前</label><input id="name" placeholder="例：むらかみ" maxlength="20">
    <label>合言葉（任意・ルームを作るとき）</label><input id="createPass" placeholder="空欄なら合言葉なし" maxlength="50">
    <label>ゲームモード</label>
    <label style="display:block"><input type="radio" name="gamemode" value="wolf" checked style="width:auto"> 🐺 ワードウルフ（対立型）</label>
    <label style="display:block"><input type="radio" name="gamemode" value="elf" style="width:auto"> 🧝 ワードエルフ（協力型）</label>
    <button onclick="createRoom()">ルームを作る（ホスト）</button>
    <hr><label>ルームコード（6桁）</label><input id="code" inputmode="numeric" placeholder="123456" maxlength="6" value="${esc(q)}">
    <label>合言葉（必要な場合）</label><input id="joinPass" placeholder="合言葉つきルームは入力" maxlength="50">
    <button class="secondary" onclick="joinRoom()">コードで参加</button>
    <hr><button class="secondary" onclick="startPassSetup()">📱 1台で回して遊ぶ</button>
    <p class="small muted">その場に集まったみんなで遊ぶのが基本。リンクを送ればリモート参加もできます。</p></div>`;
}
function playerList(v, extra = "") {
  return `<ul class="players">${v.players.map(p => `<li><span>${esc(p.name)} ${p.isHost ? '<span class="badge">ホスト</span>' : ""} ${extra === "vote" && p.hasVoted ? "✅" : ""}</span><span>${p.score}点</span></li>`).join("")}</ul>`;
}
function render() {
  if (pass) return renderPass();
  if (!S || !view) return renderTop();
  const v = view;
  if (v.phase === "lobby") {
    const link = `${location.origin}${location.pathname}?room=${v.code}`;
    app.innerHTML = `<div class="card"><p class="center muted">ルームコード</p><div class="code">${v.code}</div>
      <p class="center">${v.mode === "elf" ? "🧝 <b>ワードエルフ（協力型）</b>" : "🐺 <b>ワードウルフ（対立型）</b>"}</p>
      <p class="small muted">${v.mode === "elf" ? "エルフ1人だけが「本当のお題」を知っています。みんなで話してエルフを見つけ、最後に全員で本当のお題を当てましょう。全員で協力して得点するゲームです。" : "少数派（ウルフ）だけ少し違うお題を持っています。話し合いでウルフを見つけましょう。"}</p>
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
      <button class="secondary" onclick="leave()">退出する</button>`;
  } else if (v.phase === "word") {
    app.innerHTML = `<div class="card center"><p>あなたのお題（カテゴリ：${esc(v.category)}）</p><div class="word">${esc(v.myWord)}</div>
      <p class="small muted">${v.mode === "elf" ? "自分がエルフかどうかは分かりません。もしかしたら、あなたのお題だけが「本当のお題」かもしれません。" : "自分が市民かウルフかは分かりません。周りに見せないでください。"}</p></div>
      ${v.isHost ? `<button onclick="post('phase',{phase:'talk'})">議論をはじめる（全員）</button>` : `<div class="card center muted">ホストが議論をはじめるのを待っています…</div>`}`;
  } else if (v.phase === "talk") {
    app.innerHTML = `<div class="card"><p class="center">議論タイム</p><div class="timer" id="timer">--:--</div>
      <p class="center muted">カテゴリ：${esc(v.category)}／あなたのお題：<b>${esc(v.myWord)}</b></p>
      <div class="card" id="theme"><p class="center muted">トークテーマ例</p><p class="center" id="themeText">ボタンを押すと例が出ます</p><button class="secondary" onclick="showTheme()">テーマをランダム表示</button></div></div>
      <div class="card warn"><b>⚠ 反則です</b><p class="small">お題そのものを言う／文字数や読み方を聞く・答えるのは禁止です。</p></div>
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
      <p class="center">本当のお題：<b>${esc(r.citizenWord)}</b>／ズレたお題：<b>${esc(r.wolfWord)}</b>（${esc(r.category)}）</p>
      <p class="center small muted">${r.elfOutcome === "great" ? "エルフ発見＋過半数が正解 → 全員+2点" : r.elfOutcome === "success" ? "過半数が正解 → 全員+1点" : "過半数が当てられませんでした → 得点なし"}</p>
      <table><tr><th>名前</th><th>お題</th><th>役職</th><th>予想</th><th>今回</th><th>合計</th></tr>
      ${r.players.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.word)}</td><td>${roleLabel(p.role)}</td><td>${p.role === "elf" ? "―" : esc(p.guess || "―") + (p.guess === r.citizenWord ? " ⭕" : " ❌")}</td><td>+${p.delta}</td><td>${p.score}点</td></tr>`).join("")}</table></div>
      ${v.isHost ? `<button onclick="post('next')">次のラウンドへ（ロビーに戻る）</button>` : `<div class="card center muted">ホストが次のラウンドを始めるのを待っています…</div>`}
      <button class="secondary" onclick="leave()">退出する</button>`;
  } else if (v.phase === "result") {
    const r = v.result;
    const reasonText = { tie: "同点トップのためウルフの逃げ切り勝ち！", citizen_exiled: "追放されたのは市民でした。ウルフの逃げ切り勝ち！", reversal_success: "ウルフが市民のお題を当てて大逆転勝ち！", reversal_fail: "ウルフは市民のお題を当てられませんでした。市民の勝ち！" }[r.reason] || "";
    app.innerHTML = `<div class="card"><p class="win">${r.winner === "citizen" ? "🎉 市民の勝ち！" : "🐺 ウルフの勝ち！"}</p>
      <p class="center">${esc(reasonText)}</p>
      <p class="center">市民のお題：<b>${esc(r.citizenWord)}</b>／ウルフのお題：<b>${esc(r.wolfWord)}</b>（${esc(r.category)}）</p>
      <table><tr><th>名前</th><th>お題</th><th>役職</th><th>今回</th><th>合計</th></tr>
      ${r.players.map(p => `<tr><td>${esc(p.name)}${p.id === r.exiledId ? "（追放）" : ""}</td><td>${esc(p.word)}</td><td>${p.role === "wolf" ? '<span class="badge wolf">ウルフ</span>' : "市民"}</td><td>+${p.delta}</td><td>${p.score}点</td></tr>`).join("")}</table></div>
      ${v.isHost ? `<button onclick="post('next')">次のラウンドへ（ロビーに戻る）</button>` : `<div class="card center muted">ホストが次のラウンドを始めるのを待っています…</div>`}
      <button class="secondary" onclick="leave()">退出する</button>`;
  }
}
function saveSettings() { post("settings", { wolfCount: Number(document.getElementById("wc").value), minutes: Number(document.getElementById("mins").value) }); }
function showTheme() { document.getElementById("themeText").textContent = THEMES[Math.floor(Math.random() * THEMES.length)]; }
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
  app.innerHTML = `<div class="card"><h2>1台で回して遊ぶ</h2>
    <label>ゲームモード</label>
    <label style="display:block"><input type="radio" name="passmode" value="wolf" checked style="width:auto"> 🐺 ワードウルフ（対立型）</label>
    <label style="display:block"><input type="radio" name="passmode" value="elf" style="width:auto"> 🧝 ワードエルフ（協力型）</label>
    <label>人数（3〜12）</label><input id="pcount" type="number" min="3" max="12" value="5">
    <label>ウルフの数（ウルフモード用）</label><input id="pwolf" type="number" min="1" value="1">
    <label>名前（カンマ区切り・空欄なら自動）</label><input id="pnames" placeholder="A,B,C,D,E">
    <button onclick="beginPass()">割り当てを作る</button>
    <button class="secondary" onclick="pass=null;renderTop()">戻る</button></div>`;
}
async function beginPass(namesOverride) {
  const count = Number(document.getElementById("pcount")?.value || pass.count);
  const wolf = Number(document.getElementById("pwolf")?.value || pass.wolfCount);
  const mode = document.querySelector('input[name="passmode"]:checked')?.value || pass.mode || "wolf";
  let names = namesOverride || (document.getElementById("pnames")?.value || "").split(",").map(s => s.trim()).filter(Boolean);
  while (names.length < count) names.push(`プレイヤー${names.length + 1}`);
  const j = await api("/api/pass-round", "POST", { count, wolfCount: wolf, mode });
  if (!pass.scores) pass.scores = Array(count).fill(0);
  pass = { ...pass, step: "confirm", idx: 0, show: false, names, assignments: j.assignments, category: j.category, reversalChoices: j.reversalChoices, guessChoices: j.guessChoices, citizenWord: j.citizenWord, wolfWord: j.wolfWord, votes: {}, guesses: {}, count, wolfCount: wolf, mode, vi: 0, gi: 0, elfFound: null, elfOutcome: null };
  renderPass();
}
function renderPass() {
  const p = pass; if (!p) return;
  if (p.step === "confirm") {
    const a = p.assignments[p.idx];
    app.innerHTML = p.show
      ? `<div class="card center"><p>${esc(p.names[p.idx])} さんのお題（${esc(p.category)}）</p><div class="word">${esc(a.word)}</div><button onclick="pass.show=false;pass.idx++;if(pass.idx>=pass.count){pass.step='talk';pass.endsAt=Date.now()+5*60*1000}renderPass()">隠して${p.idx + 1 >= p.count ? "議論へ" : "次の人へ"}</button></div>`
      : `<div class="card center"><p>📱 端末を回してください</p><h2>${esc(p.names[p.idx])} さんの番です</h2><button onclick="pass.show=true;renderPass()">タップでワード表示</button></div>`;
  } else if (p.step === "talk") {
    const left = Math.max(0, Math.floor((p.endsAt - Date.now()) / 1000));
    app.innerHTML = `<div class="card"><p class="center">議論タイム（5分）</p><div class="timer">${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}</div>
      <div class="card warn"><b>⚠ 反則です</b><p class="small">お題そのものを言う／文字数や読み方を聞くのは禁止です。</p></div>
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
      <table><tr><th>名前</th><th>お題</th><th>役職</th><th>予想</th><th>合計</th></tr>
      ${p.names.map((n, i) => `<tr><td>${esc(n)}</td><td>${esc(p.assignments[i].word)}</td><td>${p.assignments[i].role === "elf" ? "エルフ" : "みんな"}</td><td>${p.assignments[i].role === "elf" ? "―" : esc(p.guesses[i] || "―") + (p.guesses[i] === p.citizenWord ? " ⭕" : " ❌")}</td><td>${p.scores[i]}点</td></tr>`).join("")}</table></div>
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
  let delta = 0;
  if (majority && pass.elfFound) { pass.elfOutcome = "great"; delta = 2; }
  else if (majority) { pass.elfOutcome = "success"; delta = 1; }
  else pass.elfOutcome = "fail";
  pass.scores = pass.scores.map(s => s + delta);
  pass.reasonText = pass.elfOutcome === "great" ? "エルフ発見＋過半数が正解 → 全員+2点" : pass.elfOutcome === "success" ? "過半数が正解 → 全員+1点" : "過半数が当てられませんでした → 得点なし";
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
window.saveSettings = saveSettings; window.showTheme = showTheme; window.startPassSetup = startPassSetup; window.beginPass = beginPass; window.renderPass = renderPass; window.finishPassReversal = finishPassReversal; window.beginPassNext = beginPassNext;
Object.defineProperty(window, "pass", { get: () => pass, set: v => { pass = v; } });

// デバッグ等：?room=CODE&token=TOKEN で開いたらそのプレイヤーとして入室
(function initFromUrl() {
  const q = new URLSearchParams(location.search);
  const room = q.get("room"), token = q.get("token");
  if (room && token) S = { code: room, token, name: "" };
  if (S) { saveSession(); startPolling(); } else renderTop();
})();

// PWA: Service Worker 登録
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
