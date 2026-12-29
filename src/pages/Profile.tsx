import { useContext, useState, useEffect } from 'react'
import { Account, api, localRows } from '../lib/entries'
import { statuses, type Profile, type Row } from '../lib/record'
import type { Item } from '../lib/catalog'
import { Poster } from '../components/Card'

export function Login() {
  const { google, dialog } = useContext(Account)!
  const [error, fail] = useState('')
  return (
    <dialog ref={dialog} aria-label="ログイン">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          try {
            await api('/auth/guest', 'POST', {
              displayName: data.get('name'),
              handle: data.get('handle') || undefined,
            })
            location.assign('/me')
          } catch (e) {
            fail(e instanceof Error ? e.message : '参加できませんでした')
          }
        }}
      >
        <h2>ログイン</h2>
        {google && (
          <a className="primary" target="_self" href="/api/auth/google">
            Google でログイン
          </a>
        )}
        <b>かんたん参加</b>
        <small>
          ゲストはログアウトまたはセッション終了後に再ログインできません。表示名、評価、レビューは公開されます。
        </small>
        <input required name="name" maxLength={40} placeholder="表示名" aria-label="表示名" />
        <input
          name="handle"
          pattern="[A-Za-z0-9_]{3,24}"
          placeholder="ハンドル（任意・英数字と _ で3〜24文字）"
          aria-label="ハンドル"
        />
        {error && <p role="alert">{error}</p>}
        <button className="primary">参加する</button>
        <button type="button" onClick={() => dialog.current?.close()}>
          閉じる
        </button>
      </form>
    </dialog>
  )
}
export function MyPage({ works, handle }: { works: Item[]; handle?: string }) {
  const a = useContext(Account)!
  const [profile, set] = useState<{ user: Profile; entries: Row[] }>()
  const [failed, fail] = useState(false)
  const [tab, select] = useState(handle ? 'ランキング' : 'すべて')
  const [syncing, sync] = useState(false)
  useEffect(() => {
    if (handle)
      api<NonNullable<typeof profile>>('/users/' + handle)
        .then(set)
        .catch(() => fail(true))
  }, [handle])
  if (handle && !profile) return failed ? 'プロフィールを取得できませんでした' : '読み込み中…'
  const user = handle ? profile?.user : a.user
  const rows = profile?.entries ?? a.rows
  const filters: Record<string, (r: Row) => boolean> = {
    すべて: () => true,
    見たい: (r) => !!r.clip || r.status === 'PLAN_TO_WATCH',
    視聴中: (r) => r.status === 'WATCHING',
    視聴済: (r) => r.status === 'COMPLETED' || (!r.status && !!r.mark),
    ランキング: (r) => !!r.score,
  }
  const list = rows.filter(filters[tab])
  if (tab === 'ランキング') list.sort((x, y) => y.score! - x.score!)
  const local =
    a.ready && !handle && a.user ? localRows().filter((r) => !rows.some((s) => s.id === r.id)) : []
  const empty = !handle && !rows.length
  const invitation = (
    <div className="invitation">
      <h1>観た・気になるアニメを記録しよう</h1>
      <a className="primary" href="/explore">
        作品を探す
      </a>
      {!a.user && (
        <button onClick={() => a.dialog.current?.showModal()}>
          記録を公開・共有するなら参加（表示名だけでOK）
        </button>
      )}
    </div>
  )
  if (empty && !a.user) return invitation
  const catalog = new Map(works.map((w) => [w.id, w]))
  return (
    <>
      <section className="profile">
        {!empty && <h1>{user ? user.name + ' @' + user.handle : 'マイページ'}</h1>}
        {!handle &&
          (a.user ? (
            <>
              <a href={'/u/' + a.user.handle}>公開プロフィールを見る ↗</a>
              <button
                onClick={async () => {
                  if (
                    a.user?.provider === 'guest' &&
                    !confirm('ゲストは再ログインできません。ログアウトしますか？')
                  )
                    return
                  try {
                    await api('/auth/logout', 'POST')
                    location.reload()
                  } catch {
                    a.setError('ログアウトできませんでした')
                  }
                }}
              >
                ログアウト
              </button>
              {local.length > 0 && (
                <p>
                  <button
                    className="primary"
                    disabled={syncing}
                    onClick={async () => {
                      if (!confirm('未登録の作品を同期します。評価とレビューは公開されます。'))
                        return
                      sync(true)
                      for (const { id, ...entry } of local) {
                        if (!(await a.write(id, entry))) break
                        localStorage.removeItem('animark:' + id)
                      }
                      sync(false)
                    }}
                  >
                    端末の未登録分を同期（{local.length}件）
                  </button>
                </p>
              )}
            </>
          ) : (
            <button className="primary" onClick={() => a.dialog.current?.showModal()}>
              ログイン・かんたん参加
            </button>
          ))}
        {empty && invitation}
        {!handle && !empty && (
          <div className="tabs">
            {Object.keys(filters).map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
                {t} {rows.filter(filters[t]).length || null}
              </button>
            ))}
          </div>
        )}
        {!empty && !list.length && <p>まだ記録がありません</p>}
        {list.map((r, i) => {
          const w = catalog.get(r.id)
          return (
            <div className="record" key={r.id}>
              {tab === 'ランキング' && <b>{i + 1}位</b>}
              <a href={'/works/' + encodeURIComponent(r.id)}>
                {w && <Poster work={w} />}
                <div>
                  {w?.title_ja ?? r.id}
                  <small>
                    {r.score ? <b>★ {r.score.toFixed(1)}</b> : ''}{' '}
                    {!handle && statuses[r.status ?? (r.mark ? 'COMPLETED' : 'PLAN_TO_WATCH')]}{' '}
                    {r.episodes ? r.episodes + '話' : ''}
                  </small>
                </div>
              </a>
              {!handle && (
                <button onClick={() => confirm('この記録を削除しますか？') && a.write(r.id)}>
                  削除
                </button>
              )}
            </div>
          )
        })}
      </section>
    </>
  )
}
