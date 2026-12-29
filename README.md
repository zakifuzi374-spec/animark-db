# AniMark DB

日本の歴代アニメ（TV・劇場版・OVA・Web）を網羅し、誰でも閲覧・検索・評価・視聴管理・ランキング確認ができる Filmarks ベースの公開アニメデータベースアプリ（Cloudflare Pages + Workers + D1 完全0円構成）。

- 開発ルール: `AGENTS.md`
- 詳細仕様: `SPEC.md`
- D1 スキーマ: `schema.sql`
- Codex Cloud 開発手順: `CODEX_PROMPTS.md`

## ローカル開発（Node.js 24）

- `npm ci` で依存関係を導入し、`npm run dev` でフロントエンドを起動します。
- API も使う場合は `npm run db:init:local` → `npm run build` → `npx wrangler pages dev dist` の順に実行します。`GET /api/health` は D1 疎通成功時に 200、失敗時に 503 を返します。
- PR 前に `npm run lint`、`npm run typecheck`、`npm run test`、`npm run build` を実行します。

`wrangler.toml` は本番 D1 に設定済みです。ローカル検証では `--local` を使用してください。

`npm run build` は `public/data/index-lite.json` がないときだけフィクスチャを生成します。開発時は初回に `npm run build:data:fixtures` を実行してから `npm run dev` を起動してください。フィクスチャ生成を明示的に実行すると既存データを置き換えます。
`scripts/fixtures/sample-works.json` の配信先・評価は架空のテストデータです。

## 静的データの生成と同期

Node.js 24 で実行します。生成処理は public/data/buckets と rankings の古い JSON を削除します。

- `npm run build:data:fixtures` はサンプルだけを使って public/data を置き換えます。架空の評価を含むため、この出力はコミットしません。
- `START_YEAR=2016 END_YEAR=2026 LIMIT=100 npm run sync:data` は公開年の新しい順に最大100件を照合します。年は両端を含みます。指定なしでは1917年から今年までが対象です。
- `node scripts/build-static-json.ts` は同期済みの data/works.json から静的データを復元します。初回同期前はフィクスチャを使ってください。

毎週日曜 02:13 UTC と手動実行時に GitHub Actions が動きます。Wikidata の一覧を QID で前回分と比較し、新規・変更・補完失敗・90日経過分を補完します。定期実行は時間制限を考慮して1回1500件まで補完し、残りは次回以降に回します。範囲外の既存作品は保持します。削除された作品の自動除外は行いません。変更があれば正規化データと公開用 JSON を実行ブランチにコミットします。

作品の照合には外部 ID を使用します。AniList は主要キャストとスタッフを収録し、Jikan は MAL ID のある作品を対象にします。任意の GitHub Secret `TMDB_ACCESS_TOKEN` を設定すると TMDB の画像 URL を優先します。画像ファイルは取得しません。公開時は SPEC §6 の出典表記と非商用条件を守ってください。

index-lite.json の bucket に対応する buckets/<bucket>.json を読み込みます。1989年まではまとめて1つ、1990年代と2000年代は年代別、2010〜2059年は年別、それ以降は年代別です。ランキングは投票総和から全体平均を求め、信頼しきい値10で上位200件を出力します。D1 からの評価取り込みは含みません。

## 認証と記録

D1 の初期化後、Google の設定なしで「マイページ」からかんたん参加できます。ゲストは新規参加専用で、ログアウト、Cookie の削除、30 日の期限切れ後に同じアカウントへ戻れません。端末内の既存記録はログイン後にマイページから同期できます。既にサーバーにある作品はスキップし、送信成功分だけ端末から削除します。

Google ログインを有効にするには Cloudflare Pages のシークレット（ローカルは .dev.vars）に `GOOGLE_CLIENT_ID` と `GOOGLE_CLIENT_SECRET` を設定し、Google 側にサイトのオリジンに続けて `/api/auth/google/callback` を登録します。SPEC の別名 `/api/auth/callback/google` も受け付けます。

PUT は記録全体を置き換えます。JSON のフィールドは clip、mark、status、episodes、score（未評価は null）、body（最大4000文字）、spoiler です。公開ランキングには採点済み作品のみ掲載し、レビューは作品詳細に公開します。簡易レート制限は Worker インスタンスごとに IP 単位で適用します。
