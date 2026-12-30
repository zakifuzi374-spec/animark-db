import { Poster } from '../components/Card'
import { useContext, useEffect, useState } from 'react'
import { Account, api } from '../lib/entries'
import type { Item } from '../lib/catalog'
import type { Profile } from '../lib/record'
import { Review } from './Detail'

type FeedData = {
  users: (Profile & { picks: { id: string; score: number }[] })[]
  reviews: (Profile & { id: string; body: string; score: number | null; spoiler: boolean })[]
}
export function Feed({ items, preview = false }: { preview?: boolean; items: Map<string, Item> }) {
  const account = useContext(Account)
  const [data, set] = useState<FeedData | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    api<FeedData>('/feed')
      .then((d) => {
        if (active) set(d)
      })
      .catch(() => {
        if (active) set(null)
      })
    return () => {
      active = false
    }
  }, [attempt])
  if (data === undefined) return preview ? null : <p>記録を読み込み中…</p>
  if (!data)
    return preview ? null : (
      <button
        onClick={() => {
          set(undefined)
          retry(attempt + 1)
        }}
      >
        記録を取得できませんでした。再試行
      </button>
    )
  if (preview && !data.users.length && !data.reviews.length) return null
  const author = (p: Profile) => (
    <a href={'/u/' + encodeURIComponent(p.handle)}>
      {p.name} @{p.handle} ›
    </a>
  )
  const title = (id: string) => (
    <a href={'/works/' + encodeURIComponent(id)}>{items.get(id)?.title_ja || '作品を見る'}</a>
  )
  const body = (
    <section className={preview ? 'rail feed-preview' : 'feed'}>
      {!!data.users.length && (
        <>
          {!preview && <h2>最近の推し作品</h2>}
          <div className="people">
            {data.users.map((u) => (
              <article key={u.handle}>
                {author(u)}
                <div className="picks">
                  {u.picks.slice(0, 3).map(({ id, score }) => {
                    const work = items.get(id)
                    return (
                      <a key={id} href={'/works/' + encodeURIComponent(id)}>
                        {work && <Poster work={work} />}
                        <b>★ {score.toFixed(1)}</b>
                        <small>{work?.title_ja || '作品を見る'}</small>
                      </a>
                    )
                  })}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {data.reviews.length ? (
        <>
          {!preview && <h2>新着レビュー</h2>}
          {data.reviews.map((r) => (
            <section key={r.handle + '/' + r.id}>
              {author(r)} <div>{title(r.id)}</div>
              <Review {...r} />
            </section>
          ))}
        </>
      ) : preview ? null : (
        <article>
          <h2>最初の感想を届けてみませんか？</h2>
          <p>好きな作品のひとことレビューが、誰かの次の一本につながります。</p>
          <div className="actions">
            {!account?.user && (
              <button className="primary" onClick={() => account?.dialog.current?.showModal()}>
                かんたん参加
              </button>
            )}
            <a href="/explore">作品を探す ›</a>
          </div>
        </article>
      )}
    </section>
  )
  return preview ? (
    <section className="shelf">
      <div className="heading">
        <h2>みんなの記録</h2>
      </div>
      {body}
    </section>
  ) : (
    body
  )
}
