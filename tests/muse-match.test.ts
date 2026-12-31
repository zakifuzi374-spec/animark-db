import { expect, it } from 'vitest'
import {
  buildMuseDailyPrompt,
  matchMuseWork,
  mergeMuseEntry,
  normalizeAnimeTitle,
} from '../src/lib/muse-match'

const works = [
  {
    id: 'frieren-2023',
    title_ja: '葬送のフリーレン',
    title_kana: 'そうそうのふりーれん',
    title_en: 'Frieren: Beyond Journey’s End',
  },
  {
    id: 'kusuriya-2023',
    title_ja: '薬屋のひとりごと（第2期）',
    title_kana: 'くすりやのひとりごと',
    title_en: 'The Apothecary Diaries',
  },
]

it('タイトルの表記揺れ・期数・英語題から作品を自動マッチングできる', () => {
  expect(normalizeAnimeTitle('葬送のフリーレン！')).toBe('葬送のふりーれん')
  expect(matchMuseWork({ title: '葬送のフリーレン' }, works)?.id).toBe('frieren-2023')
  expect(matchMuseWork({ title: 'Frieren: Beyond Journey’s End' }, works)?.id).toBe('frieren-2023')
  expect(matchMuseWork({ title: '薬屋のひとりごと' }, works)?.id).toBe('kusuriya-2023')
  expect(matchMuseWork({ workId: 'frieren-2023', title: '別名' }, works)?.id).toBe('frieren-2023')
  expect(matchMuseWork({ title: '存在しない謎のアニメ作品XYZ' }, works)).toBeNull()
})

it('Muse非破壊マージは既存評価・レビュー・完了状態・話数を絶対に後退・削除しない', () => {
  const created = mergeMuseEntry(null, 'bookmark')
  expect(created.created).toBe(true)
  expect(created.next).toMatchObject({ status: 'PLAN_TO_WATCH', is_clipped: 1, is_marked: 0 })

  // 視聴済＋高評価＋感想ありの記録に bookmark や watching が来ても保護される
  const existing = {
    status: 'COMPLETED' as const,
    is_clipped: 0,
    is_marked: 1,
    watched_episodes: 28,
    score: 5.0,
    review_body: '神作でした',
    has_spoiler: 1,
  }
  const downgradeAttempt = mergeMuseEntry(existing, 'watching', 5)
  expect(downgradeAttempt.changed).toBe(false)
  expect(downgradeAttempt.next).toEqual(existing)

  // 視聴中 4話 → 履歴完了 12話 へは前進のみ許可し、既存スコアは維持
  const forward = mergeMuseEntry(
    {
      status: 'WATCHING',
      is_clipped: 0,
      is_marked: 0,
      watched_episodes: 4,
      score: 4.5,
      review_body: '面白い',
      has_spoiler: 0,
    },
    'history',
    12,
  )
  expect(forward.changed).toBe(true)
  expect(forward.next).toMatchObject({
    status: 'COMPLETED',
    is_marked: 1,
    is_clipped: 0,
    watched_episodes: 12,
    score: 4.5,
    review_body: '面白い',
  })
})

it('Muse毎日監視プロンプトには選択済み配信サービスと削除禁止ルールが入る', () => {
  const text = buildMuseDailyPrompt('https://animark-db.pages.dev', ['dアニメストア', 'Netflix'])
  expect(text).toContain('dアニメストア・Netflix')
  expect(text).toContain('POST https://animark-db.pages.dev/api/sync/muse')
  expect(text).toContain('削除')
  expect(text).toContain('毎日')
})
