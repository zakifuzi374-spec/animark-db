import { useMemo, useRef, useState, useEffect } from 'react'
import { Card } from '../components/Card'
import {
  newest,
  matchHint,
  current,
  decade,
  label,
  normalize,
  searchable,
  type Item,
} from '../lib/catalog'

import { Home } from './Home'
const decades = ['2020年代', '2010年代', '2000年代']
function popular(values: (string | null | undefined)[]) {
  const counts = new Map<string, number>()
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
}
const sorts = ['評価順', '評価数順', '新しい順', '古い順', '50音順']
const options = (values: (string | null | undefined)[]) =>
  [...new Set(values.filter((v): v is string => !!v))].sort()
const params: Record<string, string> = {
  query: 'q',
  放送年: 'year',
  ジャンル: 'genre',
  制作会社: 'studio',
  種別: 'type',
  クール: 'cour',
  原作区分: 'source',
  並び替え: 'sort',
  tab: 'tab',
  年代: 'decade',
}
function readFilters() {
  const url = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
  return Object.fromEntries(
    Object.entries(params).flatMap(([key, name]) => (url.get(name) ? [[key, url.get(name)!]] : [])),
  )
}
export function Catalog({
  works,
  explore,
  remember,
}: {
  remember?: (url: string) => void
  works: Item[]
  explore: boolean
}) {
  const previous = typeof history === 'undefined' ? null : history.state
  const sheet = useRef<HTMLDialogElement>(null)
  const [limit, more] = useState<number>(previous?.limit ?? 40)
  const [draft, edit] = useState<Record<string, string> | null>(null)
  const [studio, find] = useState('')
  const [filters, set] = useState<Record<string, string>>(readFilters)
  useEffect(() => {
    const url = new URL(location.href)
    for (const [key, name] of Object.entries(params)) {
      if (filters[key]) url.searchParams.set(name, filters[key])
      else url.searchParams.delete(name)
    }
    history.replaceState({ ...history.state, limit }, '', url)
    if (explore) remember?.(url.pathname + url.search)
  }, [limit, filters, explore, remember])
  useEffect(() => {
    function restore() {
      set(readFilters())
      more(history.state?.limit ?? 40)
      sheet.current?.close()
    }
    window.addEventListener('popstate', restore)
    window.addEventListener('catalogchange', restore)
    return () => {
      window.removeEventListener('catalogchange', restore)
      window.removeEventListener('popstate', restore)
    }
  }, [])
  const active = Object.entries(filters).filter(([, v]) => v)
  const home = !explore && !active.length && works.length > 0
  const conditions = draft ?? filters
  const {
    tab = '総合歴代',
    query = '',
    年代,
    ジャンル,
    制作会社,
    種別,
    放送年,
    クール,
    原作区分,
    並び替え,
  } = conditions
  function change(key: string, value: string) {
    more(40)
    set({ ...filters, [key]: value })
  }
  const index = useMemo(() => works.map((w) => ({ w, text: searchable(w) })), [works])
  const choices = useMemo(
    () => ({
      種別: options(works.map((w) => w.media_type)),
      放送年: options(works.map((w) => String(w.year))).reverse(),
      原作区分: options(works.map((w) => w.source_type)),
      ジャンル: popular(works.flatMap((w) => w.genres)),
      制作会社: popular(works.map((w) => w.studio)),
    }),
    [works],
  )
  const term = normalize(query)
  const results = index
    .filter(
      ({ w, text }) =>
        (!term || text.includes(term)) &&
        (tab !== '今期' || current(w)) &&
        (tab !== 'TV' || w.media_type === 'TV') &&
        (tab !== '劇場版' || w.media_type === 'MOVIE') &&
        (!年代 || decade(w) === 年代) &&
        (!ジャンル || w.genres.includes(ジャンル)) &&
        (!制作会社 || w.studio === 制作会社) &&
        (!種別 || w.media_type === 種別) &&
        (!放送年 || String(w.year) === 放送年) &&
        (!クール || w.cour === クール) &&
        (!原作区分 || w.source_type === 原作区分),
    )
    .map((x) => x.w)
  const defaultSort = results.some((w) => w.votes > 0) ? '評価順' : '新しい順'
  const sort =
    defaultSort === '新しい順' && ['評価順', '評価数順'].includes(並び替え)
      ? defaultSort
      : 並び替え || defaultSort
  switch (sort) {
    case '評価数順':
      results.sort((a, b) => b.votes - a.votes)
      break
    case '新しい順':
      results.sort(newest)
      break
    case '古い順':
      results.sort((a, b) => a.year - b.year)
      break
    case '50音順':
      results.sort((a, b) =>
        (a.title_kana || a.title_ja).localeCompare(b.title_kana || b.title_ja, 'ja'),
      )
      break
  }
  function apply(next: Record<string, string>) {
    more(40)
    set(next)
    sheet.current?.close()
    edit(null)
  }
  function group(name: string, values: string[]) {
    if (!values.length) return null
    return (
      <div key={name}>
        <h3>{name}</h3>
        <div className="chips">
          {values.map((value) => {
            const selected = (conditions[name] || (name === '並び替え' ? sort : '')) === value
            return (
              <button
                key={value}
                aria-pressed={selected}
                onClick={() =>
                  edit({
                    ...conditions,
                    [name]: selected ? '' : value,
                    ...(name === '年代' ? { tab: '', 放送年: '' } : {}),
                  })
                }
              >
                {name === '年代' ? value.replace('年代', 's') : label(value)}
              </button>
            )
          })}
        </div>
      </div>
    )
  }
  const studios = choices.制作会社
    .filter((v) => normalize(v).includes(normalize(studio)))
    .slice(0, 12)
  return (
    <>
      <div className={'quick' + (home ? ' overlay' : '')}>
        {explore ? (
          <input
            type="search"
            aria-label="検索"
            placeholder="作品名・制作会社・声優・主題歌"
            value={filters.query ?? ''}
            onChange={(e) => change('query', e.target.value)}
          />
        ) : (
          <div className="periods">
            <button aria-pressed={home} onClick={() => apply({})}>
              すべて
            </button>
            <button aria-pressed={filters.tab === '今期'} onClick={() => apply({ tab: '今期' })}>
              今期
            </button>
            {decades.map((v) => (
              <button key={v} aria-pressed={filters.年代 === v} onClick={() => apply({ 年代: v })}>
                {v.slice(0, 4)}s
              </button>
            ))}
          </div>
        )}
        <button
          className="filter"
          onClick={() => {
            edit(filters)
            find('')
            sheet.current?.showModal()
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" strokeWidth="2">
            <path d="M2 7h20M2 17h20M8 3v8M16 13v8" />
          </svg>
          絞り込み
        </button>
      </div>
      <dialog
        className="sheet"
        aria-label="絞り込み"
        ref={sheet}
        onClose={() => edit(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) sheet.current?.close()
        }}
      >
        <div className="heading">
          <h2>絞り込み</h2>
          <button aria-label="閉じる" onClick={() => sheet.current?.close()}>
            ×
          </button>
        </div>
        <div className="options">
          {group('年代', decades)}
          {group('クール', ['WINTER', 'SPRING', 'SUMMER', 'AUTUMN'])}
          {group('ジャンル', choices.ジャンル.slice(0, 16))}
          <h3>制作会社</h3>
          <input
            type="search"
            aria-label="制作会社を検索"
            placeholder="制作会社を検索"
            value={studio}
            onChange={(e) => find(e.target.value)}
          />
          {studios.length ? group('候補', studios) : <small>該当なし</small>}
          {group('並び替え', works.some((w) => w.votes) ? sorts : sorts.slice(2))}
          {group('種別', choices.種別)}
          {group('原作区分', choices.原作区分)}
          <details>
            <summary>放送年</summary>
            {group('放送年', choices.放送年)}
          </details>
        </div>
        <div className="apply">
          <button
            onClick={() => {
              edit({})
              find('')
            }}
          >
            リセット
          </button>
          <button className="primary" onClick={() => apply(conditions)}>
            {results.length.toLocaleString('ja-JP')}作品を見る
          </button>
        </div>
      </dialog>
      {home ? (
        <Home works={works} studio={choices.制作会社[0]} />
      ) : (
        <>
          <div className="chips active">
            {active.map(([k, v]) => (
              <button key={k} onClick={() => change(k, '')}>
                {label(v)} ×
              </button>
            ))}
            {active.length > 0 && <button onClick={() => apply({})}>条件をクリア</button>}
          </div>
          <h2>{results.length.toLocaleString('ja-JP')} 作品</h2>
          {!results.length && (
            <p>{tab === '今期' ? '今期の該当作品は未登録です。' : '該当する作品がありません。'}</p>
          )}
          <div className="posters">
            {results.slice(0, limit).map((w) => (
              <Card key={w.id} work={w} hint={matchHint(w, term)} />
            ))}
          </div>
          {results.length > limit && (
            <button className="primary" onClick={() => more(limit + 40)}>
              もっと見る
            </button>
          )}
        </>
      )}
    </>
  )
}
