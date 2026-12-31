import { Hono, type Context } from 'hono'
import { handle } from 'hono/cloudflare-pages'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { avatarColors, statuses, type Entry } from '../../src/lib/record'
import { sanitizePlatforms, type PlatformId } from '../../src/lib/platforms'
import type { Item } from '../../src/lib/catalog'
import { rankingUpdate } from '../../src/lib/ranking'
import {
  matchMuseWork,
  mergeMuseEntry,
  normalizeMuseKind,
  type StoredEntryRow,
} from '../../src/lib/muse-match'

type Env = {
  Bindings: {
    DB: D1Database
    ASSETS: Fetcher
    GOOGLE_CLIENT_ID?: string
    GOOGLE_CLIENT_SECRET?: string
  }
  Variables: { uid: string }
}
type C = Context<Env>
export const app = new Hono<Env>().basePath('/api')
const cookie = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' } as const
const sid = '__Host-animark'
const uuid = () => crypto.randomUUID()
const HANDLE_RE = /^[a-zA-Z0-9_]{3,24}$/
const ALLOWED_COLORS = new Set<string>(avatarColors)

function toBase64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}
async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return toBase64Url(new Uint8Array(bytes))
}
async function hashPassword(password: string, saltHex?: string) {
  const salt = saltHex
    ? Uint8Array.from(saltHex.match(/../g)!.map((h) => parseInt(h, 16)))
    : crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  )
  return {
    hash: toBase64Url(new Uint8Array(bits)),
    salt: Array.from(salt, (b) => b.toString(16).padStart(2, '0')).join(''),
  }
}
function constantEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
function google(c: C) {
  return !!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET)
}
function plain(s: string) {
  return s.trim().replaceAll('<', '＜').replaceAll('>', '＞')
}
function cleanHandle(v: unknown) {
  if (typeof v !== 'string') return ''
  return v.trim().replace(/^@+/, '').toLowerCase()
}
async function input(c: C) {
  const v: unknown = await c.req.json().catch(() => null)
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

const booted = new WeakSet<D1Database>()
async function ensureTables(db: D1Database) {
  if (booted.has(db)) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_credentials (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_profiles (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        bio TEXT NOT NULL DEFAULT '',
        avatar_color TEXT NOT NULL DEFAULT '#E50914',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS follows (
        follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (follower_id, followee_id)
      )`,
    ),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_follows_followee ON follows(followee_id)`),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_platforms (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        platforms TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS sync_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL DEFAULT 'muse',
        label TEXT NOT NULL DEFAULT 'Muse',
        token_hash TEXT NOT NULL UNIQUE,
        token_prefix TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'append_only',
        last_used_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        revoked_at TEXT
      )`,
    ),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_sync_tokens_user ON sync_tokens(user_id, revoked_at)`),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS sync_runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL DEFAULT 'muse',
        source TEXT NOT NULL DEFAULT 'muse',
        added_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        unmatched_json TEXT NOT NULL DEFAULT '[]',
        synced_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
    ),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_sync_runs_user ON sync_runs(user_id, synced_at DESC)`),
  ])
  booted.add(db)
}

function parsePlatforms(raw?: string | null): PlatformId[] {
  if (!raw) return []
  try {
    return sanitizePlatforms(JSON.parse(raw))
  } catch {
    return []
  }
}

async function sessionUser(c: C) {
  const token = getCookie(c, sid)
  if (!token) return null
  await ensureTables(c.env.DB)
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.display_name AS name, u.handle, u.provider,
      coalesce(p.bio, '') AS bio,
      coalesce(p.avatar_color, '#E50914') AS color,
      coalesce(up.platforms, '[]') AS platforms_json,
      (SELECT count(*) FROM follows WHERE followee_id = u.id) AS followers,
      (SELECT count(*) FROM follows WHERE follower_id = u.id) AS following
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN user_profiles p ON p.user_id = u.id
    LEFT JOIN user_platforms up ON up.user_id = u.id
    WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
  )
    .bind(await digest(token))
    .first<{
      id: string
      name: string
      handle: string
      provider: string
      bio: string
      color: string
      platforms_json: string
      followers: number
      following: number
    }>()
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    provider: row.provider,
    bio: row.bio,
    color: row.color,
    platforms: parsePlatforms(row.platforms_json),
    followers: row.followers,
    following: row.following,
  }
}

const limits = new Map<string, number>()
let minute = 0
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  const isExternalSync = c.req.path.startsWith('/api/sync/')
  if (
    !isExternalSync &&
    c.req.method !== 'GET' &&
    c.req.header('Origin') !== new URL(c.req.url).origin
  )
    return c.json({ error: 'Origin' }, 403)
  const now = Math.floor(Date.now() / 60000)
  if (now !== minute) {
    limits.clear()
    minute = now
  }
  const authPath =
    c.req.path.endsWith('/guest') ||
    c.req.path.endsWith('/register') ||
    c.req.path.endsWith('/login')
  const key = (c.req.header('CF-Connecting-IP') ?? 'local') + (authPath ? ':auth' : ':api')
  const count = (limits.get(key) ?? 0) + 1
  if (count > (authPath ? 15 : 180) || limits.size > 20000)
    return c.json({ error: 'rate limit' }, 429)
  limits.set(key, count)
  await next()
})
app.use('/sync/*', bodyLimit({ maxSize: 262144 }))
app.use('*', async (c, next) => {
  if (c.req.path.startsWith('/api/sync/')) return next()
  return bodyLimit({ maxSize: 32768 })(c, next)
})
app.get('/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1').first()
    return c.json({ ok: true })
  } catch {
    return c.json({ ok: false }, 503)
  }
})
async function login(
  c: C,
  provider: 'guest' | 'google',
  sub: string,
  name: string,
  handle = 'user_' + uuid().replaceAll('-', '').slice(0, 12),
) {
  const db = c.env.DB
  await ensureTables(db)
  const token = uuid() + uuid()
  const [user] = await db.batch([
    db
      .prepare(
        `INSERT INTO users(id,provider,provider_sub,display_name,handle) VALUES(?,?,?,?,?)
 ON CONFLICT(provider,provider_sub) DO UPDATE SET display_name=excluded.display_name
 ON CONFLICT(handle) DO NOTHING RETURNING display_name AS name,handle`,
      )
      .bind(uuid(), provider, sub, name, handle),
    db
      .prepare(
        `INSERT INTO sessions(token_hash,user_id,expires_at) SELECT ?,id,datetime('now','+30 days') FROM users WHERE provider=? AND provider_sub=?`,
      )
      .bind(await digest(token), provider, sub),
  ])
  if (!user.results.length) return c.json({ error: 'このハンドルは使用済みです' }, 409)
  setCookie(c, sid, token, { ...cookie, maxAge: 2592000 })
  return provider === 'google' ? c.redirect('/me') : c.json(user.results[0], 201)
}
app.post('/auth/register', async (c) => {
  const data = await input(c)
  const name = typeof data?.displayName === 'string' ? plain(data.displayName) : ''
  const handle = cleanHandle(data?.handle)
  const password = typeof data?.password === 'string' ? data.password : ''
  if (!name || name.length > 40) return c.json({ error: '表示名は1〜40文字で入力してください' }, 400)
  if (!HANDLE_RE.test(handle))
    return c.json({ error: 'IDは英数字と _ で3〜24文字にしてください' }, 400)
  if (password.length < 6 || password.length > 128)
    return c.json({ error: 'パスワードは6文字以上で入力してください' }, 400)
  const db = c.env.DB
  await ensureTables(db)
  const exists = await db.prepare('SELECT 1 FROM users WHERE handle=?').bind(handle).first()
  if (exists) return c.json({ error: 'このIDはすでに使われています' }, 409)
  const id = uuid()
  const token = uuid() + uuid()
  const { hash, salt } = await hashPassword(password)
  const color = avatarColors[Math.floor(Math.random() * avatarColors.length)]
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO users(id,provider,provider_sub,display_name,handle) VALUES(?,?,?,?,?)`,
        )
        .bind(id, 'password', handle, name, handle),
      db
        .prepare(`INSERT INTO user_credentials(user_id,password_hash,salt) VALUES(?,?,?)`)
        .bind(id, hash, salt),
      db
        .prepare(`INSERT INTO user_profiles(user_id,bio,avatar_color) VALUES(?,?,?)`)
        .bind(id, '', color),
      db
        .prepare(
          `INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+30 days'))`,
        )
        .bind(await digest(token), id),
    ])
  } catch {
    return c.json({ error: 'このIDはすでに使われています' }, 409)
  }
  setCookie(c, sid, token, { ...cookie, maxAge: 2592000 })
  return c.json(
    {
      name,
      handle,
      provider: 'password',
      bio: '',
      color,
      platforms: [],
      followers: 0,
      following: 0,
    },
    201,
  )
})
app.post('/auth/login', async (c) => {
  const data = await input(c)
  const handle = cleanHandle(data?.handle)
  const password = typeof data?.password === 'string' ? data.password : ''
  if (!handle || !password)
    return c.json({ error: 'ID とパスワードを入力してください' }, 400)
  const db = c.env.DB
  await ensureTables(db)
  const row = await db
    .prepare(
      `SELECT u.id, u.display_name AS name, u.handle, u.provider,
        c.password_hash, c.salt,
        coalesce(p.bio, '') AS bio,
        coalesce(p.avatar_color, '#E50914') AS color
      FROM users u
      JOIN user_credentials c ON c.user_id = u.id
      LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE u.handle = ?`,
    )
    .bind(handle)
    .first<{
      id: string
      name: string
      handle: string
      provider: string
      password_hash: string
      salt: string
      bio: string
      color: string
    }>()
  if (!row) return c.json({ error: 'ID またはパスワードが正しくありません' }, 401)
  const { hash } = await hashPassword(password, row.salt)
  if (!constantEqual(hash, row.password_hash))
    return c.json({ error: 'ID またはパスワードが正しくありません' }, 401)
  const token = uuid() + uuid()
  await db
    .prepare(
      `INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+30 days'))`,
    )
    .bind(await digest(token), row.id)
    .run()
  setCookie(c, sid, token, { ...cookie, maxAge: 2592000 })
  return c.json({
    name: row.name,
    handle: row.handle,
    provider: row.provider,
    bio: row.bio,
    color: row.color,
  })
})
app.post('/auth/guest', async (c) => {
  const data = await input(c)
  const name = data?.displayName ?? data?.name
  const handle = data?.handle
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 40 ||
    (handle !== undefined && (typeof handle !== 'string' || !HANDLE_RE.test(handle)))
  )
    return c.json({ error: '表示名またはハンドルを確認してください' }, 400)
  return login(c, 'guest', uuid(), plain(name), handle?.toLowerCase())
})
const redirect = (c: C) => new URL('/api/auth/google/callback', c.req.url).href
const flow = '__Host-oauth'
app.get('/auth/google', async (c) => {
  if (!google(c)) return c.json({ error: 'Google未設定' }, 503)
  const state = uuid(),
    verifier = uuid() + uuid()
  setCookie(c, flow, state + '.' + verifier, { ...cookie, maxAge: 600 })
  const params = new URLSearchParams({
    state,
    client_id: c.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirect(c),
    response_type: 'code',
    scope: 'openid profile',
    code_challenge_method: 'S256',
    code_challenge: await digest(verifier),
  })
  return c.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params)
})
async function callback(c: C) {
  const [state, verifier] = (getCookie(c, flow) ?? '').split('.')
  const code = c.req.query('code')
  if (!google(c) || !verifier || !state || state !== c.req.query('state') || !code)
    return c.json({ error: 'OAuth state' }, 400)
  deleteCookie(c, flow, cookie)
  const token = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: c.env.GOOGLE_CLIENT_ID!,
      client_secret: c.env.GOOGLE_CLIENT_SECRET!,
      code,
      code_verifier: verifier,
      redirect_uri: redirect(c),
      grant_type: 'authorization_code',
    }),
  })
  const access = token.ok && ((await token.json()) as { access_token: string }).access_token
  if (!access) return c.json({ error: 'OAuth token' }, 401)
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + access },
  })
  const info = response.ok && ((await response.json()) as { sub: string; name?: string })
  if (!info || !info.sub) return c.json({ error: 'OAuth profile' }, 401)
  return login(c, 'google', info.sub, plain(info.name ?? '').slice(0, 40) || 'アニメファン')
}
app.get('/auth/google/callback', callback)
app.get('/auth/callback/google', callback)

