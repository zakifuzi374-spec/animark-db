export const statuses = {
  PLAN_TO_WATCH: '見たい',
  WATCHING: '視聴中',
  COMPLETED: '視聴済',
  ON_HOLD: '中断',
  DROPPED: '中止',
}
export type Entry = {
  clip?: boolean
  mark?: boolean
  score?: number | null
  body?: string
  spoiler?: boolean
  status?: keyof typeof statuses
  episodes?: number
}
export type Row = Entry & { id: string }
export type Profile = { name: string; handle: string }
