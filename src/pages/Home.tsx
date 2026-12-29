import { useState, useMemo, useRef } from 'react'
import { Card, Artwork } from '../components/Card'
import { current, decade, label, newest, rank, type Item } from '../lib/catalog'
import { useEntry } from '../lib/entries'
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
function ranking(picks: Item[]) {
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
      className="hero"
      onTouchStart={(e) => (start.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if ((e.target as Element).closest('dialog')) return
        const delta = start.current - e.changedTouches[0].clientX
        if (Math.abs(delta) > 55) set((index + Math.sign(delta) + items.length) % items.length)
      }}
    >
      <Artwork work={w} />
      <div className="copy">
        <a href={'/works/' + encodeURIComponent(w.id)}>
          <b className="eyebrow">ANIMARK / PICK UP</b>
          <h1>{w.title_ja}</h1>
          <p>
            {w.year}年{label(w.cour)} ・ {w.studio || label(w.media_type)}
          </p>
        </a>
        <div className="actions">
          <RecordForm key={w.id} state={state} featured />
          <button
            aria-pressed={!!state.entry.clip}
            onClick={() => state.save({ clip: !state.entry.clip })}
          >
            {state.entry.clip ? '✓' : '＋'} マイリスト
          </button>
        </div>
        {state.error && <small role="alert">保存できませんでした</small>}
        <div className="dots">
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
    </section>
  )
}
function Shelf({
  title,
  items,
  query,
  ranking = false,
}: {
  title: string
  items: Item[]
  query?: string
  ranking?: boolean
}) {
  const rail = useRef<HTMLDivElement>(null)
  if (!items.length) return null
  return (
    <section className="shelf">
      <div className="heading">
        <h2>{title}</h2>
        {query && <a href={'/explore?' + query}>すべて見る ›</a>}
        {[-1, 1].map((dir) => (
          <button
            key={dir}
            aria-label={title + (dir < 0 ? ' 前へ' : ' 次へ')}
            onClick={() => {
              const el = rail.current!
              el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
            }}
          >
            {dir < 0 ? '‹' : '›'}
          </button>
        ))}
      </div>
      <div className={'rail' + (ranking ? ' ranked' : '')} ref={rail}>
        {items.slice(0, ranking ? 10 : 18).map((w, i) => (
          <Card key={w.id} work={w} position={ranking ? i + 1 : undefined} />
        ))}
      </div>
    </section>
  )
}
export function Home({ works, studio }: { works: Item[]; studio?: string }) {
  const { picks, top, features } = useMemo(() => {
    const recent = [...works].sort(newest)
    const latest = recent.sort((a, b) => Number(current(b)) - Number(current(a)))
    const picks = [...latest].sort((a, b) => Number(!!b.poster_url) - Number(!!a.poster_url))
    const featured = picks.slice(0, 18).filter((w) => w.poster_url && w.title_ja.length <= 22)
    const features = [...new Set([...featured, ...picks.slice(0, 5)])].slice(0, 5)
    return {
      picks,
      features,
      top: ranking(picks),
    }
  }, [works])
  return (
    <>
      <Feature items={features} />
      <Shelf title="注目の今期・最新作" items={picks} query="sort=新しい順" />
      <Shelf title="人気ランキング TOP 10" items={top} ranking />
      {['2020年代', '2010年代', '2000年代'].map((name) => (
        <Shelf
          key={name}
          title={name}
          items={picks.filter((w) => decade(w) === name)}
          query={'decade=' + name}
        />
      ))}
      {studio && (
        <Shelf
          title={'注目スタジオ特集 ・ ' + studio}
          items={picks.filter((w) => w.studio === studio)}
          query={'studio=' + encodeURIComponent(studio)}
        />
      )}
    </>
  )
}