app.get('/feed', async (c) => {
  const db = c.env.DB
  const [reviews, picks] = await db.batch<{
    id: string
    handle: string
    name: string
    score: number
    spoiler?: number
  }>([
    db.prepare(`SELECT work_id AS id, display_name AS name, handle, score,
      review_body AS body, has_spoiler AS spoiler
      FROM user_entries e JOIN users u ON u.id=e.user_id
      WHERE review_body IS NOT NULL AND trim(review_body) <> ''
      ORDER BY e.updated_at DESC,e.rowid DESC LIMIT 20`),
    db.prepare(`WITH recent AS (
      SELECT user_id,work_id,score,updated_at,
        row_number() OVER (PARTITION BY user_id ORDER BY updated_at DESC,rowid DESC) AS recency
      FROM user_entries WHERE score IS NOT NULL
    ), favorites AS (
      SELECT *, max(updated_at) OVER (PARTITION BY user_id) AS activity,
        row_number() OVER (PARTITION BY user_id ORDER BY score DESC,recency) AS position
      FROM recent WHERE recency <= 10
    )
    SELECT handle,display_name AS name,work_id AS id,score
    FROM favorites f JOIN users u ON u.id=f.user_id WHERE position <= 3 AND score >= 4.0
    ORDER BY activity DESC,handle,position LIMIT 24`),
  ])
  const users = new Map<
    string,
    { handle: string; name: string; picks: { id: string; score: number }[] }
  >()
  for (const { handle, name, id, score } of picks.results) {
    if (!users.has(handle) && users.size === 8) break
    if (!users.has(handle)) users.set(handle, { handle, name, picks: [] })
    users.get(handle)!.picks.push({ id, score })
  }
  return c.json({
    reviews: reviews.results.map((r) => ({ ...r, spoiler: !!r.spoiler })),
    users: [...users.values()],
  })
})

