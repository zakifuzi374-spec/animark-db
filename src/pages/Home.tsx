import { wanted } from '../lib/record'
import { Period, Segments, type Filters } from '../components/Period'
import { Feed } from './Feed'
import { useContext, useState, useMemo, useRef, type ReactNode } from 'react'
import { Card, Poster } from '../components/Card'
import { current, period, label, newest, rank, type Item } from '../lib/catalog'
import { Account, useEntry } from '../lib/entries'
import { RecordForm } from './Detail'

// 投票のない枠は各シリーズから画像付きの代表作を1本ずつ選ぶ。
const highlights = [
  '葬送のフリーレン',
  '薬屋のひとりごと',
  'ダンダダン',
  'チェンソーマン',
  '鬼滅の刃',
  'SPY×FAMILY',
  'ぼっち・ざ・ろっく',
  '呪術廻戦',
  'ブルーロック',
  '【推しの子】',
]
export function ranking(works: Item[]) {
  const picks = [...works].sort((a, b) => Number(!!b.poster_url) - Number(!!a.poster_url))
  const voted = picks.filter((w) => w.votes > 0).sort(rank)
  const featured = highlights.flatMap((title) => {
    const work = picks.find((w) => w.poster_url && w.title_ja.startsWith(title))
    return work ? [work] : []
  })
  return [...new Set([...voted, ...featured, ...picks])].slice(0, 10)
}

function Feature({ items }: { items: Item[] }) {
  const [index, set] = useState(0)
  const w = items[index]
  const state = useEntry(w.id)
  const start = useRef(0)
  return (
    <section
      className="spotlight"
      aria-label="おすすめ作品"
      onTouchStart={(e) => (start.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if ((e.target as Element).closest('dialog')) return
        const delta = start.current - e.changedTouches[0].clientX
        if (Math.abs(delta) > 55) set((index + Math.sign(delta) + items.length) % items.length)
      }}
    >
      {w.poster_url && (
        <div
          className="spotlight-bg"
          aria-hidden="true"
          style={{ backgroundImage: 'url(' + JSON.stringify(w.poster_url) + ')' }}
        />
      )}
      <a className="spotlight-thumb" href={'/works/' + encodeURIComponent(w.id)}>
        <Poster key={w.id} work={w} />
      </a>
      <div className="spotlight-body">
        <div className="spotlight-head">
          <b className="spotlight-tag">PICK UP</b>
          <div className="dots spotlight-dots">
            {items.map((item, i) => (
              <button
                key={item.id}
                aria-label={item.title_ja}
                aria-pressed={i === index}
                onClick={() => set(i)}
              />
            ))}
          </div>
        </div>
        <a className="spotlight-link" href={'/works/' + encodeURIComponent(w.id)}>
          <h1>{w.title_ja}</h1>
          <p>
            {period(w)} ・ {w.studio || label(w.media_type)}
          </p>
        </a>
        <div className="spotlight-actions">
          <RecordForm key={w.id} state={state} featured />
          <button
            aria-pressed={!!state.entry.clip}
            onClick={() => state.save({ clip: !state.entry.clip })}
          >
            {state.entry.clip ? '✓' : '＋'} 見たい
          </button>
        </div>
        {state.error && <small role="alert">保存できませんでした</small>}
      </div>
    </section>
  )
}
export const tabs = ['今期', 'ランキング', '年代で探す', 'みんなの記録']
export function Home({
  works,
  filters,
  update,
  limit,
  more,
  filterButton,
}: {
  works: Item[]
  filters: Filters
  update: (f: Filters) => void
  limit: number
  more: (n: number) => void
  filterButton?: ReactNode
}) {
  const account = useContext(Account)
  const { items, picks, features, top, season } = useMemo(() => {
    const picks = [...works]
      .sort(newest)
      .sort((a, b) => Number(!!b.poster_url) - Number(!!a.poster_url))
    const now = picks.filter((w) => current(w))
    const latest = Math.max(...works.map((w) => w.year))
    const season = now.length >= 5 ? now : picks.filter((w) => w.year === latest)
    const pool = season.filter((w) => w.poster_url)
    // 少数のクールでも一覧に最低1件を残す。
    const reserved = season.length <= 3 && picks.length > 1 ? season.at(-1) : undefined
    const features = [
      ...new Set([
        ...pool.filter((w) => w.title_ja.length <= 22),
        ...pool,
        ...picks.filter((w) => w.poster_url),
        ...season,
        ...picks,
      ]),
    ].filter((w) => w !== reserved).slice(0, 3)
    return {
      items: new Map(works.map((w) => [w.id, w])),
      picks,
      features,
      top: ranking(picks),
      season: season.filter((w) => !features.includes(w)),
    }
  }, [works])
  const mine = account?.rows
    .filter((r) => wanted(r) || r.status === 'WATCHING')
    .map((r) => items.get(r.id))
    .filter((w): w is Item => !!w)
  const view = filters.view || tabs[0]
  const rows =
    view === tabs[1]
      ? top
      : view === tabs[2]
        ? picks.filter(
            (w) =>
              w.year >= +(filters.yearMin || 2000) &&
              w.year <= +(filters.yearMax || 2026) &&
              (!filters.クール || w.cour === filters.クール),
          )
        : season
  function change(f: Filters) {
    more(40)
    update(f)
  }
  return (
    <>
      <div className="home-bar">
        <Segments name="ホーム" values={tabs} value={view} choose={(view) => change({ view })} />
        {filterButton}
      </div>
      {!!mine?.length && (
        <section className="shelf">
          <div className="heading">
            <h2>あなたの視聴中・見たい</h2>
            <a href="/me">一覧 ›</a>
          </div>
          <div className="rail">
            {mine.slice(0, 12).map((w) => (
              <Card key={w.id} work={w} />
            ))}
          </div>
        </section>
      )}
      {view === tabs[0] && <Feature items={features} />}
      {view === tabs[3] ? (
        <Feed items={items} />
      ) : (
        <>
          {view === tabs[2] && (
            <>
              <Period filters={filters} update={change} />
              <p className="result-count" role="status">
                {rows.length.toLocaleString('ja-JP')}件
              </p>
            </>
          )}
          {view === tabs[1] && !top[0]?.votes && (
            <small>まだ投票がないため、注目作品を紹介しています。</small>
          )}
          {!rows.length && <p>該当する作品がありません。</p>}
          <div className="posters home-grid">
            {rows.slice(0, limit).map((w, i) => (
              <Card
                key={w.id}
                work={w}
                position={view === tabs[1] && w.votes ? i + 1 : undefined}
              />
            ))}
          </div>
          {rows.length > limit && (
            <button className="primary load-more" onClick={() => more(limit + 40)}>
              もっと見る
            </button>
          )}
        </>
      )}
    </>
  )
}
