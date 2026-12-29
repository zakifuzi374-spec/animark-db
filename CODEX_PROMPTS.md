# CODEX_PROMPTS.md — Codex Cloud で開発を回す手順＆PR指示書（4段階）

このファイルの順番どおりに進めるだけで、ローカルPCの環境構築なしで **Codex Cloud → GitHub → Cloudflare Pages（完全0円）** まで公開できます。

---

## 0. 最初に人間がやる準備（初回のみ・約10分）

1. **GitHub に新規リポジトリを作成**（例: `animark-db`、Public にすると GitHub Actions 無料枠が無制限でおすすめ）。
2. リポジトリのルートに、以下の3ファイルを配置して `main` に push する。
   - `AGENTS.md`
   - `SPEC.md`
   - `schema.sql`
3. **Codex Cloud の環境設定**でそのリポジトリを接続し、**Setup Script** に次を設定する（ネット接続できる Setup 段階で依存導入を完結させるため）：

```bash
if [ -f package-lock.json ]; then
  npm ci
elif [ -f package.json ]; then
  npm install
fi
```

4. **Cloudflare（無料アカウント）の準備**（PR 1 のマージ後でもOK）：
   - Cloudflare ダッシュボード → **Workers & Pages** → **Pages** → GitHub リポジトリを連携（ビルドコマンド: `npm run build`、出力ディレクトリ: `dist`）。
   - **Storage & Databases → D1** で DB（例: `animark-db`）を作成し、Pages の設定 → Functions → **D1 database bindings** で変数名 `DB` として紐づける。
   - 初期スキーマ適用：`npx wrangler d1 execute animark-db --remote --file=./schema.sql`（または GitHub Actions の初回デプロイジョブから実行）。
5. **外部APIキー（無料）の登録**（PR 2 以降で使用）：
   - TMDB（無料・非商用）で API Read Access Token を発行し、GitHub リポジトリの **Settings → Secrets** に `TMDB_ACCESS_TOKEN` として登録。
   - Google Cloud Console（無料）で OAuth クライアントを作成し、Cloudflare Pages の環境変数（Secrets）に `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET` を登録。

---

## PR 1：プロジェクト基盤・Wrangler/D1設定・オフライン用ダミーデータ

> Codex Cloud の新規タスクにそのまま貼り付けてください。

```text
AGENTS.md と SPEC.md と schema.sql を読み込み、PR 1 としてプロジェクトの土台を構築してください。

【やること】
1. React + Vite + TypeScript + Tailwind CSS + Hono (Cloudflare Pages Functions) + Vitest + ESLint の最小構成をセットアップする。
2. wrangler.toml を作成し、Cloudflare Pages 出力先（dist）と D1 バインディング名 `DB` を定義する。
3. package.json に以下のスクリプトを整備する：
   - dev / build / lint / typecheck / test
   - db:init:local（wrangler d1 execute --local --file=./schema.sql）
4. scripts/fixtures/sample-works.json を作成し、年代・種別・続編・OP/ED・キャスト・配信先を含む王道アニメ15作品分のテスト用データを格納する（Codex Cloud オフライン環境でのテスト・開発の土台とする）。
5. functions/api/[[route]].ts に Hono の骨格と `GET /api/health` を実装する。
6. ベイジアン加重平均の計算ユーティリティ（src/lib/ranking.ts）と、そのユニットテスト（Vitest）を書く。

【完了条件】
- npm run lint / npm run typecheck / npm run test / npm run build がすべてオフライン環境で通ること。
- 外部APIへの通信は行わないこと。
```

**マージ前チェック**: PR 内のテストが緑で、`package.json` と `wrangler.toml` と `scripts/fixtures/sample-works.json` が揃っていればマージ！

---

## PR 2：歴代データ収集バッチ＆静的JSONビルダー＋GitHub Actions

> PR 1 をマージしたら、次を Codex Cloud に貼り付けてください。

```text
AGENTS.md と SPEC.md を読み込み、PR 2 として「歴代アニメのデータ収集バッチ」と「Cloudflare Pages 向け静的JSONビルダー」を実装してください。

【やること】
1. scripts/ 配下に以下を TypeScript で実装する（外部通信はすべてレート制限＋リトライ＋適切な User-Agent 付き）：
   - fetch-wikidata.ts：Wikidata SPARQL および Wikipedia MediaWiki API から日本の歴代アニメ一覧（TV/劇場版/OVA）と外部IDを取得・正規化
   - enrich-anilist.ts：AniList GraphQL API から続編・映画の関連関係（relations）、ジャンル、キャスト・スタッフ、あらすじを補完
   - enrich-jikan.ts：Jikan API から OP/ED 主題歌（曲名・アーティスト・話数）を低速（1〜2req/秒）で補完
   - enrich-tmdb.ts：TMDB API（環境変数 TMDB_ACCESS_TOKEN）からポスターURL・バナーURLのみを取得（画像ファイルの保存は禁止）
   - build-static-json.ts：正規化済みデータから SPEC.md 4.2 のバケット分割形式で public/data/ 配下に静的JSONを書き出す（index-lite.json / meta.json / rankings/*.json / buckets/<year_or_decade>.json）
2. --from-fixtures オプションを build-static-json.ts に用意し、scripts/fixtures/sample-works.json からオフラインで public/data/ を生成できるようにする。
3. .github/workflows/sync-anime-data.yml を作成し、毎週日曜の定期実行＋手動実行（workflow_dispatch）で差分収集→静的JSON生成→コミット（またはビルド準備）まで行えるようにする。初回テスト用に「年代範囲指定（例: 2016〜2026）」の入力パラメータも設ける。
4. パーサー・正規化・バケット分割のユニットテストをすべてフィクスチャ（オフライン）で書く。

【完了条件】
- オフラインのまま `npm run build:data:fixtures` で public/data/ が生成され、ファイル数がバケット分割で抑えられていること。
- lint / typecheck / test / build がすべて通ること。
```

