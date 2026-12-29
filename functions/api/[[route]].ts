import { Hono, type Context } from 'hono'
import { handle } from 'hono/cloudflare-pages'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { statuses, type Entry } from '../../src/lib/record'
import type { Item } from '../../src/lib/catalog'
import { rankingUpdate } from '../../src/lib/ranking'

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
async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}
function google(c: C) {
  return !!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET)
}
function plain(s: string) {
  return s.trim().replaceAll('<', '＜').replaceAll('>', '＞')
}
async function input(c: C) {
  const v: unknown = await c.req.json().catch(() => null)
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}
const limits = new Map<string, number>()
let minute = 0
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  if (c.req.method !== 'GET' && c.req.header('Origin') !== new URL(c.req.url).origin)
    return c.json({ error: 'Origin' }, 403)
  const now = Math.floor(Date.now() / 60000)
  if (now !== minute) {
    limits.clear()
    minute = now
  }
  const key =
    (c.req.header('CF-Connecting-IP') ?? 'local') +
    (c.req.path.endsWith('/guest') ? ':guest' : ':api')
  const count = (limits.get(key) ?? 0) + 1
  if (count > (key.endsWith(':guest') ? 10 : 180) || limits.size > 20000)
    return c.json({ error: 'rate limit' }, 429)
  limits.set(key, count)
  await next()
})
app.use('*', bodyLimit({ maxSize: 32768 }))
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
app.post('/auth/guest', async (c) => {
  const data = await input(c)
  const name = data?.displayName ?? data?.name
  const handle = data?.handle
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 40 ||
    (handle !== undefined && (typeof handle !== 'string' || !/^[a-zA-Z0-9_]{3,24}$/.test(handle)))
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
  const user = await db
    .prepare('SELECT id,display_name AS name,handle FROM users WHERE handle=?')
    .bind(c.req.param('handle').toLowerCase())
    .first<{ id: string; name: string; handle: string }>()
  if (!user) return c.json({ error: 'not found' }, 404)
  const entries = await db
    .prepare(
      'SELECT work_id AS id,score FROM user_entries WHERE user_id=? AND score IS NOT NULL ORDER BY score DESC,updated_at DESC',
    )
    .bind(user.id)
    .all()
  return c.json({ user: { name: user.name, handle: user.handle }, entries: entries.results })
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
app.use('*', async (c, next) => {
  const token = getCookie(c, sid)
  const user = token
    ? await c.env.DB.prepare(
        `SELECT id,display_name AS name,handle,provider FROM sessions JOIN users ON users.id=user_id WHERE token_hash=? AND expires_at>datetime('now')`,
      )
        .bind(await digest(token))
        .first<{ id: string }>()
    : null
  if (c.req.path === '/api/me' && c.req.method === 'GET') return c.json({ user, google: google(c) })
  if (!user) return c.json({ error: 'ログインが必要です' }, 401)
  c.set('uid', user.id)
  await next()
})
app.post('/auth/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash=?')
    .bind(await digest(getCookie(c, sid)!))
    .run()
  deleteCookie(c, sid, cookie)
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
