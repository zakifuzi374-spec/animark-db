import { wanted } from '../lib/record'
import { Period, Segments, type Filters } from '../components/Period'
import { Feed } from './Feed'
import { useContext, useState, useMemo, useRef, type ReactNode } from 'react'
import { Card, Poster } from '../components/Card'
import { current, newest, rank, type Item } from '../lib/catalog'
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
  const logoWorks = works.filter((w) => w.poster_url && w.poster_logo)
  const preferred = logoWorks.length >= 10 ? logoWorks : works
  const picks = [...preferred].sort(
    (a, b) =>
      Number(!!b.poster_logo) - Number(!!a.poster_logo) ||
      Number(!!b.poster_url) - Number(!!a.poster_url),
  )
  const voted = picks.filter((w) => w.votes > 0).sort(rank)
  const featured = highlights.flatMap((title) => {
    const work = picks.find((w) => w.poster_url && w.title_ja.startsWith(title))
    return work ? [work] : []
  })
  return [...new Set([...voted, ...featured, ...picks])].slice(0, 10)
}

function Slide({ work: w, active }: { work: Item; active: boolean }) {
  const state = useEntry(w.id)
  return (
    <article className="slide" data-active={active || undefined}>
      <Poster work={w} />
      <div className="slide-scrim" aria-hidden="true" />
      <a
        className="slide-link"
        href={'/works/' + encodeURIComponent(w.id)}
        aria-label={w.title_ja}
      />
      <div className="slide-content">
        <h1>{w.title_ja}</h1>
        <div className="slide-actions">
          <RecordForm state={state} featured />
          <button
            type="button"
            aria-label="見たい"
            aria-pressed={!!state.entry.clip}
            onClick={(e) => {
              e.stopPropagation()
              state.save({ clip: !state.entry.clip })
            }}
          >
            {state.entry.clip ? '✓' : '＋'}
          </button>
          {state.error && <small role="alert">保存できませんでした</small>}
        </div>
      </div>
    </article>
  )
}
function Feature({ items }: { items: Item[] }) {
  const [index, set] = useState(0)
  const rail = useRef<HTMLDivElement>(null)
  return (
    <section className="spotlight" aria-label="おすすめ作品">
      <div
        className="rail"
        ref={rail}
        onScroll={({ currentTarget: r }) => {
          const step =
            r.children[1]?.getBoundingClientRect().left - r.children[0].getBoundingClientRect().left
          if (step) set(Math.round(r.scrollLeft / step))
        }}
      >
        {items.map((w, i) => (
          <Slide key={w.id} work={w} active={i === index} />
        ))}
      </div>
      <div className="dots">
        {items.map((w, i) => (
          <button
            key={w.id}
            aria-label={w.title_ja}
            aria-pressed={i === index}
            onClick={() =>
              rail.current?.children[i].scrollIntoView({
                inline: 'start',
                block: 'nearest',
                behavior: 'smooth',
              })
            }
          />
        ))}
      </div>
    </section>
  )
}
export const tabs = ['すべて', '今期', '年代で探す', 'みんなの記録']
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
  const { items, picks, features, top, season, shelves } = useMemo(() => {
    const picks = [...works]
      .sort(newest)
      .sort(
        (a, b) =>
          Number(!!b.poster_logo) - Number(!!a.poster_logo) ||
          Number(!!b.poster_url) - Number(!!a.poster_url),
      )
    const logoOnly = picks.filter((w) => w.poster_url && w.poster_logo)
    const strictLogo = logoOnly.length >= 10
    const visualBase = strictLogo ? logoOnly : picks
    const now = visualBase.filter((w) => current(w))
    const latest = Math.max(...visualBase.map((w) => w.year))
    const season = now.length > 0 ? now : visualBase.filter((w) => w.year === latest)
    const pool = season.filter((w) => w.poster_url)
    // 少数のクールでも一覧に最低1件を残す。
    const reserved = season.length <= 3 && picks.length > 1 ? season.at(-1) : undefined
    const features = [
      ...new Set([
        ...pool.filter((w) => w.title_ja.length <= 22),
        ...pool,
        ...visualBase.filter((w) => w.poster_url),
        ...season,
        ...picks,
      ]),
    ]
      .filter((w) => w !== reserved)
      .slice(0, 3)
    const top = ranking(picks)
    const shown = new Set([...features, ...season.slice(0, 18), ...top].map((w) => w.id))
    const withPoster = strictLogo ? logoOnly : picks.filter((w) => w.poster_url)
    const take = (pred: (w: Item) => boolean, preferFresh = true) => {
      const matched = withPoster.filter(pred)
      const fresh = preferFresh ? matched.filter((w) => !shown.has(w.id)) : matched
      const list = (fresh.length >= 6 ? fresh : matched).slice(0, 18)
      for (const w of list) shown.add(w.id)
      return list
    }
    const shelves = [
      { title: '最近の名作・話題作', list: take((w) => w.year >= 2023 && w.year <= 2025) },
      {
        title: 'バトル・ファンタジー',
        list: take((w) =>
          w.genres.some((g) => g === 'Action' || g === 'Fantasy' || g === 'Adventure'),
        ),
      },
      {
        title: '日常・コメディ・恋愛',
        list: take((w) =>
          w.genres.some((g) => g === 'Slice of Life' || g === 'Comedy' || g === 'Romance'),
        ),
      },
      { title: '2000〜2010年代の名作', list: take((w) => w.year >= 2000 && w.year <= 2019) },
      { title: '劇場版アニメ', list: take((w) => w.media_type === 'MOVIE', false) },
    ].filter((s) => s.list.length >= (strictLogo ? 4 : 1))
    return {
      items: new Map(works.map((w) => [w.id, w])),
      picks,
      features,
      top,
      season,
      shelves,
    }
  }, [works])
  const mine = account?.rows
    .filter((r) => wanted(r) || r.status === 'WATCHING')
    .map((r) => items.get(r.id))
    .filter((w): w is Item => !!w)
  const view = filters.view || tabs[0]
  const rows =
    view === tabs[2]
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
      <div key={view} className="view-stage">
        {view === tabs[0] ? (
          <>
            <Feature items={features} />
            {!!mine?.length && (
              <section className="shelf">
                <div className="heading">
                  <h2>あなたの視聴中・見たい</h2>
                </div>
                <div className="rail">
                  {mine.slice(0, 12).map((w) => (
                    <Card key={w.id} work={w} />
                  ))}
                </div>
              </section>
            )}

            <section className="shelf">
              <div className="heading">
                <h2>注目の今期アニメ</h2>
              </div>
              <div className="rail">
                {season
                  .filter((w) => !features.includes(w))
                  .slice(0, 18)
                  .map((w) => (
                    <Card key={w.id} work={w} />
                  ))}
              </div>
            </section>
            <section className="shelf">
              <div className="heading">
                <h2>ランキング TOP 10</h2>
              </div>
              <div className="rail">
                {top.map((w, i) => (
                  <Card key={w.id} work={w} position={w.votes ? i + 1 : undefined} />
                ))}
              </div>
            </section>
            {shelves.map((s) => (
              <section className="shelf" key={s.title}>
                <div className="heading">
                  <h2>{s.title}</h2>
                </div>
                <div className="rail">
                  {s.list.map((w) => (
                    <Card key={w.id} work={w} />
                  ))}
                </div>
              </section>
            ))}
            <Feed items={items} preview />
          </>
        ) : view === tabs[3] ? (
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
            {!rows.length && <p>該当する作品がありません。</p>}
            <div className="posters home-grid">
              {rows.slice(0, limit).map((w) => (
                <Card key={w.id} work={w} />
              ))}
            </div>
            {rows.length > limit && (
              <button className="primary load-more" onClick={() => more(limit + 40)}>
                もっと見る
              </button>
            )}
          </>
        )}
      </div>
    </>
  )
}
