import { useMemo, useState, useEffect } from 'react'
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

const tabs = ['総合歴代', '今期', 'TV', '劇場版', '年代別']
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
  const [list, toggle] = useState<boolean>(previous?.list ?? false)
  const [limit, more] = useState<number>(previous?.limit ?? 40)
  const [panel, expand] = useState(false)
  const [filters, set] = useState<Record<string, string>>(readFilters)
  useEffect(() => {
    const url = new URL(location.href)
    for (const [key, name] of Object.entries(params)) {
      if (filters[key]) url.searchParams.set(name, filters[key])
      else url.searchParams.delete(name)
    }
    history.replaceState({ list, limit }, '', url)
    if (explore) remember?.(url.pathname + url.search)
  }, [list, limit, filters, explore, remember])
  useEffect(() => {
    function restore() {
      set(readFilters())
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  const active = Object.entries(filters).filter(
    ([key, v]) => v && !['query', 'tab', '年代', '並び替え'].includes(key),
  )
  const {
    tab = '総合歴代',
    query = '',
    年代 = '2020年代',
    ジャンル,
    制作会社,
    種別,
    放送年,
    クール,
    原作区分,
    並び替え,
  } = filters
  function change(key: string, value: string) {
    more(40)
    set({ ...filters, [key]: value })
  }
  const index = useMemo(() => works.map((w) => ({ w, text: searchable(w) })), [works])
  const choices = useMemo(
    () => ({
      年代: options(works.map(decade)).reverse(),
      種別: options(works.map((w) => w.media_type)),
      放送年: options(works.map((w) => String(w.year))).reverse(),
      原作区分: options(works.map((w) => w.source_type)),
      ジャンル: options(works.flatMap((w) => w.genres)),
      制作会社: options(works.map((w) => w.studio)),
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
        (tab !== '年代別' || decade(w) === 年代) &&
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
  function select(name: string, values: string[]) {
    return (
      <select
        aria-label={name}
        value={name === '並び替え' ? sort : filters[name] || ''}
        onChange={(e) => change(name, e.target.value)}
      >
        {name !== '並び替え' && <option value="">{name}</option>}
        {values.map((v) => (
          <option key={v} value={v}>
            {label(v)}
          </option>
        ))}
      </select>
    )
  }
  return (
    <>
      {explore ? (
        <input
          type="search"
          aria-label="検索"
          placeholder="タイトル・制作会社・監督・声優・主題歌で検索"
          value={query}
          onChange={(e) => change('query', e.target.value)}
        />
      ) : (
        <div className="tabs">
          {tabs.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => change('tab', t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {!explore && tab === '年代別' && (
        <div className="chips decades">
          {[...new Set(['2020年代', '2010年代', '2000年代', ...choices.年代])].map((v) => (
            <button key={v} aria-pressed={年代 === v} onClick={() => change('年代', v)}>
              {v.replace(/年代$/, 's')}
            </button>
          ))}
        </div>
      )}
      <div className="toolbar">
        <span>
          <b>{results.length.toLocaleString()}</b> 作品
        </span>
        {select('並び替え', defaultSort === '新しい順' ? sorts.slice(2) : sorts)}
        <button aria-expanded={panel} onClick={() => expand(!panel)}>
          絞り込み{active.length > 0 && <em>{active.length}</em>}
        </button>
        <button aria-label={list ? 'グリッド' : 'リスト'} onClick={() => toggle(!list)}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor">
            <path
              d={
                list
                  ? 'M1 1h7v7H1zm9 0h7v7h-7zM1 10h7v7H1zm9 0h7v7h-7z'
                  : 'M1 2h16v3H1zm0 6h16v3H1zm0 6h16v3H1z'
              }
            />
          </svg>
        </button>
      </div>
      <div className="filters" hidden={!panel}>
        {select('種別', choices.種別)}
        {select('放送年', choices.放送年)}
        {select('クール', ['WINTER', 'SPRING', 'SUMMER', 'AUTUMN'])}
        {select('ジャンル', choices.ジャンル)}
        {select('制作会社', choices.制作会社)}
        {select('原作区分', choices.原作区分)}
      </div>
      {(active.length > 0 || query) && (
        <div className="chips">
          {active.map(([k, v]) => (
            <button key={k} onClick={() => change(k, '')}>
              {label(v)} ×
            </button>
          ))}
          <button
            onClick={() => {
              more(40)
              set({ tab, 年代: filters.年代, 並び替え })
            }}
          >
            条件をクリア
          </button>
        </div>
      )}
      {!results.length && (
        <section>
          {tab === '今期' ? '今期の該当作品は未登録です。' : '該当する作品がありません。'}
        </section>
      )}
      <div className={list ? 'list' : 'posters'}>
        {results.slice(0, limit).map((w, i) => (
          <Card
            key={w.id}
            work={w}
            icons={!list}
            hint={matchHint(w, term)}
            position={explore || !['評価順', '評価数順'].includes(sort) ? undefined : i + 1}
          />
        ))}
      </div>
      {results.length > limit && (
        <button className="primary" onClick={() => more(limit + 40)}>
          もっと見る
        </button>
      )}
    </>
  )
}