app.get('/users/:handle', async (c) => {
  const db = c.env.DB
  await ensureTables(db)
  const viewer = await sessionUser(c)
  const targetHandle = cleanHandle(c.req.param('handle'))
  const user = await db
    .prepare(
      `SELECT u.id, u.display_name AS name, u.handle,
        coalesce(p.bio, '') AS bio,
        coalesce(p.avatar_color, '#E50914') AS color,
        (SELECT count(*) FROM follows WHERE followee_id = u.id) AS followers,
        (SELECT count(*) FROM follows WHERE follower_id = u.id) AS following
      FROM users u
      LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE u.handle = ?`,
    )
    .bind(targetHandle)
    .first<{
      id: string
      name: string
      handle: string
      bio: string
      color: string
      followers: number
      following: number
    }>()
  if (!user) return c.json({ error: 'not found' }, 404)
  const [entries, followRow] = await db.batch([
    db
      .prepare(
        'SELECT work_id AS id,score,status,is_clipped AS clip,is_marked AS mark FROM user_entries WHERE user_id=? AND score IS NOT NULL ORDER BY score DESC,updated_at DESC',
      )
      .bind(user.id),
    viewer
      ? db
          .prepare('SELECT 1 AS ok FROM follows WHERE follower_id=? AND followee_id=?')
          .bind(viewer.id, user.id)
      : db.prepare('SELECT 0 AS ok WHERE 0'),
  ])
  return c.json({
    user: {
      name: user.name,
      handle: user.handle,
      bio: user.bio,
      color: user.color,
      followers: user.followers,
      following: user.following,
      isFollowing: followRow.results.length > 0,
    },
    entries: entries.results,
  })
})
app.get('/works/:id/live', async (c) => {
  const id = c.req.param('id')
  const query = (sql: string) => c.env.DB.prepare(sql).bind(id)
  const [work, groups, reviews] = await c.env.DB.batch<Record<string, number>>([
    query(
      'SELECT vote_count AS votes,score_sum,clip_count,mark_count,bayesian_score FROM works WHERE id=?',
    ),
    query(
      'SELECT CAST(score*2 AS INTEGER) AS bin,count(*) AS n FROM user_entries WHERE work_id=? AND score IS NOT NULL GROUP BY score',
    ),
    query(
      `SELECT display_name AS name,handle,score,review_body AS body,has_spoiler AS spoiler FROM user_entries JOIN users ON users.id=user_id WHERE work_id=? AND review_body IS NOT NULL ORDER BY updated_at DESC,user_entries.rowid DESC LIMIT 20`,
    ),
  ])
  const stats = work.results[0] ?? {
    votes: 0,
    score_sum: 0,
    clip_count: 0,
    mark_count: 0,
    bayesian_score: 0,
  }
  const histogram = Array(10).fill(0)
  for (const { bin, n } of groups.results) histogram[bin - 1] = n
  return c.json({
    ...stats,
    score: stats.votes ? stats.score_sum / stats.votes : 0,
    histogram,
    reviews: reviews.results.map((r) => ({ ...r, spoiler: !!r.spoiler })),
  })
})
async function syncTokenAuth(c: C) {
  const header = c.req.header('Authorization') ?? ''
  const match = header.match(/^Bearer\s+(amk_[A-Za-z0-9_-]{20,128})$/)
  if (!match) return null
  await ensureTables(c.env.DB)
  const row = await c.env.DB.prepare(
    `SELECT id, user_id, scope FROM sync_tokens WHERE token_hash = ? AND revoked_at IS NULL`,
  )
    .bind(await digest(match[1]))
    .first<{ id: string; user_id: string; scope: string }>()
  if (!row || row.scope !== 'append_only') return null
  return row
}