**マージ前チェック**: `public/data/index-lite.json` と `public/data/buckets/` がフィクスチャから正常に生成されるテストが通っていればマージ！

---

## PR 3：Filmarks風フロントエンドUI（ランキング・歴代検索・作品詳細）

> PR 2 をマージしたら、次を Codex Cloud に貼り付けてください。

```text
AGENTS.md と SPEC.md を読み込み、PR 3 として Filmarks ベースのフロントエンドUIを実装してください。

【デザイン・UI要件（重要）】
- 白基調（背景 #F4F6F9、カード #FFFFFF、アクセント #EAB308、Clip #0EA5E9）。スマホ幅（375px〜430px）で最も美しく操作しやすいレスポンシブPWAにする（PC幅ではポスターグリッドを4〜5列に展開）。
- 画像URLが無い・読み込み失敗した作品でも崩れないよう、作品IDに応じた落ち着いたグラデーション＋タイトル表記のフォールバックポスターコンポーネントを用意する。
- 閲覧・検索・ランキングは public/data/ の静的JSONを読み込んで表示する（API通信不要で爆速表示）。

【実装する画面】
1. ランキング画面（/）：
   - タブ（総合歴代 / 今期 / TV / 劇場版 / 年代別）＋ ジャンル・制作会社絞り込み
   - ポスター2列グリッド（デフォルト）⇔ コンパクト順位リストの切替
   - 各カードに順位、3:4ポスター、タイトル、★平均点（小数点第2位）＆評価数、Clip! / Mark! ボタン
2. 歴代DB検索画面（/explore）：
   - タイトル・制作会社・監督・声優・OP/ED歌手での即時インクリメンタル検索
   - 種別・年代/クール・原作区分・ジャンル・並び替えフィルタ
3. 作品詳細画面（/works/:id）：
   - キービジュアル、基本情報、★平均点＆歴代順位、Clip! / Mark! ボタン
   - 続編・前作・映画の関連作品ツリー（横スクロールカード、タップで該当作の詳細へ遷移）
   - OP / ED 主題歌一覧（OP/EDバッジ、曲名、アーティスト、対象話数、MVリンク）
   - 作品プロパティ（制作会社・原作・監督・主要キャスト・国内配信サービスリンク）
   - 評価分布ヒストグラム（★1〜5）＋ネタバレ折り畳み付きレビュー表示枠
4. フッターに Wikidata / Wikipedia (CC BY-SA 4.0) / AniList / TMDB の出典・クレジット表記と削除要請リンクを配置する。
5. 未ログイン状態でも UI 確認できるよう、Clip! / Mark! / 仮評価は localStorage に一時保存して即座に動くようにする（PR 4 でサーバー保存に繋ぎ替える）。

【完了条件】
- フィクスチャから生成した public/data/ で全画面・全フィルタ・詳細遷移・ネタバレ開閉が動作すること。
- コンポーネントテストと lint / typecheck / test / build がすべて通ること。
```

**マージ前チェック**: この時点で Cloudflare Pages のプレビューURLが開けるので、スマホから実際の画面を触って確認！

---

## PR 4：Google認証・評価投稿API・マイリスト・加重平均ランキング連携

> PR 3 をマージして画面を確認したら、最後の PR 4 を Codex Cloud に貼り付けてください。

```text
AGENTS.md と SPEC.md と schema.sql を読み込み、PR 4 として認証・評価投稿API・マイページを実装してください。

【やること】
1. Cloudflare Pages Functions + Hono（functions/api/[[route]].ts）に SPEC.md セクション5 の全エンドポイントを実装する：
   - Google OAuth (PKCE) + HttpOnly / Secure / SameSite=Lax Cookie セッション（sessions テーブル）
   - GET /api/me、GET /api/me/entries
   - PUT /api/works/:id/entry（Clip! / Mark! / 視聴ステータス5種 / 話数 / ★0.5〜5.0評価 / レビュー本文＋ネタバレフラグの保存）
   - DELETE /api/works/:id/entry
   - GET /api/works/:id/live（最新スコア・投票数・Clip/Mark数・最新レビュー20件）
   - GET /api/users/:handle（公開マイページ＆マイランキング）
2. 評価の追加・更新・削除時に D1 トランザクション（batch）で works テーブルの vote_count / score_sum / clip_count / mark_count / bayesian_score を整合性保って更新する。
3. 入力バリデーション（Zod 等）と XSS サニタイズ、簡易レート制限・CSRF対策（Originチェック）を入れる。
4. フロントエンドのマイページ（/me）と公開プロフィール（/u/:handle）を実装し、ログイン時は D1 へ保存・未ログイン時はログインモーダル案内へ接続する。
5. D1 モックまたはローカルテスト環境で API の統合テスト（評価登録→再評価→削除で加重平均が正しく変化すること等）を書く。

【完了条件】
- lint / typecheck / test / build がすべてオフライン環境で通ること。
- 秘密情報（APIキーやシークレット）がコード内にハードコードされていないこと。
```

---

## 補足：公開後のデータ拡張手順
1. まずは GitHub Actions の `sync-anime-data` を **直近10年（2016〜2026）** で手動実行し、数千作品＋キービジュアル＋OP/ED＋続編が正しく表示されることを確認する。
2. 問題なければ年代を **1960〜2015** まで広げてバッチを実行し、歴代約14,700作品のフルデータベースを完成させる。
