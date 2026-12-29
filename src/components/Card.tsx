import { useState } from 'react'
import { label, type Item } from '../lib/catalog'
import { useEntry } from '../lib/entries'

export function Poster({ work: w }: { work: Item }) {
  const [failed, setFailed] = useState(false)
  const seed = Array.from(w.id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0)
  const hue = [211, 163, 19, 242, 337, 194, 267, 220, 174, 350, 201][seed % 11]
  return (
    <div
      className="poster"
      style={{
        background: `linear-gradient(155deg,hsl(${hue} 25% 27%),hsl(${hue + 18} 24% 47%) 58%,hsl(${hue + 45} 34% 77%))`,
      }}
    >
      {w.poster_url && !failed ? (
        <img loading="lazy" alt={w.title_ja} src={w.poster_url} onError={() => setFailed(true)} />
      ) : (
        <strong aria-hidden="true">{Array.from(w.title_ja)[0]}</strong>
      )}
    </div>
  )
}
export function Actions({
  state: { entry, save, error },
  icons = false,
  title = '',
}: {
  icons?: boolean
  title?: string
  state: ReturnType<typeof useEntry>
}) {
  return (
    <div className="actions">
      <button
        aria-label={icons ? title + ' Clip! 見たい' : undefined}
        aria-pressed={!!entry.clip}
        onClick={() => save({ clip: !entry.clip })}
      >
        {icons ? (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill={entry.clip ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M6 3h12v18l-6-4-6 4Z" />
          </svg>
        ) : (
          'Clip!'
        )}
      </button>
      <button
        aria-label={icons ? title + ' Mark! 視聴済' : undefined}
        aria-pressed={!!entry.mark}
        onClick={() =>
          save({ mark: !entry.mark, status: entry.mark ? 'PLAN_TO_WATCH' : 'COMPLETED' })
        }
      >
        {icons ? (
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <path d="m4 12 5 5L20 6" />
          </svg>
        ) : (
          'Mark!'
        )}
      </button>
      {error && <small role="alert">保存できませんでした</small>}
    </div>
  )
}
export function Score({ work: w }: { work: Item }) {
  if (!w.votes) return null
  return (
    <div className="score">
      <b>★</b> {w.score.toFixed(2)} <small>({w.votes.toLocaleString('ja-JP')})</small>
    </div>
  )
}
export function Card({
  work: w,
  position,
  icons,
  hint,
}: {
  icons?: boolean
  hint?: string
  work: Item
  position?: number
}) {
  const state = useEntry(w.id)
  return (
    <article className="card">
      <a href={'/works/' + encodeURIComponent(w.id)}>
        <Poster work={w} />
        {w.votes > 0 && position && (
          <b className="rank" data-rank={position}>
            {position}
          </b>
        )}
        <div className="caption">
          <h3>{w.title_ja}</h3>
          <small>
            {w.year} ・ {w.studio || label(w.media_type)}
          </small>
          {hint && <small className="hint">{hint}</small>}
          <Score work={w} />
        </div>
      </a>
      <Actions icons={icons} title={w.title_ja} state={state} />
    </article>
  )
}
