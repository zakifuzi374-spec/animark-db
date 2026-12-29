# AGENTS.md — 歴代アニメDB＆評価ランキングアプリ（Codex Cloud 開発ルール）

このファイルは、このリポジトリで開発を行うすべてのAIエージェント（Codex Cloud を含む）および開発者が従う共通ルールです。

## 1. プロジェクト概要
- **目的**: 日本で歴代放送・公開されたアニメ作品（TV・劇場版・OVA・Web）を網羅し、誰でも閲覧・検索・評価・視聴管理・ランキング確認ができる公開Webアプリ。
- **UIの参考元**: **Filmarks（フィルマークス）** をベースにする。
  - 白基調のクリーンなデザイン（背景 `#F4F6F9`、カード `#FFFFFF`、アクセント `#F5B800` / `#EAB308` のゴールド系）。
  - 縦長3:4のキービジュアル（ポスター）を主役にしたカードグリッド。
  - ワンタップの **`Clip!`（見たい）** と **`Mark!`（見た・★評価・レビュー）** 導線。
  - 評価は **★5.0満点（0.5刻み入力、平均点は小数点第2位まで表示）**。
  - レビューには **ネタバレ折り畳み（ぼかし＋タップ表示）** を必須搭載。
  - 作品詳細には、Filmarks の良さ（配信サービス一覧・評価分布）に加えて、アニメDBに必須の **続編/映画の関連ツリー** と **OP/ED主題歌一覧** を統合する。
- **コスト制約（厳守）**: **完全0円（月額$0）** で運用する。有料プランや課金必須サービス（R2のクレカ必須構成を含む）は使わない。

## 2. 技術スタック（Cloudflare 完全0円構成）
- **フロントエンド**: React + Vite + TypeScript + Tailwind CSS（スマホファーストのレスポンシブPWA）
- **バックエンドAPI**: Cloudflare Pages Functions + Hono（TypeScript）
- **データベース**: Cloudflare D1（SQLite、無料枠 500MB / 500万読取行日 / 10万書込行日）
- **ホスティング**: Cloudflare Pages（静的ファイル転送無制限・無料、`*.pages.dev`）
- **データ収集バッチ**: Node.js (TypeScript) スクリプト ＋ GitHub Actions（週次自動実行・無料枠）

### 0円で落ちないための最重要アーキテクチャ制約
1. **閲覧・検索・ランキング・作品詳細の基本情報は、すべて静的JSON（`public/data/`）から配信する**。アクセスが増えても D1 の読み取り上限に当たらないようにする。
2. **D1 にアクセスするのは「評価・視聴記録の書き込み」「ログイン中ユーザーのマイリスト取得」「最新評価件数/スコア差分」のみ**に絞る。
3. **画像（キービジュアル）を自分のリポジトリやサーバーに保存・再配布しない**。TMDB等の外部公式APIから取得した画像URLを参照表示し、利用規約に従い出典ロゴ・クレジット（例: TMDB Attribution）をフッターおよび詳細に明記する。画像が無い作品はタイトル入りのきれいなグラデーションカードを自動生成してフォールバックする。

## 3. Codex Cloud 実行環境ルール
- **オフライン前提**: Codex Cloud のエージェント実行フェーズは原則インターネットに接続できない。
  - パッケージ追加や依存解決は Setup Script 時に完結している前提で作業する。
  - テスト実行時に外部API（Wikipedia / Wikidata / AniList / Jikan / TMDB）へ直接アクセスしない。必ず `scripts/fixtures/` のモックJSONを使ってユニットテスト・ビルドテストを通すこと。
- **検証コマンド（PR作成前に必ず全通過させる）**:
  - `npm run lint`
  - `npm run typecheck`
  - `npm run test`
  - `npm run build`
- **秘密情報禁止**: APIキー（TMDB等）やOAuthシークレットをコードやコミットに含めない。必ず環境変数（`.dev.vars` / Cloudflare Secrets / GitHub Secrets）経由で読む。

## 4. ディレクトリ構成
```text
/
├─ AGENTS.md                # 本ファイル
├─ SPEC.md                  # 機能・DB・API・UIの詳細仕様
├─ schema.sql               # Cloudflare D1 用 SQLite スキーマ
├─ wrangler.toml            # Cloudflare Pages / D1 設定
├─ src/                     # フロントエンド (React + Vite + Tailwind)
│  ├─ components/           # Filmarks風カード・★評価・続編ツリー・OP/ED等
│  ├─ pages/                # ランキング / 歴代DB / 作品詳細 / マイリスト
│  └─ lib/                  # 静的JSONローダー・APIクライアント・加重平均計算
├─ functions/               # Cloudflare Pages Functions (Hono API)
│  └─ api/[[route]].ts
├─ scripts/                 # データ収集・静的JSON生成バッチ (GitHub Actions用)
│  ├─ fetch-wikidata.ts
│  ├─ enrich-anilist.ts
│  ├─ enrich-jikan.ts
│  ├─ enrich-tmdb.ts
│  ├─ build-static-json.ts
│  └─ fixtures/             # オフラインテスト用サンプルデータ
└─ .github/workflows/       # 定期データ更新バッチ (GitHub Actions)
```

## 5. コーディング・品質基準
- TypeScript strict モード有効、`any` の乱用禁止。
- DBクエリは必ずプリペアドステートメント（バインドパラメータ）を使い、SQLインジェクションを防ぐ。
- ユーザー入力のレビュー本文はサニタイズし、XSSを防ぐ。
- モバイル幅（375px〜430px）で横スクロール崩れが出ないことを最優先し、PC幅（1024px〜）ではポスターグリッド列数（4〜5列）を自然に広げる。
- 変更は小さなPR単位で行い、既存のテストを壊さない。
