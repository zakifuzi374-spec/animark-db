import { updateEntry, wanted } from '../src/lib/record'
import { ranking } from '../src/pages/Home'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderToStaticMarkup as render } from 'react-dom/server'
import { expect, it, afterAll } from 'vitest'
import { build } from '../scripts/build-static-json'
import type { Work } from '../scripts/work'
import sample from '../scripts/fixtures/sample-works.json'
import { Catalog } from '../src/pages/Catalog'
import { Detail, Review, hasJapaneseSynopsis } from '../src/pages/Detail'
import { Card, Poster } from '../src/components/Card'
import { label, period, current, normalize, searchable } from '../src/lib/catalog'

const dir = mkdtempSync(join(tmpdir(), 'animark-ui-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const works = build(sample as Work[], dir)
const first = works[0]
it('ホームはすべてを初期表示し4つの目的を切替', () => {
  const html = render(<Catalog works={works} explore={false} />)
  expect(html).toContain('aria-pressed="true">すべて')
  expect(html).not.toContain('PICK UP')
  expect(html).toContain('注目の今期アニメ')
  expect(html).toContain('ランキング TOP 10')
  expect(html).toContain('data-rank="1"')
  expect(
    html.match(/class="card"[^]*?<\/article>/g)?.every((card) => !card.includes('<button')),
  ).toBe(true)
  expect(html.indexOf('class="home-bar"')).toBeLessThan(html.indexOf('class="spotlight"'))
  for (const text of ['見たい', '評価する', '今期', 'ランキング', '年代で探す', 'みんなの記録'])
    expect(html).toContain(text)
})
it('画像なしなら年とタイトル入りのポスターを描画', () => {
  expect(render(<Poster work={first} />)).toContain(
    '<small>' + first.year + '年</small>' + first.title_ja,
  )
  expect(render(<Poster work={{ ...first, poster_url: '/test.jpg' }} />)).toContain('alt=""')
})
it('検索対象と絞り込みを確認', () => {
  const html = render(<Catalog works={works} explore />)
  for (const text of ['ジャンル', '放送年', '制作会社', '原作区分', '季節', '並び替え', '種別'])
    expect(html).toContain(text)
  for (const text of [
    'フリーレン',
    'ふりーれん',
    'Frieren',
    'マッドハウス',
    '斎藤圭一郎',
    '種﨑敦美',
    'YOASOBI',
    'milet',
    '勇者',
  ])
    expect(searchable(first)).toContain(normalize(text))
})
it('日本時間のクール境界で今期を判定', () => {
  expect(current(first, new Date('2023-09-30T14:59Z'))).toBe(false)
  expect(current(first, new Date('2023-09-30T15:00Z'))).toBe(true)
})
it('詳細画面に歴代順位と0.5刻みの入力欄を表示', () => {
  const html = render(<Detail works={works} work={first} />)
  for (const text of ['★ 評価・記録する', 'マイリスト', '視聴済', '作品情報'])
    expect(html).toContain(text)
  expect(html).toContain('歴代 1 位')
  expect(html.match(/aria-label="★ [0-5]\.[05]"/g)).toHaveLength(10)
  expect(html).toContain('★ 0.5')
})
it('ネタバレを初期状態で隠し本文をエスケープ', () => {
  const html = render(<Review name="自分" score={4.5} body="<script>test</script>" spoiler />)
  expect(html).toContain('aria-hidden="true"')
  expect(html).toContain('ネタバレを表示')
  expect(html).toContain('&lt;script&gt;')
})

it('未評価の検索結果は新しいクールと画像を優先し順位や星を出さない', () => {
  const row = { ...first, votes: 0, poster_url: null, cour: 'SPRING' as const }
  const rows = [
    row,
    { ...row, id: 'new', cour: 'AUTUMN' as const },
    { ...row, id: 'image', poster_url: '/a.jpg' },
  ]
  const html = render(<Catalog works={rows} explore />)
  expect(html.indexOf('/works/new')).toBeLessThan(html.indexOf('/works/image'))
  expect(html.indexOf('/works/image')).toBeLessThan(html.indexOf('/works/frieren'))
  expect(html).not.toMatch(/data-rank|class="score"|条件をクリア/)
  expect(render(<Detail works={rows} work={row} />)).not.toMatch(/歴代|class="score"|評価分布/)
})
it('未投票のホームでも画像付き作品を優先して10作品を紹介する', () => {
  const rows = works.map((w, i) => ({
    ...w,
    votes: 0,
    poster_url: i === 10 ? '/picture.jpg' : null,
  }))
  const top = ranking(rows)
  const html = render(<Catalog works={rows} explore={false} />)
  expect(html).not.toContain('data-rank=')
  expect(top).toHaveLength(10)
  expect(top[0].poster_url).toBe('/picture.jpg')
  expect(top.every((w) => !w.votes)).toBe(true)
})
it('絞り込みと視聴状況はチップで操作する', () => {
  const html = render(
    <>
      <Catalog works={works} explore />
      <Detail works={works} work={first} />
    </>,
  )
  expect(html).not.toContain('<select')
  for (const value of ['作品を表示', '制作会社を検索', '視聴中', 'リセット', '50音順'])
    expect(html).toContain(value)
})

it('ジャンルと原作区分は日本語と元のキーの両方で検索できる', () => {
  const row = {
    ...first,
    genres: ['Slice of Life', 'Mahou Shoujo'],
    source_type: 'VIDEO_GAME',
    year: 2026,
    cour: 'SPRING',
  } as typeof first
  expect(period(row)).toBe('2026年 春')
  expect(row.genres.map(label)).toEqual(['日常', '魔法少女'])
  for (const term of ['日常', 'ゲーム', 'Slice of Life', 'VIDEO_GAME'])
    expect(searchable(row)).toContain(normalize(term))
})

it('視聴状況の変更でクリップを解除し、旧データの視聴済も見たいから除外する', () => {
  const entry = { clip: true }
  for (const status of ['WATCHING', 'COMPLETED', 'ON_HOLD', 'DROPPED'] as const)
    expect(updateEntry(entry, { status }).clip).toBe(false)
  expect(updateEntry(entry, { status: 'PLAN_TO_WATCH' }).clip).toBe(true)
  expect(wanted({ ...entry, status: 'COMPLETED' })).toBe(false)
})

it('かなを含むあらすじだけを表示する', () => {
  expect(hasJapaneseSynopsis('A new adventure.')).toBe(false)
  expect(hasJapaneseSynopsis('東京')).toBe(false)
  expect(hasJapaneseSynopsis('東京で冒険が始まる')).toBe(true)
  expect(hasJapaneseSynopsis('アニメ')).toBe(true)
})

it('カルーセルに掲載した作品は今期の棚から除外する', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({
    ...first,
    id: 'show-' + i,
    poster_url: '/poster-' + i + '.jpg',
  }))
  const html = render(<Catalog works={rows} explore={false} />)
  const [hero, shelf] = html.split('注目の今期アニメ')
  const featured = [...hero.matchAll(/href="(\/works\/show-\d+)"/g)]
  expect(featured).toHaveLength(3)
  const season = shelf.split('</section>')[0]
  expect(season.match(/class="card"/g)).toHaveLength(5)
  for (const [, url] of featured) expect(season).not.toContain(url)
})

