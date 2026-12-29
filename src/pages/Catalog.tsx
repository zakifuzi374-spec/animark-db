import { useMemo, useState, useEffect } from 'react'
import { Card } from '../components/Card'
import { current, decade, label, normalize, searchable, type Item } from '../lib/catalog'

const tabs = ['総合歴代', '今期', 'TV', '劇場版', '年代別']
const sorts = ['評価順', '評価数順', '新しい順', '古い順', '50音順']
const options = (values: (string | null | undefined)[]) =>
  [...new Set(values.filter((v): v is string => !!v))].sort()
export function Catalog({ works, explore }: { works: Item[]; explore: boolean }) {
  const previous = typeof history === 'undefined' ? null : history.state
  const [list, toggle] = useState<boolean>(previous?.list ?? false)
  const [limit, more] = useState<number>(previous?.limit ?? 40)
  const [filters, set] = useState<Record<string, string>>(previous?.filters ?? {})
  useEffect(() => {
    history.replaceState({ list, limit, filters }, '')
  }, [list, limit, filters])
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
        ((tab !== '年代別' && !explore) || !年代 || decade(w) === 年代) &&
        (!ジャンル || w.genres.includes(ジャンル)) &&
        (!制作会社 || w.studio === 制作会社) &&
        (!種別 || w.media_type === 種別) &&
        (!放送年 || String(w.year) === 放送年) &&
        (!クール || w.cour === クール) &&
        (!原作区分 || w.source_type === 原作区分),
    )
    .map((x) => x.w)
  switch (並び替え) {
    case '評価数順':
      results.sort((a, b) => b.votes - a.votes)
      break
    case '新しい順':
      results.sort((a, b) => b.year - a.year)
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
        value={filters[name] || ''}
        onChange={(e) => change(name, e.target.value)}
      >
        <option value="">{name === '並び替え' ? '評価順' : name}</option>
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
      <h1>{explore ? '歴代アニメ検索' : 'アニメランキング'}</h1>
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
      <div className="filters">
        {(explore || tab === '年代別') && select('年代', choices.年代)}
        {explore && (
          <>
            {select('種別', choices.種別)}
            {select('放送年', choices.放送年)}
            {select('クール', ['WINTER', 'SPRING', 'SUMMER', 'AUTUMN'])}
            {select('原作区分', choices.原作区分)}
            {select('並び替え', sorts.slice(1))}
          </>
        )}
        {select('ジャンル', choices.ジャンル)}
        {select('制作会社', choices.制作会社)}
      </div>
      <div className="toolbar">
        <span>
          <b>{results.length.toLocaleString()}</b> 作品
        </span>
        <button onClick={() => set({})}>条件をクリア</button>
        {[false, true].map((v) => (
          <button
            key={String(v)}
            aria-label={v ? 'リスト' : 'グリッド'}
            aria-pressed={list === v}
            onClick={() => toggle(v)}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor">
              <path
                d={
                  v
                    ? 'M1 2h16v3H1zm0 6h16v3H1zm0 6h16v3H1z'
                    : 'M1 1h7v7H1zm9 0h7v7h-7zM1 10h7v7H1zm9 0h7v7h-7z'
                }
              />
            </svg>
          </button>
        ))}
      </div>
      {!results.length && (
        <section>
          {tab === '今期' ? '今期の該当作品は未登録です。' : '該当する作品がありません。'}
        </section>
      )}
      <div className={list ? 'list' : 'posters'}>
        {results.slice(0, limit).map((w, i) => (
          <Card key={w.id} work={w} position={explore ? undefined : i + 1} />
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
