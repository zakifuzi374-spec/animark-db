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
    expect(await (await request('/feed')).json()).toEqual({ reviews: [], users: [] })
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
    const feed = (await (await request('/feed')).json()) as { reviews: unknown[]; users: unknown[] }
    expect(feed.reviews).toEqual(
      ['second', 'first'].map((handle, i) => ({
        handle,
        name: '名前',
        id: sample[0].id,
        score: i ? 4.5 : 3,
        spoiler: true,
        body: '＜script＞',
      })),
    )
    expect(feed.users).toHaveLength(1)
    expect(feed.users).toContainEqual({
      handle: 'first',
      name: '名前',
      picks: [{ id: sample[0].id, score: 4.5 }],
    })
    cookie = first
    await save(5, false, false)
    await check(2, 8, 0, 1)
    await request(path + '/entry', 'DELETE')
    await check(1, 3, 0, 1)
    cookie = second
    await request(path + '/entry', 'DELETE')
    await check(0, 0, 0, 0)
    await db.batch(
      Array.from({ length: 21 }, (_, i) => [
        db
          .prepare("INSERT INTO works(id,title_ja,media_type) VALUES(?, '作品','TV')")
          .bind('feed' + i),
        db
          .prepare(
            "INSERT INTO user_entries(user_id,work_id,score,review_body) SELECT id,?,?,? FROM users WHERE handle='first'",
          )
          .bind('feed' + i, i === 0 ? 5 : 1 + (i % 4), '感想' + i),
      ]).flat(),
    )
    await request('/auth/logout', 'POST')
    const latest = (await (await request('/feed')).json()) as {
      reviews: { body: string }[]
      users: { picks: { id: string }[] }[]
    }
    expect(latest.reviews.map((r) => r.body)).toEqual(
      Array.from({ length: 20 }, (_, i) => '感想' + (20 - i)),
    )
    expect(latest.users[0].picks.map((p) => p.id)).toEqual(['feed19', 'feed15', 'feed11'])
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

    // 本格アカウント登録・再ログイン・プロフィール編集・パスワード変更・フォロー
    cookie = ''
    const reg = await request('/auth/register', 'POST', {
      displayName: 'きざ',
      handle: '@Kiza_01',
      password: 'secret-password',
    })
    expect(reg.status).toBe(201)
    expect(await reg.json()).toMatchObject({ name: 'きざ', handle: 'kiza_01', provider: 'password' })
    const kizaCookie = reg.headers.get('set-cookie')!.split(';')[0]
    expect(
      (
        await request('/auth/register', 'POST', {
          displayName: '別名',
          handle: 'kiza_01',
          password: 'another-password',
        })
      ).status,
    ).toBe(409)
    cookie = kizaCookie
    await request('/auth/logout', 'POST')
    cookie = ''
    expect(
      (await request('/auth/login', 'POST', { handle: 'kiza_01', password: 'wrong-password' }))
        .status,
    ).toBe(401)
    const logged = await request('/auth/login', 'POST', {
      handle: '@kiza_01',
      password: 'secret-password',
    })
    expect(logged.status).toBe(200)
    cookie = logged.headers.get('set-cookie')!.split(';')[0]
    const patched = await request('/me', 'PATCH', {
      displayName: 'きざ社長',
      bio: 'アニメ好き',
      color: '#2563EB',
      platforms: ['prime', 'netflix', 'danime', 'invalid_id'],
    })
    expect(patched.status).toBe(200)
    expect(await patched.json()).toMatchObject({
      name: 'きざ社長',
      handle: 'kiza_01',
      bio: 'アニメ好き',
      color: '#2563EB',
      platforms: ['prime', 'netflix', 'danime'],
    })
    expect(
      (
        await request('/me/password', 'POST', {
          currentPassword: 'secret-password',
          newPassword: 'new-password-123',
        })
      ).status,
    ).toBe(204)
    const followed = await request('/users/first/follow', 'PUT')
    expect(followed.status).toBe(200)
    expect(await followed.json()).toEqual({ following: true, followers: 1 })
    expect(await (await request('/users/first')).json()).toMatchObject({
      user: { handle: 'first', followers: 1, isFollowing: true },
    })
    const unfollowed = await request('/users/first/follow', 'DELETE')
    expect(await unfollowed.json()).toEqual({ following: false, followers: 0 })

    // Muse 連携：追加専用トークン発行・自動マッチ・非破壊マージ・削除完全禁止（403）
    const specRes = await app.request(origin + '/api/sync/muse/spec', { method: 'GET' }, env)
    expect(specRes.status).toBe(200)
    expect(await specRes.json()).toMatchObject({
      policy: 'append_only_no_delete',
      deleteAllowed: false,
      recommendedSchedule: 'daily',
    })

    const issuedRes = await request('/me/sync/token', 'POST', {})
    expect(issuedRes.status).toBe(201)
    const issued = (await issuedRes.json()) as { id: string; token: string; scope: string }
    expect(issued.token).toMatch(/^amk_/)
    expect(issued.scope).toBe('append_only')

    // Origin ヘッダなしでも Bearer トークンで DELETE は常に 403（削除禁止）
    const delForbidden = await app.request(
      origin + '/api/sync/muse',
      {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + issued.token },
      },
      env,
    )
    expect(delForbidden.status).toBe(403)

    // 先にユーザーが手動で★5.0＆感想＋視聴済を登録しておく
    expect(
      (
        await request('/works/' + sample[0].id + '/entry', 'PUT', {
          status: 'COMPLETED',
          mark: true,
          score: 5,
          episodes: 28,
          body: '手書きレビュー保護テスト',
        })
      ).status,
    ).toBe(204)

    // Muse 外部クライアント（Originなし）から履歴＆ブックマークを送信
    const musePost = await app.request(
      origin + '/api/sync/muse',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + issued.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: 'danime',
          items: [
            // 既に視聴済の作品を watching 3話で送っても後退・スコア上書きされないこと
            { title: sample[0].title_ja, kind: 'watching', episodes: 3 },
            // 新規作品を bookmark として追加
            { title: sample[1].title_ja, kind: 'bookmark' },
            // 未登録タイトルは unmatched に記録される
            { title: '存在しない未登録アニメXYZ', kind: 'history' },
          ],
        }),
      },
      env,
    )
    expect(musePost.status).toBe(200)
    const museBody = (await musePost.json()) as {
      ok: boolean
      policy: string
      added: number
      updated: number
      skipped: number
      unmatched: string[]
    }
    expect(museBody).toMatchObject({
      ok: true,
      policy: 'append_only_no_delete',
      added: 1,
      updated: 0,
      skipped: 2,
      unmatched: ['存在しない未登録アニメXYZ'],
    })

    // 既存★5.0・レビュー・28話が完全保護され、新規ブックマークが追加されていることを確認
    const myEntries = (await (await request('/me/entries')).json()) as Array<{
      id: string
      status: string
      score: number | null
      body: string
      episodes: number
      clip: boolean
    }>
    expect(myEntries.find((e) => e.id === sample[0].id)).toMatchObject({
      status: 'COMPLETED',
      score: 5,
      body: '手書きレビュー保護テスト',
      episodes: 28,
    })
    expect(myEntries.find((e) => e.id === sample[1].id)).toMatchObject({
      status: 'PLAN_TO_WATCH',
      clip: true,
    })

    // 同期ステータス＆履歴の確認とトークン失効
    const syncStatus = (await (await request('/me/sync')).json()) as {
      token: { id: string } | null
      runs: Array<{ source: string; added: number }>
      totals: { added: number }
    }
    expect(syncStatus.token?.id).toBe(issued.id)
    expect(syncStatus.runs[0]).toMatchObject({ source: 'danime', added: 1 })
    expect(syncStatus.totals.added).toBe(1)

    // 読み取り専用同期一覧 API の確認
    const syncEntriesRes = await app.request(
      origin + '/api/sync/muse/entries',
      { headers: { Authorization: 'Bearer ' + issued.token } },
      env,
    )
    expect(syncEntriesRes.status).toBe(200)
    expect(((await syncEntriesRes.json()) as { entries: unknown[] }).entries).toHaveLength(2)

    // トークン失効後は 401
    expect((await request('/me/sync/token/' + issued.id, 'DELETE')).status).toBe(204)
    const afterRevoke = await app.request(
      origin + '/api/sync/muse',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + issued.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ items: [{ title: sample[1].title_ja, kind: 'completed' }] }),
      },
      env,
    )
    expect(afterRevoke.status).toBe(401)
  } finally {
    vi.unstubAllGlobals()
    await mf.dispose()
  }
}, 20000)