it('ホームには絞り込みボタンを置かず、探すページに3列・4列切替と絞り込みを置く', () => {
  const homeHtml = render(<Catalog works={works} explore={false} />)
  expect(homeHtml).not.toContain('class="home-filter"')
  expect(homeHtml).not.toContain('aria-label="絞り込み"')

  const exploreHtml = render(<Catalog works={works} explore />)
  expect(exploreHtml).toContain('aria-label="絞り込み"')
  expect(exploreHtml).toContain('aria-label="3列表示"')
  expect(exploreHtml).toContain('aria-label="4列表示"')
  expect(exploreHtml).toContain('data-cols="3"')
})

it('タイトルロゴ入りKVがあるカードは下の題名を省きアクセシビリティ名だけ残す', () => {
  const withLogo = render(
    <Card work={{ ...first, poster_url: '/ja-logo.jpg', poster_logo: true, votes: 0 }} />,
  )
  expect(withLogo).toContain('aria-label="' + first.title_ja + '"')
  expect(withLogo).not.toContain('<h3>')
  expect(withLogo).not.toContain('class="caption"')
  const withoutLogo = render(
    <Card work={{ ...first, poster_url: '/clean.jpg', poster_logo: false, votes: 0 }} />,
  )
  expect(withoutLogo).toContain('<h3>' + first.title_ja + '</h3>')
})
