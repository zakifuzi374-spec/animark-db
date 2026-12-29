import type { IndexItem } from '../../scripts/build-static-json'
export type Item = IndexItem
export const labels: Record<string, string> = {
  Comedy: 'コメディ',
  Fantasy: 'ファンタジー',
  Action: 'アクション',
  'Slice of Life': '日常',
  Drama: 'ドラマ',
  Romance: '恋愛',
  Adventure: '冒険',
  Supernatural: '超常現象',
  'Sci-Fi': 'SF',
  Mystery: 'ミステリー',
  Ecchi: 'お色気',
  Music: '音楽',
  Sports: 'スポーツ',
  Psychological: '心理戦',
  Mecha: 'ロボット',
  'Mahou Shoujo': '魔法少女',
  Horror: 'ホラー',
  Thriller: 'スリラー',
  Hentai: '成人向け',
  VIDEO_GAME: 'ゲーム',
  WEB_NOVEL: 'ウェブ小説',
  ANIME: 'アニメ',
  DOUJINSHI: '同人誌',
  LIVE_ACTION: '実写作品',
  COMIC: 'コミック',
  MULTIMEDIA_PROJECT: 'メディアミックス',
  PICTURE_BOOK: '絵本',
  FALL: '秋',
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
export const label = (s?: string | null) => (s ? (Object.hasOwn(labels, s) ? labels[s] : s) : '')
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
    [
      w.title_ja,
      ...w.genres.flatMap((g) => [g, label(g)]),
      w.source_type,
      label(w.source_type),
      w.title_en,
      w.title_kana,
      w.studio,
      w.credits_search_text,
      w.themes_search_text,
    ].join(' '),
  )
}
export function rank(a: Item, b: Item) {
  return (
    Number(!!b.votes) - Number(!!a.votes) ||
    b.bayesian_score - a.bayesian_score ||
    b.votes - a.votes
  )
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

const seasons = ['WINTER', 'SPRING', 'SUMMER', 'AUTUMN']
export function newest(a: Item, b: Item) {
  return (
    b.year - a.year ||
    seasons.indexOf(b.cour ?? '') - seasons.indexOf(a.cour ?? '') ||
    Number(!!b.poster_url) - Number(!!a.poster_url)
  )
}

export function matchHint(w: Item, term: string) {
  if (!term || normalize([w.title_ja, w.title_en, w.title_kana].join(' ')).includes(term)) return
  for (const [name, value] of [
    ['制作会社', w.studio],
    ['キャスト・スタッフ', w.credits_search_text],
    ['主題歌', w.themes_search_text],
  ]) {
    if (value && normalize(value).includes(term)) {
      const hit = value.split(/\s+/).find((part) => normalize(part).includes(term))
      return hit ? name + ' ・ ' + hit : name + 'に一致'
    }
  }
}

export function period(w: Item) {
  return w.year + '年' + (w.cour ? ' ' + label(w.cour) : '')
}
export function japaneseDate(date: string) {
  return date.replace(
    /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/,
    (_, y, m, d) => y + '年' + (m ? Number(m) + '月' : '') + (d ? Number(d) + '日' : ''),
  )
}
