import type { z } from 'zod'
import type { analysisSchema } from './schema'

type Analysis = z.infer<typeof analysisSchema>
type Entity = Analysis['entities'][number]

/** 8-bit luminance image, row-major. */
export interface GrayImage { width: number; height: number; data: ArrayLike<number> }

export interface SnapReport {
  /** Axis-aligned lines moved onto a stroke found in the image. */
  snapped: number
  /** Axis-aligned lines with no matching stroke nearby; left unchanged. */
  notFound: number
  /** Diagonal lines and ellipses; not handled. */
  skipped: number
  meanShift: number
  maxShift: number
}

export function grayFromRGBA(rgba: ArrayLike<number>, width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++) {
    const a = (rgba[i * 4 + 3] ?? 255) / 255
    const lum = 0.299 * (rgba[i * 4] ?? 0) + 0.587 * (rgba[i * 4 + 1] ?? 0) + 0.114 * (rgba[i * 4 + 2] ?? 0)
    data[i] = Math.round(lum * a + 255 * (1 - a))
  }
  return { width, height, data }
}

/** Lines tilted more than this are treated as diagonal and left alone. */
const MAX_TILT = Math.tan(4 * Math.PI / 180)
const MIN_LENGTH = 12
const MIN_COVERAGE = 0.6

const threshold = (style: Entity['style']) => style === 'visible' ? 130 : 190

interface Snapped {
  index: number
  horizontal: boolean
  across: number
  lo: number
  hi: number
  startIsLo: boolean
  shift: number
}

function isDark(g: GrayImage, x: number, y: number, thr: number): boolean {
  if (x < 0 || y < 0 || x >= g.width || y >= g.height) return false
  return (g.data[y * g.width + x] ?? 255) < thr
}

function snapLine(entity: Entity, index: number, g: GrayImage, radius: number): Snapped | 'skip' | 'missing' {
  if (entity.type !== 'line') return 'skip'
  const x1 = entity.start.x * g.width, y1 = entity.start.y * g.height
  const x2 = entity.end.x * g.width, y2 = entity.end.y * g.height
  const dx = x2 - x1, dy = y2 - y1
  if (Math.hypot(dx, dy) < MIN_LENGTH) return 'skip'
  let horizontal: boolean
  if (Math.abs(dy) <= Math.abs(dx) * MAX_TILT) horizontal = true
  else if (Math.abs(dx) <= Math.abs(dy) * MAX_TILT) horizontal = false
  else return 'skip'

  const a1 = horizontal ? x1 : y1, a2 = horizontal ? x2 : y2
  const mean = horizontal ? (y1 + y2) / 2 : (x1 + x2) / 2
  const lo = Math.min(a1, a2), hi = Math.max(a1, a2)
  const thr = threshold(entity.style)
  const dark = (along: number, across: number) => horizontal ? isDark(g, along, across, thr) : isDark(g, across, along, thr)

  // Ignore the ends when scoring: they are where estimates are least reliable.
  const inset = Math.min((hi - lo) * 0.15, 20)
  const from = Math.floor(lo + inset), to = Math.ceil(hi - inset)
  const samples = Math.max(1, to - from + 1)
  const base = Math.floor(mean)
  const cov = new Map<number, number>()
  for (let r = base - radius; r <= base + radius; r++) {
    let hits = 0
    for (let a = from; a <= to; a++) if (dark(a, r)) hits++
    cov.set(r, hits / samples)
  }

  let peak = base, best = -Infinity
  for (const [r, c] of cov) {
    const score = c - 0.004 * Math.abs(r - base)
    if (score > best) { best = score; peak = r }
  }
  const peakCov = cov.get(peak) ?? 0
  if (peakCov < MIN_COVERAGE) return 'missing'

  // Centre of the stroke: weighted by coverage over the contiguous band around the peak.
  let bandLo = peak, bandHi = peak
  while ((cov.get(bandLo - 1) ?? 0) >= peakCov * 0.5) bandLo--
  while ((cov.get(bandHi + 1) ?? 0) >= peakCov * 0.5) bandHi++
  let weight = 0, moment = 0
  for (let r = bandLo; r <= bandHi; r++) { const c = cov.get(r) ?? 0; weight += c; moment += c * r }
  const across = moment / weight + 0.5

  // Trim or extend solid lines to where the stroke actually ends.
  let newLo = lo, newHi = hi
  if (entity.style === 'visible' || entity.style === 'dimension') {
    const start = Math.max(0, Math.floor(lo - radius)), end = Math.min((horizontal ? g.width : g.height) - 1, Math.ceil(hi + radius))
    const colDark: boolean[] = []
    for (let a = start; a <= end; a++) {
      let any = false
      for (let r = bandLo; r <= bandHi && !any; r++) any = dark(a, r)
      colDark.push(any)
    }
    const runs: { s: number; e: number }[] = []
    let current: { s: number; e: number } | undefined
    for (let i = 0; i < colDark.length; i++) {
      if (!colDark[i]) continue
      if (current && i - current.e <= 3) current.e = i
      else { current = { s: i, e: i }; runs.push(current) }
    }
    let bestRun: { s: number; e: number } | undefined, bestOverlap = 0
    for (const run of runs) {
      const overlap = Math.min(run.e + start + 1, hi) - Math.max(run.s + start, lo)
      if (overlap > bestOverlap) { bestOverlap = overlap; bestRun = run }
    }
    if (bestRun) {
      const runLo = bestRun.s + start, runHi = bestRun.e + start + 1
      const maxExtend = radius / 2
      if (runLo - lo > -maxExtend && Math.abs(runLo - lo) <= radius) newLo = runLo
      if (runHi - hi < maxExtend && Math.abs(runHi - hi) <= radius) newHi = runHi
    }
  }
  return { index, horizontal, across, lo: newLo, hi: newHi, startIsLo: a1 <= a2, shift: Math.abs(across - mean) }
}

