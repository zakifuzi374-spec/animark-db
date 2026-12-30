import { label } from '../lib/catalog'
export type Filters = Record<string, string>
export function Segments({
  name,
  values,
  value,
  choose,
}: {
  name: string
  values: string[]
  value: string
  choose: (v: string) => void
}) {
  return (
    <div className="segments" role="group" aria-label={name}>
      {values.map((v) => (
        <button key={v} aria-pressed={v === value} onClick={() => choose(v)}>
          {label(v) || 'すべて'}
        </button>
      ))}
    </div>
  )
}
const presets = [
  ['今年', 2026, 2026],
  ['2020年代', 2020, 2026],
  ['2010年代', 2010, 2019],
  ['2000年代', 2000, 2009],
] as const
export function Period({ filters, update }: { filters: Filters; update: (f: Filters) => void }) {
  const low = Number(filters.yearMin || 2000),
    high = Number(filters.yearMax || 2026)
  function range(a: number, b: number) {
    update({ ...filters, tab: '', 年代: '', 放送年: '', yearMin: String(a), yearMax: String(b) })
  }
  const start = ((low - 2000) / 26) * 100,
    end = ((high - 2000) / 26) * 100
  return (
    <div className="period">
      <h3>
        放送年{' '}
        <output>
          {low}年 〜 {high}年
        </output>
      </h3>
      <div className="slider">
        <div>
          <div style={{ left: start + '%', right: 100 - end + '%' }} />
        </div>
        <input
          type="range"
          min="2000"
          max="2026"
          aria-label="開始年"
          value={low}
          onChange={(e) => range(Math.min(high, +e.target.value), high)}
        />
        <input
          type="range"
          min="2000"
          max="2026"
          aria-label="終了年"
          value={high}
          onChange={(e) => range(low, Math.max(low, +e.target.value))}
        />
      </div>
      <div className="presets">
        {presets.map(([name, a, b]) => (
          <button key={name} aria-pressed={low === a && high === b} onClick={() => range(a, b)}>
            {name}
          </button>
        ))}
      </div>
      <h3>
        季節<span className="trim-text">・クール</span>
      </h3>
      <Segments
        name="季節"
        values={['', 'WINTER', 'SPRING', 'SUMMER', 'AUTUMN']}
        value={filters.クール || ''}
        choose={(クール) => update({ ...filters, クール, tab: '' })}
      />
    </div>
  )
}
