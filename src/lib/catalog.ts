import type { IndexItem } from '../../scripts/build-static-json'
export type Item = IndexItem
export const labels: Record<string, string> = {
  MOVIE: '劇場版',
  WINTER: '冬',
  SPRING: '春',
  SUMMER: '夏',
  AUTUMN: '秋',
  MANGA: '漫画',
  GAME: 'ゲーム',
  ORIGINAL: 'オリジナル',
  NOVEL: '小説',
  LIGHT_NOVEL: 'ライトノベル',
  VISUAL_NOVEL: 'ビジュアルノベル',
  OTHER: 'その他',
  DIRECTOR: '監督',
  CAST: '声優',
  WRITER: '脚本',
  MUSIC: '音楽',
  PREQUEL: '前作',
  SEQUEL: '続編',
  SPIN_OFF: 'スピンオフ',
  SIDE_STORY: '外伝',
}
export const label = (s?: string | null) => (s ? (labels[s] ?? s) : '')
export const decade = (w: Item) =>
  w.year < 1990 ? '1980年代以前' : Math.floor(w.year / 10) * 10 + '年代'
export const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/\s/g, '')
export function searchable(w: Item) {
  return normalize(
    [w.title_ja, w.title_en, w.title_kana, w.studio, w.credits_search_text, w.themes_search_text].join(
      ' ',
    ),
  )
}
export function rank(a: Item, b: Item) {
  return b.bayesian_score - a.bayesian_score || b.votes - a.votes
}
export function current(w: Item, date = new Date()) {
  const japan = new Date(date.getTime() + 9 * 3600000)
  return (
    w.year === japan.getUTCFullYear() &&
    w.cour === ['WINTER', 'SPRING', 'SUMMER', 'AUTUMN'][Math.floor(japan.getUTCMonth() / 3)]
  )
}
const cache = new Map<string, Promise<unknown>>()
export function load<T>(path: string): Promise<T> {
  if (!cache.has(path))
    cache.set(
      path,
      fetch('/data/' + path + '.json')
        .then((r) => {
          if (!r.ok) throw Error(path)
          return r.json()
        })
        .catch((e) => {
          cache.delete(path)
          throw e
        }),
    )
  return cache.get(path) as Promise<T>
}
