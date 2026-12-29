import { afterEach, expect, it, vi } from 'vitest'
import api from '../scripts/fixtures/api.json'
import { normalize } from '../scripts/fetch-wikidata.ts'
import { applyMedia } from '../scripts/enrich-anilist.ts'
import { createJikanEnricher } from '../scripts/enrich-jikan.ts'
import { changes, enrichImagesAndThemes } from '../scripts/sync.ts'

vi.mock('node:timers/promises', () => ({setTimeout: async () => {}}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('opens once after three consecutive failed attempts and resets on the next run', async () => {
  vi.stubEnv('SKIP_JIKAN', '0')
  vi.stubEnv('TMDB_ACCESS_TOKEN', '')
  const failure = new TypeError('fetch failed')
  const success = () => Response.json({data:api.themes})
  const fetch = vi.fn()
    .mockRejectedValueOnce(failure)
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(success())
    .mockRejectedValueOnce(new DOMException('timeout','TimeoutError'))
    .mockRejectedValueOnce(failure)
    .mockRejectedValueOnce(failure)
    .mockImplementation(success)
  vi.stubGlobal('fetch', fetch)
  const warn = vi.spyOn(console,'warn').mockImplementation(() => {})
  const enrich = createJikanEnricher()
  const now = Date.now()
  const work = normalize(api.row)!
  await enrichImagesAndThemes(work, now, enrich)
  expect(work.synced_at).toBeDefined()
  const themes = work.themes
  await enrichImagesAndThemes(work, now, enrich)
  expect(work.themes).toEqual(themes)
  expect(work.synced_at).toBeUndefined()
  const next = normalize(api.row)!
  applyMedia(next, api.media)
  await enrichImagesAndThemes(next, now, enrich)
  expect(fetch).toHaveBeenCalledTimes(6)
  expect(warn).toHaveBeenCalledOnce()
  expect(next.poster_url).toBe(api.media.coverImage.large)
  expect(next.relations.length).toBeGreaterThan(0)
  expect(next.credits.length).toBeGreaterThan(0)
  expect(next.synced_at).toBeUndefined()
  expect(changes([next],[{...next}],now)).toHaveLength(1)
  await enrichImagesAndThemes(next, now, createJikanEnricher())
  expect(next.themes).toHaveLength(3)
  expect(next.synced_at).toBeDefined()
})

it('skips only Jikan when requested and keeps TMDB enabled', async () => {
  vi.stubEnv('SKIP_JIKAN', '1')
  vi.stubEnv('TMDB_ACCESS_TOKEN', 'fixture')
  const fetch = vi.fn().mockResolvedValue(Response.json(api.images))
  vi.stubGlobal('fetch', fetch)
  const work = normalize(api.row)!
  await enrichImagesAndThemes(work, Date.now())
  expect(fetch).toHaveBeenCalledOnce()
  expect(work.poster_source).toBe('TMDB')
  expect(work.synced_at).toBeUndefined()
})