app.get('/sync/muse/spec', (c) => {
  const origin = new URL(c.req.url).origin
  return c.json({
    name: 'AniMark Muse Sync API',
    version: '1.0',
    policy: 'append_only_no_delete',
    deleteAllowed: false,
    recommendedSchedule: 'daily',
    auth: { type: 'bearer', header: 'Authorization: Bearer amk_...' },
    endpoints: {
      ingest: {
        method: 'POST',
        url: origin + '/api/sync/muse',
        body: {
          source: 'prime | netflix | danime | dmmtv | unext | abema | disney | hulu | bookmark | muse',
          items: [
            {
              title: '葬送のフリーレン',
              workId: 'optional-animark-work-id',
              kind: 'history | watching | bookmark | favorite | completed',
              episodes: 12,
            },
          ],
        },
        maxItemsPerRequest: 200,
      },
      readEntries: {
        method: 'GET',
        url: origin + '/api/sync/muse/entries',
      },
    },
    guarantees: [
      '既存レコードの削除はシステムレベルで禁止（DELETE は常に 403）',
      '既存の★評価・レビュー本文・ネタバレ設定は一切上書きしない',
      '視聴ステータスは前進のみ（見たい → 視聴中 → 視聴済）で後退させない',
      '視聴話数は増加方向のみ反映する',
    ],
  })
})

