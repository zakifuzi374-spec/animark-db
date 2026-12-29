import { readFileSync } from 'node:fs'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { expect, it, vi } from 'vitest'
import { app } from '../functions/api/[[route]]'
import { bayesianScore } from '../src/lib/ranking'
import sample from '../scripts/fixtures/sample-works.json'

it('D1 で参加・複数ユーザーの再評価・削除を検証する', async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }),
  )
  try {
    const db = await mf.getD1Database('DB')
    const sql = readFileSync('schema.sql', 'utf8').replace(/--.*/g, '')
    await db.batch(
      sql
        .split(';')
        .filter((s) => s.trim())
        .map((s) => db.prepare(s)),
    )
    const origin = 'https://example.org'
    const env = {
      DB: db,
      ASSETS: {
        fetch: async () => Response.json(sample.map((w) => ({ ...w, year: w.season_year }))),
      },
    } as unknown as Parameters<typeof app.fetch>[1]
    let cookie = ''
    const request = (path: string, method = 'GET', data?: unknown, source = origin) =>
      app.request(
        origin + '/api' + path,
        {
          method,
          headers: { cookie, origin: source, 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
        env,
      )
    const guest = async (handle: string) => {
      const r = await request('/auth/guest', 'POST', { displayName: '名前', handle })
      expect(r.status).toBe(201)
      const header = r.headers.get('set-cookie')!
      for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax']) expect(header).toContain(flag)
      cookie = header.split(';')[0]
      return cookie
    }
    const path = '/works/' + sample[0].id
    const save = (score: number, clip: boolean, mark: boolean) =>
      request(path + '/entry', 'PUT', { score, clip, mark, body: '<script>', spoiler: true })
    const check = async (votes: number, sum: number, clip: number, mark: number) => {
      const live = await (await request(path + '/live')).json()
      expect(live).toMatchObject({
        votes,
        score_sum: sum,
        clip_count: clip,
        mark_count: mark,
        bayesian_score: bayesianScore(sum, votes),
      })
    }
    expect((await request('/me/entries')).status).toBe(401)
    const first = await guest('first')
    expect((await request(path + '/entry', 'PUT', {}, 'https://evil.invalid')).status).toBe(403)
    expect((await save(3.1, true, true)).status).toBe(400)
    expect((await save(4.5, true, true)).status).toBe(204)
    await check(1, 4.5, 1, 1)
    expect(await (await request('/users/first')).json()).toMatchObject({
      entries: [{ score: 4.5 }],
    })
    expect(await (await request(path + '/live')).json()).toMatchObject({
      histogram: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
      reviews: [{ body: '＜script＞', spoiler: true }],
    })
    const second = await guest('second')
    await save(3, false, true)
    await check(2, 7.5, 1, 2)
    cookie = first
    await save(5, false, false)
    await check(2, 8, 0, 1)
    await request(path + '/entry', 'DELETE')
    await check(1, 3, 0, 1)
    cookie = second
    await request(path + '/entry', 'DELETE')
    await check(0, 0, 0, 0)
    await request('/auth/logout', 'POST')
    expect((await request('/me/entries')).status).toBe(401)
    expect(await (await request('/me')).json()).toEqual({ user: null, google: false })
    Object.assign(env!, {
      GOOGLE_CLIENT_ID: crypto.randomUUID(),
      GOOGLE_CLIENT_SECRET: crypto.randomUUID(),
    })
    const start = await request('/auth/google')
    const params = new URL(start.headers.get('location')!).searchParams
    expect(params.get('code_challenge_method')).toBe('S256')
    cookie = start.headers.get('set-cookie')!.split(';')[0]
    expect((await request('/auth/google/callback?code=x&state=bad')).status).toBe(400)
    const mock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ access_token: crypto.randomUUID() }))
      .mockResolvedValueOnce(Response.json({ sub: crypto.randomUUID(), name: 'Google User' }))
    vi.stubGlobal('fetch', mock)
    const callback = await request('/auth/google/callback?code=x&state=' + params.get('state'))
    expect(callback.headers.get('location')).toBe('/me')
    const verifier = mock.mock.calls[0][1].body.get('code_verifier')
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
    expect(Buffer.from(hash).toString('base64url')).toBe(params.get('code_challenge'))
    cookie = callback.headers
      .getSetCookie()
      .find((s) => s.startsWith('__Host-animark='))!
      .split(';')[0]
    expect(await (await request('/me')).json()).toMatchObject({
      user: { provider: 'google' },
      google: true,
    })
  } finally {
    vi.unstubAllGlobals()
    await mf.dispose()
  }
}, 20000)
