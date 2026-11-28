// デプロイフレーバー: "wolf"（ワードウルフ） | "elf"（ワードエルフ）
// リポジトリ既定は "wolf"。elf 版をデプロイするときは、デプロイ側でこのファイルの
// FLAVOR を "elf" に差し替えたものを別 Worker（wordelf）へ送る。
// サーバー（worker.js / server.mjs）はこの値でルームの mode を強制し、
// 静的配信時にタイトル・マニフェスト・SWキャッシュ名・window.WW_FLAVOR を差し替える。
export const FLAVOR = "wolf";

export const FLAVOR_META = {
  wolf: {
    title: "ワードウルフ｜オンライン対戦",
    appTitle: "ワードウルフ",
    name: "ワードウルフ｜オンライン対戦",
    shortName: "ワードウルフ",
    description: "みんなと少しだけ違うお題を持つ「ウルフ」を会話で探す、オンライン対戦ワードウルフ。3〜12人対応。",
  },
  elf: {
    title: "ワードエルフ｜協力型",
    appTitle: "ワードエルフ",
    name: "ワードエルフ｜協力型",
    shortName: "ワードエルフ",
    description: "エルフだけが知っている「本当のお題」を会話で探し、全員で当てる協力型ゲーム。3〜12人対応。",
  },
};

// アイコン一式のファイル名（フレーバー別セット）
export function flavorIcons() {
  return [
    { src: `icon-${FLAVOR}-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
    { src: `icon-${FLAVOR}-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
    { src: `icon-${FLAVOR}-512-maskable.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
  ];
}

// index.html / debug.html 内の <!--WW_FLAVOR--> マーカーと <title> をフレーバーで置換する
export function flavorizeHtml(html, name = "index.html") {
  const meta = FLAVOR_META[FLAVOR] || FLAVOR_META.wolf;
  let out = html.split("<!--WW_FLAVOR-->").join(`<script>window.WW_FLAVOR="${FLAVOR}"</script>`);
  // アイコンリンクは既定（wolf）セット名で書かれているので、elf ではファイル名を差し替える
  if (FLAVOR !== "wolf") out = out.split("icon-wolf-").join(`icon-${FLAVOR}-`);
  if (name === "debug.html") {
    out = out.replace(/<title>[^<]*<\/title>/, `<title>${meta.appTitle}｜開発者デバッグ</title>`);
  } else {
    out = out.replace(/<title>[^<]*<\/title>/, `<title>${meta.title}</title>`);
    out = out.replace(/(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/, `$1${meta.appTitle}$2`);
  }
  return out;
}

// manifest.webmanifest の name / short_name / description / icons をフレーバーで差し替える
export function flavorizeManifest(text) {
  const meta = FLAVOR_META[FLAVOR] || FLAVOR_META.wolf;
  try {
    const j = JSON.parse(text);
    j.name = meta.name;
    j.short_name = meta.shortName;
    j.description = meta.description;
    j.icons = flavorIcons();
    return JSON.stringify(j);
  } catch {
    return text;
  }
}

// sw.js のキャッシュ名プレースホルダ __FLAVOR__ をフレーバーで置換する
export function flavorizeSw(text) {
  return text.split("__FLAVOR__").join(FLAVOR);
}
