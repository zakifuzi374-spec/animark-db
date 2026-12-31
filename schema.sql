-- Cloudflare D1 (SQLite) Schema for AniMark (Filmarks-style Anime DB)
-- 歴代約14,700作品＋主題歌・関連作・評価・視聴管理を500MB無料枠に余裕で収める設計

PRAGMA foreign_keys = ON;

-- 1. シリーズ（フランチャイズ親）
CREATE TABLE IF NOT EXISTS series (
  id TEXT PRIMARY KEY,              -- slug例: "attack-on-titan"
  title_ja TEXT NOT NULL,
  title_en TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. 作品本体（TV / 劇場版 / OVA / ONA / Special）
CREATE TABLE IF NOT EXISTS works (
  id TEXT PRIMARY KEY,              -- slug例: "frieren-2023"
  series_id TEXT REFERENCES series(id) ON DELETE SET NULL,
  title_ja TEXT NOT NULL,
  title_kana TEXT,
  title_en TEXT,
  media_type TEXT NOT NULL CHECK (media_type IN ('TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL')),
  season_year INTEGER,              -- 放送/公開年 (例: 2023)
  season_cour TEXT CHECK (season_cour IN ('WINTER', 'SPRING', 'SUMMER', 'AUTUMN') OR season_cour IS NULL),
  start_date TEXT,                  -- YYYY-MM-DD
  end_date TEXT,                    -- YYYY-MM-DD
  episodes INTEGER,                 -- 総話数（劇場版は1）
  duration_min INTEGER,             -- 1話あたりの尺（分）
  studio TEXT,                      -- 主制作会社
  source_type TEXT CHECK (source_type IN ('MANGA', 'LIGHT_NOVEL', 'ORIGINAL', 'GAME', 'NOVEL', 'VISUAL_NOVEL', 'OTHER') OR source_type IS NULL),
  genres_json TEXT NOT NULL DEFAULT '[]',   -- JSON配列: ["ファンタジー","冒険"]
  synopsis TEXT,
  poster_url TEXT,                  -- 外部参照URLのみ（自前保存禁止）
  poster_source TEXT,               -- 'TMDB' | 'ANILIST' | NULL
  banner_url TEXT,                  -- 外部参照URLのみ
  official_url TEXT,
  -- 外部データ連携用ID（重複防止・定期更新キー）
  wikidata_id TEXT UNIQUE,          -- 例: "Q114006684"
  wikipedia_title TEXT,             -- 日本語Wikipedia記事名
  anilist_id INTEGER UNIQUE,
  mal_id INTEGER UNIQUE,
  tmdb_id INTEGER,
  -- 集計キャッシュ（静的JSON書き出し＆ランキング高速化用）
  clip_count INTEGER NOT NULL DEFAULT 0,
  mark_count INTEGER NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0,
  score_sum REAL NOT NULL DEFAULT 0.0,      -- 5.0満点の合計
  bayesian_score REAL NOT NULL DEFAULT 0.0, -- 加重平均スコア
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_works_series ON works(series_id);
CREATE INDEX IF NOT EXISTS idx_works_year_cour ON works(season_year DESC, season_cour);
CREATE INDEX IF NOT EXISTS idx_works_type ON works(media_type);
CREATE INDEX IF NOT EXISTS idx_works_ranking ON works(bayesian_score DESC, vote_count DESC);
CREATE INDEX IF NOT EXISTS idx_works_title_ja ON works(title_ja);

-- 3. 続編・映画・関連作品のつながり（有向グラフ）
CREATE TABLE IF NOT EXISTS relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  to_work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (
    relation_type IN ('SEQUEL', 'PREQUEL', 'MOVIE', 'SIDE_STORY', 'SPIN_OFF', 'SUMMARY', 'ALTERNATIVE', 'OTHER')
  ),
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(from_work_id, to_work_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_relations_from ON relations(from_work_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_relations_to ON relations(to_work_id);

-- 4. 主題歌（OP / ED / 挿入歌）
CREATE TABLE IF NOT EXISTS themes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  theme_type TEXT NOT NULL CHECK (theme_type IN ('OP', 'ED', 'INSERT')),
  seq INTEGER NOT NULL DEFAULT 1,   -- OP1, OP2 などの連番
  title TEXT NOT NULL,
  artist TEXT,
  episodes_note TEXT,               -- 例: "1〜16話"
  mv_url TEXT,                      -- 公式YouTube MV等の外部リンク
  UNIQUE(work_id, theme_type, seq, title)
);

CREATE INDEX IF NOT EXISTS idx_themes_work ON themes(work_id, theme_type, seq);

-- 5. スタッフ・キャスト
CREATE TABLE IF NOT EXISTS credits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  role_type TEXT NOT NULL CHECK (role_type IN ('DIRECTOR', 'WRITER', 'MUSIC', 'CHARACTER_DESIGN', 'CAST', 'STUDIO')),
  person_name TEXT NOT NULL,
  character_name TEXT,              -- CAST時のみキャラ名
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_credits_work ON credits(work_id, role_type, sort_order);

-- 6. 配信サービスリンク（Filmarks風のVOD導線）
CREATE TABLE IF NOT EXISTS streaming_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  service_name TEXT NOT NULL,       -- 例: "Netflix", "dアニメストア", "Prime Video"
  plan_type TEXT NOT NULL DEFAULT 'UNLIMITED' CHECK (plan_type IN ('UNLIMITED', 'RENTAL', 'FREE')),
  url TEXT NOT NULL,
  UNIQUE(work_id, service_name)
);

CREATE INDEX IF NOT EXISTS idx_streaming_work ON streaming_links(work_id);

-- 7. ユーザー（Google OAuth等の軽量アカウント）
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,              -- UUID
  provider TEXT NOT NULL,           -- 'google' | 'github'
  provider_sub TEXT NOT NULL,
  handle TEXT NOT NULL UNIQUE,      -- 表示ID（@handle）
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, provider_sub)
);

