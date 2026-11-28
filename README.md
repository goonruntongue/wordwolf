# ワードウルフ｜オンライン対戦型

複数人のスマホで遊ぶワードウルフです。その場に集まったみんなで遊ぶのが基本ですが、参加リンク（`?room=CODE`）を送ればリモート参加もできます。端末1台を回して遊ぶ「1台回しモード」もあります。

## ルール

- 3〜12人で遊びます。多数派（市民）は全員同じお題、少数派（ウルフ）だけ少し違うお題が配られます。
- 自分のお題は見えますが、自分が市民かウルフかは分かりません。
- ウルフの数：3〜7人なら1人、8〜12人なら2人が既定。ホストがロビーで変更できます（上限は (人数-1)÷2）。
- 流れ：ロビー → お題確認 → 議論（既定5分、ホストが3/5/7分に変更可）→ 投票（全員が自分以外に1票）→ 結果。
- 勝敗：最多得票者がウルフなら市民の勝ち／市民ならウルフの勝ち／同点トップの場合はウルフの逃げ切り勝ち。
- **ウルフの大逆転**：追放されたウルフは、市民のお題を4択から当てれば逆転勝ちできます（該当ウルフの端末だけに選択肢が出ます）。
- **反則**：お題そのものを言うこと、文字数や読み方を聞く・答えることは禁止です。

## 得点

| 結果 | 得点 |
|---|---|
| 市民の勝利 | 市民全員 +1点 |
| ウルフの勝利（逃げ切り・大逆転を含む） | ウルフ全員 +2点 |

スコアはルーム内でラウンドをまたいで累積します。

## ローカルで動かす

依存パッケージはありません。Node.js だけ必要です。

```bash
node server.mjs
# → http://localhost:8787
```

スマホから遊ぶ場合は、同じWi-Fiで PC のIPアドレス＋`:8787` を開いてください。ホストがルームを作り、表示される6桁コード（または参加リンク）をみんなに共有します。

## 合言葉（ルームの鍵）

ルーム作成時に、ホストは合言葉を任意で設定できます。合言葉つきルームへの参加には「6桁コード＋合言葉＋名前」が必要です。合言葉はホストの画面にだけ表示され、参加リンクには含まれません（別途口頭などで伝えてください）。合言葉なしでも作れます。

## PWA

ホーム画面に追加してアプリとして使えます（`manifest.webmanifest` ＋ Service Worker `sw.js`）。アイコンPNGは `assets.js` に base64 で埋め込まれていて、Cloudflare Worker 版はそちらから配信します。ローカルサーバー版でアイコンファイルが必要な場合は `node extract-icons.mjs` で取り出してください。

## Cloudflare へのデプロイ

フロント資産（`index.html` / `style.css` / `app.js`）は `assets.js` に埋め込んで Worker から配信します。フロントを変更したら再生成してください（`npm run deploy` は自動で再生成します）。

```bash
node build-assets.mjs   # assets.js を生成
npx wrangler login      # 初回のみ
npx wrangler deploy     # または npm run deploy
```

`wrangler.toml` に Durable Object の binding（`ROOMS` / class `RoomDO`）と migration が含まれています。

## 構成

| ファイル | 役割 |
|---|---|
| `index.html` / `style.css` / `app.js` | フロントエンド（スマホ優先・日本語UI、1.5秒ポーリング） |
| `server.mjs` | 依存なし Node ローカルサーバー（静的配信＋API、インメモリ） |
| `worker.js` | Cloudflare Worker 版（Durable Object `RoomDO` がルーム状態を保持、静的資産は `assets.js` から配信） |
| `game.js` | 両実装で共通のゲームロジック（役職割当・投票集計・逆転・得点・公開ビュー生成。他人のお題・役職は結果まで返さない） |
| `words.js` | お題ペアバンク（60組以上、サーバー側のみ。クライアントへ全バンクは渡しません） |
| `build-assets.mjs` | フロント資産を `assets.js` に埋め込む生成スクリプト |
| `assets.js` | 生成済みフロント資産（コミット対象） |
| `wrangler.toml` | Worker 設定 |

### API

- `POST /api/rooms` ルーム作成（ホスト）
- `POST /api/rooms/:code/join` 参加
- `GET /api/rooms/:code?token=...` 状態取得（本人のお題のみ含む）
- `POST /api/rooms/:code/start` / `phase` / `settings`（ホストのみ）
- `POST /api/rooms/:code/vote` 投票
- `POST /api/rooms/:code/reverse` ウルフの大逆転（追放されたウルフ本人のみ）
- `POST /api/rooms/:code/next` 次のラウンドへ（ホストのみ、スコア引継ぎ）
- `POST /api/pass-round` 1台回しモード用の割り当て生成
