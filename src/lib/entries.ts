import { useState } from 'react'
export type Entry = { clip?: boolean; mark?: boolean; score?: number; body?: string; spoiler?: boolean }
export const entries = {
  read(id: string): Entry {
    try {
      return JSON.parse(localStorage.getItem('animark:' + id) ?? '{}') ?? {}
    } catch {
      return {}
    }
  },
  write(id: string, value: Entry) {
    localStorage.setItem('animark:' + id, JSON.stringify(value))
  },
}
export function useEntry(id: string) {
  const [entry, set] = useState(() => entries.read(id))
  const [error, setError] = useState(false)
  function save(change: Entry) {
    const next = { ...entry, ...change }
    set(next)
    try {
      entries.write(id, next)
      setError(false)
    } catch {
      setError(true)
    }
  }
  return { entry, save, error }
}
