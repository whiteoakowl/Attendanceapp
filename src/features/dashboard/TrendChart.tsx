import { useState } from 'react'
import { cn } from '@/lib/cn'
import { formatDay } from '../attendance/status'

export interface TrendDay { day: string; present: number; late: number; absent: number }
const SERIES = [
  { key: 'present', label: 'Present', fill: 'fill-present-ink', dot: 'bg-present-ink' },
  { key: 'late', label: 'Late', fill: 'fill-late-ink', dot: 'bg-late-ink' },
  { key: 'absent', label: 'Absent', fill: 'fill-absent-ink', dot: 'bg-absent-ink' },
] as const

/** 14-day stacked bar chart (present / late / absent) with a per-bar hover tooltip and a table view. */
export function TrendChart({ data }: { data: TrendDay[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const W = 560, H = 140, pad = { l: 28, r: 4, t: 8, b: 18 }
  const max = Math.max(1, ...data.map((d) => d.present + d.late + d.absent))
  const step = max <= 10 ? 1 : max <= 50 ? 5 : max <= 200 ? 10 : 50
  const nice = Math.max(2, Math.ceil(max / (2 * step)) * 2 * step)
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b
  const bw = Math.min(28, (iw / Math.max(1, data.length)) * 0.6)
  const y = (v: number) => (v / nice) * ih
  const h = hover != null ? data[hover] : null

  return (
    <div>
      <div className="mb-1 flex items-center gap-3 text-xs text-muted">
        {SERIES.map((s) => <span key={s.key} className="flex items-center gap-1"><span className={cn('size-2 rounded-sm', s.dot)} />{s.label}</span>)}
        <button className="ml-auto underline-offset-2 hover:underline" onClick={() => setTable((t) => !t)}>{table ? 'Chart view' : 'Table view'}</button>
      </div>
      {table ? (
        <div className="max-h-40 overflow-auto text-xs">
          <table className="w-full tabular-nums"><thead className="text-muted"><tr><th className="text-left font-medium">Day</th>{SERIES.map((s) => <th key={s.key} className="text-right font-medium">{s.label}</th>)}</tr></thead>
            <tbody>{data.map((d) => <tr key={d.day}><td>{formatDay(d.day)}</td><td className="text-right">{d.present}</td><td className="text-right">{d.late}</td><td className="text-right">{d.absent}</td></tr>)}</tbody></table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full" role="img" aria-label="Attendance over the last 14 days" onMouseLeave={() => setHover(null)}>
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1={pad.l} x2={W - pad.r} y1={pad.t + ih - f * ih} y2={pad.t + ih - f * ih} className="stroke-line" strokeWidth={1} />
                <text x={pad.l - 4} y={pad.t + ih - f * ih + 3} textAnchor="end" className="fill-faint text-[9px]">{Math.round(nice * f)}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = pad.l + (iw / data.length) * (i + 0.5)
              let acc = 0
              const segs = SERIES.map((s) => ({ s, v: d[s.key] })).filter((x) => x.v > 0)
              return (
                <g key={d.day} onMouseEnter={() => setHover(i)}>
                  <rect x={cx - iw / data.length / 2} y={pad.t} width={iw / data.length} height={ih} fill="transparent" />
                  {hover === i && <rect x={cx - bw / 2 - 3} y={pad.t} width={bw + 6} height={ih} className="fill-subtle" rx={3} />}
                  {segs.map(({ s, v }, j) => {
                    const top = j === segs.length - 1
                    const hh = Math.max(1, y(v) - (j > 0 ? 2 : 0))
                    const yy = pad.t + ih - y(acc) - y(v)
                    acc += v
                    return top
                      ? <path key={s.key} className={s.fill} d={`M${cx - bw / 2},${yy + hh} v${-(hh - Math.min(4, hh))} q0,-${Math.min(4, hh)} ${Math.min(4, bw / 2)},-${Math.min(4, hh)} h${bw - 2 * Math.min(4, bw / 2)} q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, hh)} v${hh - Math.min(4, hh)} z`} />
                      : <rect key={s.key} className={s.fill} x={cx - bw / 2} y={yy + (j > 0 ? 0 : 0)} width={bw} height={hh} />
                  })}
                  {(i % 2 === data.length % 2 || data.length <= 7) && <text x={cx} y={H - 4} textAnchor="middle" className="fill-faint text-[9px]">{formatDay(d.day, { month: 'numeric', day: 'numeric' })}</text>}
                </g>
              )
            })}
          </svg>
          {h && hover != null && (
            <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-control border border-line bg-surface px-2 py-1 text-xs shadow-pop"
              style={{ left: `${((pad.l + (iw / data.length) * (hover + 0.5)) / W) * 100}%` }}>
              <div className="font-medium">{formatDay(h.day)}</div>
              {SERIES.map((s) => <div key={s.key} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-sm', s.dot)} />{s.label}<span className="ml-auto pl-3 tabular-nums">{h[s.key]}</span></div>)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
