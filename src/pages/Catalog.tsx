import { useMemo, useRef, useState, useEffect } from 'react'
import { Card } from '../components/Card'
import {
  newest,
  matchHint,
  current,
  rank,
  label,
  normalize,
  searchable,
  type Item,
} from '../lib/catalog'

import { Home, tabs } from './Home'
import { Period, Segments } from '../components/Period'
function popular(values: (string | null | undefined)[]) {
  const counts = new Map<string, number>()
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
}
const sorts = ['新しい順', '古い順', '50音順']
const options = (values: (string | null | undefined)[]) =>
  [...new Set(values.filter((v): v is string => !!v))].sort()
const params: Record<string, string> = {
  yearMin: 'yearMin',
  yearMax: 'yearMax',
  view: 'view',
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
  const f: Record<string, string> = Object.fromEntries(
    Object.entries(params).flatMap(([key, name]) => (url.get(name) ? [[key, url.get(name)!]] : [])),
  )
  const year = Number(f.放送年 || f.年代?.slice(0, 4))
  if (year) {
    f.yearMin = String(year)
    f.yearMax = String(f.年代 ? Math.min(year + 9, 2026) : year)
    delete f.放送年
    delete f.年代
  }
  for (const key of ['yearMin', 'yearMax']) if (!/^20(0\d|1\d|2[0-6])$/.test(f[key])) delete f[key]
  if (f.yearMin > f.yearMax) [f.yearMin, f.yearMax] = [f.yearMax, f.yearMin]
  if (!tabs.includes(f.view)) delete f.view
  return f
}
const COLS_KEY = 'animark:exploreCols'
function readCols(): 3 | 4 {
  try {
    return localStorage.getItem(COLS_KEY) === '4' ? 4 : 3
  } catch {
    return 3
  }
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
  const [cols, setCols] = useState<3 | 4>(readCols)
  const [draft, edit] = useState<Record<string, string> | null>(null)
  const [expanded, expand] = useState(false)
  const [studio, find] = useState('')
  const [filters, set] = useState<Record<string, string>>(readFilters)
  function chooseCols(next: 3 | 4) {
    setCols(next)
    try {
      localStorage.setItem(COLS_KEY, String(next))
    } catch {
      /* Storage may be blocked */
    }
  }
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
  const home = !explore && (!active.length || !!filters.view) && works.length > 0
  const conditions = draft ?? filters
  const {
    tab = '総合歴代',
    query = '',
    yearMin,
    yearMax,
    ジャンル,
    制作会社,
    種別,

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
      counts: works.reduce(
        (map, w) => (w.studio ? map.set(w.studio, (map.get(w.studio) ?? 0) + 1) : map),
        new Map<string, number>(),
      ),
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
        (!yearMin || w.year >= +yearMin) &&
        (!yearMax || w.year <= +yearMax) &&
        (!ジャンル || w.genres.includes(ジャンル)) &&
        (!制作会社 || w.studio === 制作会社) &&
        (!種別 || w.media_type === 種別) &&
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
    case '評価順':
      results.sort(rank)
      break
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
    set({ ...next, view: '' })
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
                  })
                }
              >
                {label(value)}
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
  const filterButton = (
    <button
      aria-label="絞り込み"
      className="filter"
      onClick={() => {
        edit({ ...filters, view: '' })
        expand(false)
        find('')
        sheet.current?.querySelector('.options')?.scrollTo(0, 0)
        sheet.current?.showModal()
      }}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="2">
        <path d="M2 7h20M2 17h20M8 3v8M16 13v8" />
      </svg>
      <span>絞り込み</span>
    </button>
  )
  return (
    <>
      {!home && (
        <div className="quick">
          {explore ? (
            <input
              type="search"
              aria-label="検索"
              placeholder="作品名・制作会社・声優・主題歌"
              value={filters.query ?? ''}
              onChange={(e) => change('query', e.target.value)}
            />
          ) : null}
          {filterButton}
        </div>
      )}
      {!home && (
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
          <Period filters={conditions} update={edit} />
          <h3>並び替え</h3>
          <Segments
            name="並び替え"
            value={sort}
            values={defaultSort === '評価順' ? [...sorts, '評価順'] : sorts}
            choose={(並び替え) => edit({ ...conditions, 並び替え })}
          />
          {group('ジャンル', expanded ? choices.ジャンル : choices.ジャンル.slice(0, 10))}
          {choices.ジャンル.length > 10 && (
            <button className="expand" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              {expanded ? '折りたたむ' : 'すべて表示'}
            </button>
          )}
          <h3>制作会社</h3>
          <input
            type="search"
            aria-label="制作会社を検索"
            placeholder="制作会社を検索"
            value={studio}
            onChange={(e) => find(e.target.value)}
          />
          {studios.length ? (
            studios.map((v) => (
              <button
                className="studio"
                key={v}
                aria-pressed={制作会社 === v}
                onClick={() => edit({ ...conditions, 制作会社: 制作会社 === v ? '' : v })}
              >
                <span>{v}</span>
                <i>
                  <i
                    style={{
                      width: (100 * choices.counts.get(v)!) / choices.counts.get(studios[0])! + '%',
                    }}
                  />
                </i>
                {choices.counts.get(v)}件
              </button>
            ))
          ) : (
            <small>該当なし</small>
          )}
          {group('種別', choices.種別)}
          {group('原作区分', choices.原作区分)}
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
          <button
            className="primary"
            onClick={() =>
              apply(
                !explore && !Object.values(conditions).some(Boolean)
                  ? { yearMin: '2000', yearMax: '2026' }
                  : conditions,
              )
            }
          >
            {results.length.toLocaleString('ja-JP')}作品を表示
          </button>
        </div>
      </dialog>
      )}
      {home ? (
        <Home
          works={works}
          filters={filters}
          update={set}
          limit={limit}
          more={more}
        />
      ) : (
        <>
          <div className="chips active">
            {active.map(([k, v]) => (
              <button key={k} onClick={() => change(k, '')}>
                {k === 'yearMin' ? v + '年から' : k === 'yearMax' ? v + '年まで' : label(v)} ×
              </button>
            ))}
            {active.length > 0 && <button onClick={() => apply({})}>条件をクリア</button>}
          </div>
          <div className="explore-head">
            <h2>{results.length.toLocaleString('ja-JP')} 作品</h2>
            <div className="col-toggle" role="group" aria-label="表示列数">
              <button
                type="button"
                aria-label="3列表示"
                aria-pressed={cols === 3}
                onClick={() => chooseCols(3)}
              >
                <svg viewBox="0 0 18 18" width="15" height="15" fill="currentColor" aria-hidden="true">
                  <rect x="1" y="2" width="4" height="14" rx="1" />
                  <rect x="7" y="2" width="4" height="14" rx="1" />
                  <rect x="13" y="2" width="4" height="14" rx="1" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="4列表示"
                aria-pressed={cols === 4}
                onClick={() => chooseCols(4)}
              >
                <svg viewBox="0 0 18 18" width="15" height="15" fill="currentColor" aria-hidden="true">
                  <rect x="1" y="2" width="3" height="14" rx="0.8" />
                  <rect x="5.3" y="2" width="3" height="14" rx="0.8" />
                  <rect x="9.6" y="2" width="3" height="14" rx="0.8" />
                  <rect x="14" y="2" width="3" height="14" rx="0.8" />
                </svg>
              </button>
            </div>
          </div>
          {!results.length && (
            <p>{tab === '今期' ? '今期の該当作品は未登録です。' : '該当する作品がありません。'}</p>
          )}
          <div className="posters" data-cols={cols}>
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