app.delete('/sync/*', (c) =>
  c.json({ error: 'Muse連携では削除操作は禁止されています（追加・更新のみ）' }, 403),
)

app.get('/sync/muse/entries', async (c) => {
  const auth = await syncTokenAuth(c)
  if (!auth) return c.json({ error: '連携トークンが無効です' }, 401)
  const rows = await c.env.DB.prepare(
    `SELECT work_id AS id, status, is_clipped AS clip, is_marked AS mark, watched_episodes AS episodes, score
     FROM user_entries WHERE user_id = ? ORDER BY updated_at DESC`,
  )
    .bind(auth.user_id)
    .all()
  return c.json({
    policy: 'append_only_no_delete',
    entries: rows.results.map((r) => ({ ...r, clip: !!r.clip, mark: !!r.mark })),
  })
})

app.post('/sync/muse', async (c) => {
  const auth = await syncTokenAuth(c)
  if (!auth) return c.json({ error: '連携トークンが無効です' }, 401)
  const data = await input(c)
  const rawItems = Array.isArray(data?.items) ? data.items : null
  if (!rawItems || rawItems.length === 0)
    return c.json({ error: 'items 配列を1件以上指定してください' }, 400)
  if (rawItems.length > 200)
    return c.json({ error: '1回の同期は最大200件までです' }, 400)

  const source =
    typeof data?.source === 'string' && data.source.trim()
      ? plain(data.source).slice(0, 40)
      : 'muse'

  const asset = await c.env.ASSETS.fetch(new URL('/data/index-lite.json', c.req.url).href)
  if (!asset.ok) return c.json({ error: 'catalog' }, 503)
  const catalog = (await asset.json()) as Item[]

  const db = c.env.DB
  const existingRows = await db
    .prepare(
      `SELECT work_id, status, is_clipped, is_marked, watched_episodes, score, review_body, has_spoiler
       FROM user_entries WHERE user_id = ?`,
    )
    .bind(auth.user_id)
    .all<StoredEntryRow & { work_id: string }>()
  const existingMap = new Map<string, StoredEntryRow>(
    existingRows.results.map((r) => [
      r.work_id,
      {
        status: r.status,
        is_clipped: r.is_clipped,
        is_marked: r.is_marked,
        watched_episodes: r.watched_episodes,
        score: r.score,
        review_body: r.review_body,
        has_spoiler: r.has_spoiler,
      },
    ]),
  )

  let added = 0
  let updated = 0
  let skipped = 0
  const unmatched: string[] = []
  const batch: D1PreparedStatement[] = []
  const touchedWorkIds = new Set<string>()

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      skipped++
      continue
    }
    const obj = raw as Record<string, unknown>
    const workId = typeof obj.workId === 'string' ? obj.workId.trim() : undefined
    const title = typeof obj.title === 'string' ? obj.title.trim() : undefined
    if (!workId && !title) {
      skipped++
      continue
    }
    const matched = matchMuseWork({ workId, title }, catalog)
    if (!matched) {
      if (title && unmatched.length < 50 && !unmatched.includes(title)) unmatched.push(title)
      skipped++
      continue
    }
    const kind = normalizeMuseKind(obj.kind)
    const episodes = typeof obj.episodes === 'number' ? obj.episodes : undefined
    const prev = existingMap.get(matched.id) ?? null
    const merged = mergeMuseEntry(prev, kind, episodes)
    existingMap.set(matched.id, merged.next)
    if (!merged.changed) {
      skipped++
      continue
    }
    if (merged.created) added++
    else updated++

    if (!touchedWorkIds.has(matched.id)) {
      touchedWorkIds.add(matched.id)
      batch.push(
        db
          .prepare('INSERT OR IGNORE INTO works(id,title_ja,media_type,season_year) VALUES(?,?,?,?)')
          .bind(matched.id, matched.title_ja, matched.media_type, matched.year),
      )
    }
    batch.push(
      db
        .prepare(
          `INSERT INTO user_entries(user_id,work_id,status,is_clipped,is_marked,watched_episodes,score,review_body,has_spoiler)
           VALUES(?,?,?,?,?,?,?,?,?)
           ON CONFLICT(user_id,work_id) DO UPDATE SET
             status=excluded.status,
             is_clipped=excluded.is_clipped,
             is_marked=excluded.is_marked,
             watched_episodes=excluded.watched_episodes,
             updated_at=datetime('now')`,
        )
        .bind(
          auth.user_id,
          matched.id,
          merged.next.status,
          merged.next.is_clipped,
          merged.next.is_marked,
          merged.next.watched_episodes,
          merged.next.score,
          merged.next.review_body,
          merged.next.has_spoiler,
        ),
    )
  }

  for (const wid of touchedWorkIds) {
    batch.push(db.prepare(rankingUpdate).bind(wid, wid))
  }

  const runId = uuid()
  const syncedAt = new Date().toISOString()
  batch.push(
    db
      .prepare(`UPDATE sync_tokens SET last_used_at = datetime('now') WHERE id = ?`)
      .bind(auth.id),
    db
      .prepare(
        `INSERT INTO sync_runs(id,user_id,provider,source,added_count,updated_count,skipped_count,unmatched_json,synced_at)
         VALUES(?,?,'muse',?,?,?,?,?,?)`,
      )
      .bind(runId, auth.user_id, source, added, updated, skipped, JSON.stringify(unmatched), syncedAt),
  )

  if (batch.length) await db.batch(batch)
  return c.json({
    ok: true,
    policy: 'append_only_no_delete',
    runId,
    source,
    added,
    updated,
    skipped,
    unmatched,
    syncedAt,
  })
})