-- 8. セッション（HttpOnly Cookie用）
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- 8b. パスワード認証資格情報（PBKDF2-SHA256）
CREATE TABLE IF NOT EXISTS user_credentials (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8c. プロフィール拡張（自己紹介・アバターカラー）
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bio TEXT NOT NULL DEFAULT '',
  avatar_color TEXT NOT NULL DEFAULT '#E50914',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8d. フォロー関係
CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, followee_id)
);

CREATE INDEX IF NOT EXISTS idx_follows_followee ON follows(followee_id);

-- 8e. 視聴プラットフォーム設定
CREATE TABLE IF NOT EXISTS user_platforms (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  platforms TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8f. Muse 連携トークン（追加・更新専用／削除不可スコープ）
CREATE TABLE IF NOT EXISTS sync_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'muse',
  label TEXT NOT NULL DEFAULT 'Muse',
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'append_only' CHECK (scope = 'append_only'),
  last_used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sync_tokens_user ON sync_tokens(user_id, revoked_at);

-- 8g. Muse 同期実行履歴
CREATE TABLE IF NOT EXISTS sync_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'muse',
  source TEXT NOT NULL DEFAULT 'muse',
  added_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  unmatched_json TEXT NOT NULL DEFAULT '[]',
  synced_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sync_runs_user ON sync_runs(user_id, synced_at DESC);

-- 9. ユーザーの視聴管理・評価・レビュー（Clip! / Mark! / ★5.0満点）
CREATE TABLE IF NOT EXISTS user_entries (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PLAN_TO_WATCH' CHECK (
    status IN ('WATCHING', 'COMPLETED', 'PLAN_TO_WATCH', 'ON_HOLD', 'DROPPED')
  ),
  is_clipped INTEGER NOT NULL DEFAULT 0 CHECK (is_clipped IN (0, 1)), -- Clip!（見たい）
  is_marked INTEGER NOT NULL DEFAULT 0 CHECK (is_marked IN (0, 1)),   -- Mark!（見た）
  watched_episodes INTEGER NOT NULL DEFAULT 0 CHECK (watched_episodes >= 0),
  score REAL CHECK (score IS NULL OR (score >= 0.5 AND score <= 5.0 AND (score * 2) = CAST(score * 2 AS INTEGER))),
  review_body TEXT,
  has_spoiler INTEGER NOT NULL DEFAULT 0 CHECK (has_spoiler IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, work_id)
);

CREATE INDEX IF NOT EXISTS idx_entries_work_review ON user_entries(work_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_entries_user_status ON user_entries(user_id, status, updated_at DESC);

-- 10. ランキング集計メタ（ベイジアン加重平均パラメータ）
CREATE TABLE IF NOT EXISTS ranking_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  global_mean_score REAL NOT NULL DEFAULT 3.5, -- 全体平均 C
  min_votes_threshold INTEGER NOT NULL DEFAULT 10, -- 信頼しきい値 m
  total_works INTEGER NOT NULL DEFAULT 0,
  last_built_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO ranking_meta (id, global_mean_score, min_votes_threshold, total_works)
VALUES (1, 3.5, 10, 0);
