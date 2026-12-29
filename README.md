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

`wrangler.toml` の database_id はローカル用の仮値です。デプロイ前に対象の D1 の ID に差し替えてください。
`scripts/fixtures/sample-works.json` の配信先・評価は架空のテストデータです。