app.use('*', async (c, next) => {
  const user = await sessionUser(c)
  if (c.req.path === '/api/me' && c.req.method === 'GET') return c.json({ user, google: google(c) })
  if (!user) return c.json({ error: 'ログインが必要です' }, 401)
  c.set('uid', user.id)
  await next()
})
app.patch('/me', async (c) => {
  const data = await input(c)
  if (!data) return c.json({ error: '入力内容を確認してください' }, 400)
  const uid = c.get('uid')
  const db = c.env.DB
  await ensureTables(db)
  const current = await db
    .prepare(
      `SELECT u.display_name AS name, u.handle, u.provider,
        coalesce(p.bio, '') AS bio,
        coalesce(p.avatar_color, '#E50914') AS color
      FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?`,
    )
    .bind(uid)
    .first<{ name: string; handle: string; provider: string; bio: string; color: string }>()
  if (!current) return c.json({ error: 'not found' }, 404)
  const nextName =
    data.displayName !== undefined
      ? typeof data.displayName === 'string'
        ? plain(data.displayName)
        : ''
      : current.name
  const nextHandle = data.handle !== undefined ? cleanHandle(data.handle) : current.handle
  const nextBio =
    data.bio !== undefined ? (typeof data.bio === 'string' ? plain(data.bio) : '') : current.bio
  const nextColor =
    data.color !== undefined
      ? typeof data.color === 'string' && ALLOWED_COLORS.has(data.color)
        ? data.color
        : ''
      : current.color
  const nextPlatforms =
    data.platforms !== undefined ? sanitizePlatforms(data.platforms) : undefined
  if (!nextName || nextName.length > 40)
    return c.json({ error: '表示名は1〜40文字で入力してください' }, 400)
  if (!HANDLE_RE.test(nextHandle))
    return c.json({ error: 'IDは英数字と _ で3〜24文字にしてください' }, 400)
  if (nextBio.length > 160) return c.json({ error: '自己紹介は160文字以内にしてください' }, 400)
  if (!nextColor) return c.json({ error: 'カラー指定が不正です' }, 400)
  if (nextHandle !== current.handle) {
    const taken = await db
      .prepare('SELECT 1 FROM users WHERE handle=? AND id<>?')
      .bind(nextHandle, uid)
      .first()
    if (taken) return c.json({ error: 'このIDはすでに使われています' }, 409)
  }
  const stmts = [
    db
      .prepare('UPDATE users SET display_name=?, handle=? WHERE id=?')
      .bind(nextName, nextHandle, uid),
    db
      .prepare(
        `INSERT INTO user_profiles(user_id,bio,avatar_color,updated_at) VALUES(?,?,?,datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET bio=excluded.bio, avatar_color=excluded.avatar_color, updated_at=datetime('now')`,
      )
      .bind(uid, nextBio, nextColor),
  ]
  if (nextPlatforms !== undefined) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO user_platforms(user_id,platforms,updated_at) VALUES(?,?,datetime('now'))
           ON CONFLICT(user_id) DO UPDATE SET platforms=excluded.platforms, updated_at=datetime('now')`,
        )
        .bind(uid, JSON.stringify(nextPlatforms)),
    )
  }
  await db.batch(stmts)
  const updated = await sessionUser(c)
  return c.json(updated)
})
app.post('/me/password', async (c) => {
  const data = await input(c)
  const currentPassword = typeof data?.currentPassword === 'string' ? data.currentPassword : ''
  const newPassword = typeof data?.newPassword === 'string' ? data.newPassword : ''
  if (newPassword.length < 6 || newPassword.length > 128)
    return c.json({ error: '新しいパスワードは6文字以上で入力してください' }, 400)
  const uid = c.get('uid')
  const db = c.env.DB
  await ensureTables(db)
  const existing = await db
    .prepare('SELECT password_hash, salt FROM user_credentials WHERE user_id=?')
    .bind(uid)
    .first<{ password_hash: string; salt: string }>()
  if (existing) {
    if (!currentPassword) return c.json({ error: '現在のパスワードを入力してください' }, 400)
    const { hash } = await hashPassword(currentPassword, existing.salt)
    if (!constantEqual(hash, existing.password_hash))
      return c.json({ error: '現在のパスワードが正しくありません' }, 401)
  }
  const { hash, salt } = await hashPassword(newPassword)
  await db.batch([
    db
      .prepare(
        `INSERT INTO user_credentials(user_id,password_hash,salt,updated_at) VALUES(?,?,?,datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash, salt=excluded.salt, updated_at=datetime('now')`,
      )
      .bind(uid, hash, salt),
    db
      .prepare(
        `UPDATE users SET provider = CASE WHEN provider = 'guest' THEN 'password' ELSE provider END WHERE id=?`,
      )
      .bind(uid),
  ])
  return c.body(null, 204)
})
app.on(['PUT', 'DELETE'], '/users/:handle/follow', async (c) => {
  const db = c.env.DB
  await ensureTables(db)
  const uid = c.get('uid')
  const target = await db
    .prepare('SELECT id FROM users WHERE handle=?')
    .bind(cleanHandle(c.req.param('handle')))
    .first<{ id: string }>()
  if (!target) return c.json({ error: 'not found' }, 404)
  if (target.id === uid) return c.json({ error: '自分はフォローできません' }, 400)
  if (c.req.method === 'PUT') {
    await db
      .prepare('INSERT OR IGNORE INTO follows(follower_id,followee_id) VALUES(?,?)')
      .bind(uid, target.id)
      .run()
  } else {
    await db
      .prepare('DELETE FROM follows WHERE follower_id=? AND followee_id=?')
      .bind(uid, target.id)
      .run()
  }
  const count = await db
    .prepare('SELECT count(*) AS n FROM follows WHERE followee_id=?')
    .bind(target.id)
    .first<{ n: number }>()
  return c.json({ following: c.req.method === 'PUT', followers: count?.n ?? 0 })
})
app.post('/auth/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash=?')
    .bind(await digest(getCookie(c, sid)!))
    .run()
  deleteCookie(c, sid, cookie)
  return c.body(null, 204)
})
app.get('/me/sync', async (c) => {
  const db = c.env.DB
  await ensureTables(db)
  const uid = c.get('uid')
  const [tokenRow, runsRes, totalsRow] = await db.batch([
    db
      .prepare(
        `SELECT id, label, token_prefix AS prefix, scope, last_used_at AS lastUsedAt, created_at AS createdAt
         FROM sync_tokens WHERE user_id = ? AND provider = 'muse' AND revoked_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(uid),
    db
      .prepare(
        `SELECT id, source, added_count AS added, updated_count AS updated, skipped_count AS skipped, unmatched_json, synced_at AS syncedAt
         FROM sync_runs WHERE user_id = ? AND provider = 'muse'
         ORDER BY synced_at DESC LIMIT 10`,
      )
      .bind(uid),
    db
      .prepare(
        `SELECT coalesce(sum(added_count), 0) AS added, coalesce(sum(updated_count), 0) AS updated, count(*) AS runs
         FROM sync_runs WHERE user_id = ? AND provider = 'muse'`,
      )
      .bind(uid),
  ])
  const runs = (
    runsRes.results as Array<{
      id: string
      source: string
      added: number
      updated: number
      skipped: number
      unmatched_json: string
      syncedAt: string
    }>
  ).map((r) => {
    let unmatched: string[] = []
    try {
      const parsed = JSON.parse(r.unmatched_json)
      if (Array.isArray(parsed)) unmatched = parsed.filter((x): x is string => typeof x === 'string')
    } catch {
      /* ignore */
    }
    return {
      id: r.id,
      source: r.source,
      added: r.added,
      updated: r.updated,
      skipped: r.skipped,
      unmatched,
      syncedAt: r.syncedAt,
    }
  })
  const totals = (totalsRow.results[0] as { added: number; updated: number; runs: number } | undefined) ?? {
    added: 0,
    updated: 0,
    runs: 0,
  }
  return c.json({
    policy: 'append_only_no_delete',
    token: tokenRow.results[0] ?? null,
    runs,
    totals,
  })
})

