import { createContext, useContext, useEffect, useState, useRef } from 'react'
import { updateEntry } from './record'
import type { Entry, Row, Profile } from './record'
export function api<T>(path: string): Promise<T>
export function api(path: string, method: string, data?: unknown): Promise<unknown>
export async function api(path: string, method = 'GET', data?: unknown): Promise<unknown> {
  const r = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!r.ok)
    throw Error(
      ((await r.json().catch(() => null)) as { error?: string } | null)?.error ??
        '通信に失敗しました',
    )
  return r.status === 204 ? undefined : await r.json()
}
export function localRows() {
  const rows: Row[] = []
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith('animark:')) continue
      const row = JSON.parse(localStorage.getItem(key)!)
      if (row && typeof row === 'object') rows.push({ ...row, id: key.slice(8) })
    }
  } catch {
    /* Storage may be blocked */
  }
  return rows
}
export function useAccount() {
  const [user, setUser] = useState<Profile & { provider: string }>()
  const [google, setGoogle] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const busy = useRef(new Set<string>())
  useEffect(() => {
    async function init() {
      const me = await api<{ user: typeof user; google: boolean }>('/me')
      setUser(me.user ?? undefined)
      setGoogle(me.google)
      if (!me.user) setRows(localRows())
      else {
        try {
          setRows(await api<Row[]>('/me/entries'))
        } catch {
          setError('記録を取得できません。再読み込みしてください。')
          return
        }
      }
      setReady(true)
    }
    init().catch(() => {
      setRows(localRows())
      setError('サーバーに接続できません。端末内の記録を表示しています。')
      setUser(undefined)
      setReady(true)
    })
  }, [])
  async function write(id: string, value?: Entry) {
    if (!ready || busy.current.has(id)) return false
    busy.current.add(id)
    try {
      if (user)
        await api('/works/' + encodeURIComponent(id) + '/entry', value ? 'PUT' : 'DELETE', value)
      else if (value) localStorage.setItem('animark:' + id, JSON.stringify(value))
      else localStorage.removeItem('animark:' + id)
      setRows((old) => {
        const others = old.filter((r) => r.id !== id)
        return value ? [{ ...value, id }, ...others] : others
      })
      return true
    } catch (e) {
      setError('保存できませんでした。' + (e instanceof Error ? e.message : ''))
      return false
    } finally {
      busy.current.delete(id)
    }
  }
  return { rows, user, google, dialog, write, ready, error, setError }
}
export const Account = createContext<ReturnType<typeof useAccount> | null>(null)
export function useEntry(id: string) {
  const account = useContext(Account)
  const row = account?.rows.find((r) => r.id === id)
  const { id: workId, ...entry } = row ?? { id }
  const [error, setError] = useState(false)
  async function save(change: Entry) {
    const ok = await account?.write(workId, updateEntry(entry, change))
    setError(!ok)
    return ok
  }
  return { entry, save, error, account }
}
