import { expect, it } from 'vitest'
import works from '../scripts/fixtures/sample-works.json'

it('15作品のIDは一意で関連作品をすべて参照できる', () => {
  const ids = new Set(works.map(work => work.id))
  expect(works).toHaveLength(15)
  expect(ids.size).toBe(works.length)
  for (const work of works) {
    for (const relation of work.relations) {
      expect(ids.has(relation.to_work_id)).toBe(true)
    }
  }
})