app.post('/me/sync/token', async (c) => {
  const db = c.env.DB
  await ensureTables(db)
  const uid = c.get('uid')
  const rawBytes = crypto.getRandomValues(new Uint8Array(32))
  const rawToken = 'amk_' + toBase64Url(rawBytes)
  const id = uuid()
  const prefix = rawToken.slice(0, 12) + '…'
  await db.batch([
    db
      .prepare(
        `UPDATE sync_tokens SET revoked_at = datetime('now')
         WHERE user_id = ? AND provider = 'muse' AND revoked_at IS NULL`,
      )
      .bind(uid),
    db
      .prepare(
        `INSERT INTO sync_tokens(id,user_id,provider,label,token_hash,token_prefix,scope)
         VALUES(?,?,'muse','Muse',?,?,'append_only')`,
      )
      .bind(id, uid, await digest(rawToken), prefix),
  ])
  return c.json(
    {
      id,
      label: 'Muse',
      prefix,
      scope: 'append_only',
      policy: 'append_only_no_delete',
      token: rawToken,
      createdAt: new Date().toISOString(),
    },
    201,
  )
})

app.delete('/me/sync/token/:id', async (c) => {
  const db = c.env.DB
  await ensureTables(db)
  const uid = c.get('uid')
  const id = c.req.param('id')
  await db
    .prepare(
      `UPDATE sync_tokens SET revoked_at = datetime('now') WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
    )
    .bind(id, uid)
    .run()
  return c.body(null, 204)
})

app.get('/me/entries', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT work_id AS id,status,is_clipped AS clip,is_marked AS mark,watched_episodes AS episodes,score,coalesce(review_body,'') AS body,has_spoiler AS spoiler FROM user_entries WHERE user_id=? ORDER BY updated_at DESC`,
  )
    .bind(c.get('uid'))
    .all()
  return c.json(
    rows.results.map((r) => ({ ...r, clip: !!r.clip, mark: !!r.mark, spoiler: !!r.spoiler })),
  )
})
function valid(v: Record<string, unknown>): v is Entry {
  const { score, status, episodes, body } = v
  return (
    Object.keys(v).every((k) =>
      ['score', 'status', 'episodes', 'body', 'clip', 'mark', 'spoiler'].includes(k),
    ) &&
    [v.clip, v.mark, v.spoiler].every((b) => b === undefined || typeof b === 'boolean') &&
    (score == null ||
      (typeof score === 'number' && score >= 0.5 && score <= 5 && Number.isInteger(score * 2))) &&
    (status === undefined || (typeof status === 'string' && Object.hasOwn(statuses, status))) &&
    (episodes === undefined ||
      (typeof episodes === 'number' &&
        Number.isInteger(episodes) &&
        episodes >= 0 &&
        episodes <= 99999)) &&
    (body === undefined || (typeof body === 'string' && body.length <= 4000))
  )
}
app.on(['PUT', 'DELETE'], '/works/:id/entry', async (c) => {
  const db = c.env.DB,
    id = c.req.param('id'),
    uid = c.get('uid')
  const batch: D1PreparedStatement[] = []
  if (c.req.method === 'PUT') {
    const v = await input(c)
    if (!v || !valid(v)) return c.json({ error: '入力内容を確認してください' }, 400)
    if (!(await db.prepare('SELECT 1 FROM works WHERE id=?').bind(id).first())) {
      const asset = await c.env.ASSETS.fetch(new URL('/data/index-lite.json', c.req.url).href)
      if (!asset.ok) return c.json({ error: 'catalog' }, 503)
      const w = ((await asset.json()) as Item[]).find((w) => w.id === id)
      if (!w) return c.json({ error: '作品が見つかりません' }, 404)
      batch.push(
        db
          .prepare(
            'INSERT OR IGNORE INTO works(id,title_ja,media_type,season_year) VALUES(?,?,?,?)',
          )
          .bind(id, w.title_ja, w.media_type, w.year),
      )
    }
    batch.push(
      db
        .prepare(
          `INSERT INTO user_entries(user_id,work_id,status,is_clipped,is_marked,watched_episodes,score,review_body,has_spoiler)
 VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,work_id) DO UPDATE SET
 status=excluded.status,is_clipped=excluded.is_clipped,is_marked=excluded.is_marked,watched_episodes=excluded.watched_episodes,score=excluded.score,review_body=excluded.review_body,has_spoiler=excluded.has_spoiler,updated_at=datetime('now')`,
        )
        .bind(
          uid,
          id,
          v.status ?? (v.mark ? 'COMPLETED' : 'PLAN_TO_WATCH'),
          Number(!!v.clip),
          Number(!!v.mark),
          v.episodes ?? 0,
          v.score ?? null,
          plain(v.body ?? '') || null,
          Number(!!v.spoiler),
        ),
    )
  } else
    batch.push(db.prepare('DELETE FROM user_entries WHERE user_id=? AND work_id=?').bind(uid, id))
  batch.push(db.prepare(rankingUpdate).bind(id, id))
  await db.batch(batch)
  return c.body(null, 204)
})
export const onRequest = handle(app)
