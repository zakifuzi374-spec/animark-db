import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderToStaticMarkup as render } from 'react-dom/server'
import { expect, it, afterAll } from 'vitest'
import { build } from '../scripts/build-static-json'
import type { Work } from '../scripts/work'
import sample from '../scripts/fixtures/sample-works.json'
import { Catalog } from '../src/pages/Catalog'
import { Detail, Review } from '../src/pages/Detail'
import { Poster } from '../src/components/Card'
import { current, normalize, searchable } from '../src/lib/catalog'

const dir = mkdtempSync(join(tmpdir(), 'animark-ui-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const works = build(sample as Work[], dir)
const first = works[0]
it('ランキングに全作品と評価、順位、保存ボタンを表示', () => {
  const html = render(<Catalog works={works} explore={false} />)
  expect(html.match(/class="card"/g)).toHaveLength(15)
  for (const text of ['data-rank="1"', '5.00', 'Clip!', 'Mark!', '/works/frieren'])
    expect(html).toContain(text)
})
it('画像なしならタイトル入りのポスターを描画', () => {
  expect(render(<Poster work={first} />)).toContain('<strong>葬送のフリーレン</strong>')
  expect(render(<Poster work={{ ...first, poster_url: '/test.jpg' }} />)).toContain('<img')
})
it('検索対象と絞り込みを確認', () => {
  const html = render(<Catalog works={works} explore />)
  for (const text of ['ジャンル', '放送年', '制作会社', '原作区分', 'クール', '並び替え', '種別'])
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
  expect(html).toContain('歴代 1 位')
  expect(html.match(/★ [0-5]\.[05]<\/option>/g)).toHaveLength(10)
  expect(html).toContain('★ 0.5')
})
it('ネタバレを初期状態で隠し本文をエスケープ', () => {
  const html = render(<Review name="自分" score={4.5} body="<script>test</script>" spoiler />)
  expect(html).toContain('aria-hidden="true"')
  expect(html).toContain('ネタバレを表示')
  expect(html).toContain('&lt;script&gt;')
})
