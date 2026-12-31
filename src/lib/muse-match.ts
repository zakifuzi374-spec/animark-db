import type { Item } from './catalog'
import type { statuses } from './record'

export type MuseItemKind = 'history' | 'watching' | 'bookmark' | 'favorite' | 'completed'

export type MuseSyncInputItem = {
  workId?: string
  title?: string
  kind?: MuseItemKind
  episodes?: number
}

export type StoredEntryRow = {
  status: keyof typeof statuses
  is_clipped: number
  is_marked: number
  watched_episodes: number
  score: number | null
  review_body: string | null
  has_spoiler: number
}

export function normalizeAnimeTitle(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s\-_‐―・:：!！?？「」『』【】()（）[\].,/'"’”~〜♪★☆]+/g, '')
}

export function stripSeasonSuffix(value: string): string {
  return value
    .replace(/[（(][^）)]*(?:第\d+期|season\s*\d+|クール|part\s*\d+|続編|tv版|アニメ)[^）)]*[）)]/gi, '')
    .replace(/(?:第\d+期|season\s*\d+|part\s*\d+|\s+\d+期)$/gi, '')
    .trim()
}

export function matchMuseWork<
  T extends Pick<Item, 'id' | 'title_ja' | 'title_kana' | 'title_en'>,
>(input: Pick<MuseSyncInputItem, 'workId' | 'title'>, works: readonly T[]): T | null {
  if (input.workId) {
    const direct = works.find((w) => w.id === input.workId)
    if (direct) return direct
  }
  const rawTitle = input.title?.trim()
  if (!rawTitle) return null
  const needle = normalizeAnimeTitle(rawTitle)
  const strippedNeedle = normalizeAnimeTitle(stripSeasonSuffix(rawTitle))
  if (!needle) return null

  const candidates = works.map((work) => {
    const exactNames = [work.title_ja, work.title_kana, work.title_en]
      .filter((v): v is string => !!v)
      .map(normalizeAnimeTitle)
      .filter(Boolean)
    const strippedNames = [work.title_ja, work.title_en]
      .filter((v): v is string => !!v)
      .map((v) => normalizeAnimeTitle(stripSeasonSuffix(v)))
      .filter(Boolean)
    return { work, exactNames, strippedNames }
  })

  for (const c of candidates) {
    if (c.exactNames.includes(needle)) return c.work
  }
  if (strippedNeedle) {
    for (const c of candidates) {
      if (c.exactNames.includes(strippedNeedle) || c.strippedNames.includes(strippedNeedle)) {
        return c.work
      }
    }
  }

  const probe = strippedNeedle.length >= 3 ? strippedNeedle : needle
  if (probe.length < 3) return null

  let best: { work: T; diff: number } | null = null
  for (const c of candidates) {
    for (const name of c.exactNames) {
      if (name.length < 3) continue
      if (name.startsWith(probe) || probe.startsWith(name) || name.includes(probe) || probe.includes(name)) {
        const diff = Math.abs(name.length - probe.length)
        if (!best || diff < best.diff) best = { work: c.work, diff }
      }
    }
  }
  return best ? best.work : null
}

const STATUS_PROGRESS: Record<keyof typeof statuses, number> = {
  ON_HOLD: 0,
  DROPPED: 0,
  PLAN_TO_WATCH: 1,
  WATCHING: 2,
  COMPLETED: 3,
}

export function normalizeMuseKind(raw: unknown): MuseItemKind {
  if (
    raw === 'history' ||
    raw === 'watching' ||
    raw === 'bookmark' ||
    raw === 'favorite' ||
    raw === 'completed'
  ) {
    return raw
  }
  return 'bookmark'
}

export function mergeMuseEntry(
  existing: StoredEntryRow | null,
  kind: MuseItemKind,
  incomingEpisodes?: number,
): { next: StoredEntryRow; changed: boolean; created: boolean } {
  const safeEpisodes =
    typeof incomingEpisodes === 'number' && Number.isInteger(incomingEpisodes) && incomingEpisodes > 0
      ? Math.min(incomingEpisodes, 99999)
      : 0

  const incomingStatus: keyof typeof statuses =
    kind === 'completed' || kind === 'history'
      ? 'COMPLETED'
      : kind === 'watching'
        ? 'WATCHING'
        : 'PLAN_TO_WATCH'
  const incomingMark = incomingStatus === 'COMPLETED' ? 1 : 0
  const incomingClip = kind === 'bookmark' || kind === 'favorite' ? 1 : 0

  if (!existing) {
    return {
      created: true,
      changed: true,
      next: {
        status: incomingStatus,
        is_clipped: incomingStatus === 'COMPLETED' ? 0 : incomingClip,
        is_marked: incomingMark,
        watched_episodes: safeEpisodes,
        score: null,
        review_body: null,
        has_spoiler: 0,
      },
    }
  }

  // 非破壊マージ：既存の評価・レビュー・ステータス完了・話数を絶対に削除・後退させない
  let nextStatus = existing.status
  if (STATUS_PROGRESS[incomingStatus] > STATUS_PROGRESS[existing.status]) {
    if (existing.status === 'ON_HOLD' || existing.status === 'DROPPED') {
      if (incomingStatus === 'COMPLETED' || incomingStatus === 'WATCHING') {
        nextStatus = incomingStatus
      }
    } else {
      nextStatus = incomingStatus
    }
  }

  const nextMarked = existing.is_marked || incomingMark ? 1 : 0
  const nextClipped =
    nextStatus === 'COMPLETED' ? 0 : existing.is_clipped || incomingClip ? 1 : 0
  const nextEpisodes = Math.max(existing.watched_episodes ?? 0, safeEpisodes)

  const changed =
    nextStatus !== existing.status ||
    nextMarked !== existing.is_marked ||
    nextClipped !== existing.is_clipped ||
    nextEpisodes !== existing.watched_episodes

  return {
    created: false,
    changed,
    next: {
      status: nextStatus,
      is_clipped: nextClipped,
      is_marked: nextMarked,
      watched_episodes: nextEpisodes,
      score: existing.score,
      review_body: existing.review_body,
      has_spoiler: existing.has_spoiler,
    },
  }
}

export function buildMuseDailyPrompt(origin: string, platformNames: string[]): string {
  const targets =
    platformNames.length > 0
      ? platformNames.join('・')
      : '利用中の動画配信サービス（Prime Video / Netflix / dアニメストア / DMM TV など）'
  return [
    '【AniMark 毎日自動同期タスク（追加専用・削除禁止）】',
    `1. 毎日1回（例: 朝6:00）、${targets} の視聴履歴・視聴中リスト・マイリスト・ブックマーク・お気に入りを確認し、アニメ作品名と状態（history / watching / bookmark / favorite / completed）を収集する。`,
    `2. 収集した作品を POST ${origin}/api/sync/muse へ JSON 送信する（Authorization: Bearer <シークレット保管庫の ANIMARK_MUSE_TOKEN>）。`,
    `3. API 仕様は GET ${origin}/api/sync/muse/spec を参照する。`,
    '4. 既存記録の削除・評価の上書きは絶対にしないこと（この API は追加・前進更新のみ許可・DELETE は 403 で拒否）。',
    '5. 毎日定期実行として登録し、新しい追加があった日だけ結果を短く報告する。',
  ].join('\n')
}
