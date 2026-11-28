// お題ペアバンク（サーバー側のみに置く。クライアントへは全バンクを渡さない）
// citizen: 多数派のお題 / wolf: 少数派のお題
export const WORD_PAIRS = [
  { category: "飲み物", citizen: "コーヒー", wolf: "ウーロン茶" },
  { category: "飲み物", citizen: "ビール", wolf: "シャンパン" },
  { category: "飲み物", citizen: "牛乳", wolf: "豆乳" },
  { category: "飲み物", citizen: "オレンジジュース", wolf: "グレープフルーツジュース" },
  { category: "場所", citizen: "海", wolf: "プール" },
  { category: "場所", citizen: "温泉", wolf: "銭湯" },
  { category: "場所", citizen: "映画館", wolf: "カラオケ" },
  { category: "場所", citizen: "図書館", wolf: "本屋" },
  { category: "場所", citizen: "動物園", wolf: "水族館" },
  { category: "場所", citizen: "遊園地", wolf: "テーマパーク" },
  { category: "食べ物", citizen: "ラーメン", wolf: "うどん" },
  { category: "食べ物", citizen: "寿司", wolf: "刺身" },
  { category: "食べ物", citizen: "カレーライス", wolf: "ハヤシライス" },
  { category: "食べ物", citizen: "ハンバーガー", wolf: "サンドイッチ" },
  { category: "食べ物", citizen: "プリン", wolf: "ゼリー" },
  { category: "食べ物", citizen: "アイスクリーム", wolf: "かき氷" },
  { category: "食べ物", citizen: "餃子", wolf: "シュウマイ" },
  { category: "食べ物", citizen: "たこ焼き", wolf: "お好み焼き" },
  { category: "食べ物", citizen: "味噌汁", wolf: "豚汁" },
  { category: "食べ物", citizen: "目玉焼き", wolf: "スクランブルエッグ" },
  { category: "動物", citizen: "犬", wolf: "猫" },
  { category: "動物", citizen: "ライオン", wolf: "トラ" },
  { category: "動物", citizen: "パンダ", wolf: "コアラ" },
  { category: "動物", citizen: "ペンギン", wolf: "アザラシ" },
  { category: "乗り物", citizen: "電車", wolf: "バス" },
  { category: "乗り物", citizen: "自転車", wolf: "バイク" },
  { category: "乗り物", citizen: "飛行機", wolf: "新幹線" },
  { category: "乗り物", citizen: "船", wolf: "ヨット" },
  { category: "スポーツ", citizen: "サッカー", wolf: "フットサル" },
  { category: "スポーツ", citizen: "野球", wolf: "ソフトボール" },
  { category: "スポーツ", citizen: "テニス", wolf: "バドミントン" },
  { category: "スポーツ", citizen: "水泳", wolf: "ダイビング" },
  { category: "スポーツ", citizen: "スキー", wolf: "スノーボード" },
  { category: "スポーツ", citizen: "ボウリング", wolf: "ダーツ" },
  { category: "季節・行事", citizen: "クリスマス", wolf: "誕生日" },
  { category: "季節・行事", citizen: "お正月", wolf: "お盆" },
  { category: "季節・行事", citizen: "花見", wolf: "紅葉狩り" },
  { category: "季節・行事", citizen: "花火大会", wolf: "お祭り" },
  { category: "生活", citizen: "歯磨き", wolf: "洗顔" },
  { category: "生活", citizen: "シャワー", wolf: "お風呂" },
  { category: "生活", citizen: "目覚まし時計", wolf: "スマホのアラーム" },
  { category: "生活", citizen: "傘", wolf: "レインコート" },
  { category: "生活", citizen: "財布", wolf: "定期入れ" },
  { category: "仕事・学校", citizen: "会議", wolf: "授業" },
  { category: "仕事・学校", citizen: "宿題", wolf: "レポート" },
  { category: "仕事・学校", citizen: "テスト", wolf: "クイズ" },
  { category: "エンタメ", citizen: "映画", wolf: "ドラマ" },
  { category: "エンタメ", citizen: "漫画", wolf: "アニメ" },
  { category: "エンタメ", citizen: "小説", wolf: "雑誌" },
  { category: "エンタメ", citizen: "ゲーム", wolf: "パズル" },
  { category: "エンタメ", citizen: "コンサート", wolf: "ライブハウス" },
  { category: "自然", citizen: "山", wolf: "川" },
  { category: "自然", citizen: "雨", wolf: "雪" },
  { category: "自然", citizen: "太陽", wolf: "月" },
  { category: "自然", citizen: "桜", wolf: "梅" },
  { category: "ファッション", citizen: "帽子", wolf: "サングラス" },
  { category: "ファッション", citizen: "マフラー", wolf: "手袋" },
  { category: "ファッション", citizen: "スニーカー", wolf: "サンダル" },
  { category: "家電", citizen: "冷蔵庫", wolf: "電子レンジ" },
  { category: "家電", citizen: "洗濯機", wolf: "乾燥機" },
  { category: "家電", citizen: "テレビ", wolf: "パソコン" },
  { category: "その他", citizen: "結婚式", wolf: "同窓会" },
  { category: "その他", citizen: "引っ越し", wolf: "大掃除" },
  { category: "その他", citizen: "貯金", wolf: "投資" },
  { category: "その他", citizen: "ダイエット", wolf: "筋トレ" },
];

export function randomPair() {
  return WORD_PAIRS[Math.floor(Math.random() * WORD_PAIRS.length)];
}
export function defaultWolfCount(n) {
  return n <= 7 ? 1 : 2;
}
export function maxWolfCount(n) {
  return Math.max(1, Math.floor((n - 1) / 2));
}
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// カテゴリ内の全単語（citizen/wolf 両方、重複除き）
export function categoryWords(category) {
  const set = new Set();
  for (const p of WORD_PAIRS) if (p.category === category) { set.add(p.citizen); set.add(p.wolf); }
  return [...set];
}
// エルフ用ペア選択：カテゴリ内プールから「本当のお題」を除いた語数が minOthers 以上あるペアだけから選ぶ
// （全員バラバラに配るために必要なプール量を確保する。該当がなければ全ペアから選ぶ）
export function randomPairWithPool(minOthers) {
  const eligible = WORD_PAIRS.filter(p => categoryWords(p.category).length - 1 >= minOthers);
  const list = eligible.length ? eligible : WORD_PAIRS;
  return list[Math.floor(Math.random() * list.length)];
}
// エルフ用：エルフ以外のプレイヤーへ配る単語列。同カテゴリのプール（本当のお題を除く）を
// シャッフルして重複なく配り、プールが不足した分だけ pair.wolf で埋める（重複はその場合のみ）
export function elfOtherWords(pair, count) {
  const pool = shuffle(categoryWords(pair.category).filter(w => w !== pair.citizen));
  const words = [];
  for (let i = 0; i < count; i++) words.push(i < pool.length ? pool[i] : pair.wolf);
  return words;
}
export function makeReversalChoices(pair) {
  const others = shuffle(WORD_PAIRS.filter(p => p.citizen !== pair.citizen && p.citizen !== pair.wolf));
  const distractors = new Set();
  distractors.add(pair.wolf);
  for (const p of others) {
    if (distractors.size >= 3) break;
    distractors.add(p.citizen);
  }
  return shuffle([pair.citizen, ...distractors]);
}