/**
 * Moves axis-aligned lines onto the nearest real stroke in the image.
 * Diagonal lines, ellipses and lines with no stroke nearby are returned unchanged.
 */
export function snapToPixels(analysis: Analysis, g: GrayImage): { analysis: Analysis; report: SnapReport } {
  const radius = Math.max(6, Math.round(Math.max(g.width, g.height) * 0.03))
  const snapped: Snapped[] = []
  let notFound = 0, skipped = 0
  analysis.entities.forEach((entity, index) => {
    const result = snapLine(entity, index, g, radius)
    if (result === 'skip') skipped++
    else if (result === 'missing') notFound++
    else snapped.push(result)
  })

  // Make corners meet: pull each end onto a nearby perpendicular snapped line.
  const tolerance = Math.max(3, radius / 2)
  const adjusted = snapped.map(line => ({ ...line }))
  for (const line of adjusted) {
    for (const end of ['lo', 'hi'] as const) {
      const value = line[end]
      let nearest: Snapped | undefined, distance = tolerance + 1
      for (const other of snapped) {
        if (other.horizontal === line.horizontal) continue
        const d = Math.abs(other.across - value)
        if (d <= tolerance && d < distance && line.across >= other.lo - tolerance && line.across <= other.hi + tolerance) { nearest = other; distance = d }
      }
      if (nearest) {
        const candidate = nearest.across
        if (end === 'lo' ? candidate < line.hi - 1 : candidate > line.lo + 1) line[end] = candidate
      }
    }
  }

  const entities = analysis.entities.slice()
  for (const line of adjusted) {
    const entity = entities[line.index]
    if (!entity) continue
    const point = (along: number) => horizontalPoint(line.horizontal, along, line.across, g)
    const first = point(line.startIsLo ? line.lo : line.hi)
    const second = point(line.startIsLo ? line.hi : line.lo)
    const moved: Entity = { ...entity, start: first, end: second }
    // Arrows stored as a fraction of the line must stay on the same spot when the line is trimmed or extended.
    const keep = (at: number) => {
      const wx = (entity.start.x + (entity.end.x - entity.start.x) * at) * g.width
      const wy = (entity.start.y + (entity.end.y - entity.start.y) * at) * g.height
      const sx = first.x * g.width, sy = first.y * g.height
      const ex = (second.x - first.x) * g.width, ey = (second.y - first.y) * g.height
      const len2 = ex * ex + ey * ey
      return len2 === 0 ? at : Math.min(1, Math.max(0, ((wx - sx) * ex + (wy - sy) * ey) / len2))
    }
    if (entity.midArrows) moved.midArrows = entity.midArrows.map(arrow => ({ ...arrow, at: keep(arrow.at) }))
    if (entity.arrowAt !== undefined) moved.arrowAt = keep(entity.arrowAt)
    entities[line.index] = moved
  }
  const shifts = snapped.map(line => line.shift)
  return {
    analysis: { ...analysis, entities },
    report: {
      snapped: snapped.length, notFound, skipped,
      meanShift: shifts.length ? shifts.reduce((a, b) => a + b, 0) / shifts.length : 0,
      maxShift: shifts.length ? Math.max(...shifts) : 0,
    },
  }
}

function horizontalPoint(horizontal: boolean, along: number, across: number, g: GrayImage) {
  const x = horizontal ? along : across, y = horizontal ? across : along
  return { x: Math.min(1, Math.max(0, x / g.width)), y: Math.min(1, Math.max(0, y / g.height)) }
}
