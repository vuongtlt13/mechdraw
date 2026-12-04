import type { z } from 'zod'
import type { analysisSchema } from './schema'

type Analysis = z.infer<typeof analysisSchema>
type Entity = Analysis['entities'][number]

export interface ParsedDimension { kind: 'linear' | 'diameter'; value: number }

/** "70" -> linear 70; "Ø14" -> diameter 14. Anything else (tolerances, notes) is not handled. */
export function parseDimensionText(text: string): ParsedDimension | null {
  const m = /^\s*([Ø⌀øφΦ])?\s*(\d+(?:[.,]\d+)?)\s*$/.exec(text)
  if (!m?.[2]) return null
  const value = Number(m[2].replace(',', '.'))
  return value > 0 ? { kind: m[1] ? 'diameter' : 'linear', value } : null
}

function segmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

const hasArrow = (e: Entity) => (e.arrows !== undefined && e.arrows !== 'none') || (e.midArrows?.length ?? 0) > 0 || e.arrowAt !== undefined

/**
 * Links each unlinked label to the nearest dimension line that carries arrows
 * (extension lines have none), each line at most once. Existing links are kept.
 * This is a guess: check it with calibrate()'s scale consistency.
 */
export function autoLinkLabels(analysis: Analysis, width: number, height: number): { analysis: Analysis; linked: number; unlinked: number[] } {
  const maxDistance = 0.08 * Math.max(width, height)
  const used = new Set(analysis.labels.flatMap(l => l.dimensionIndex === undefined ? [] : [l.dimensionIndex]))
  const pairs: { label: number; line: number; distance: number }[] = []
  analysis.labels.forEach((label, li) => {
    if (label.dimensionIndex !== undefined || !parseDimensionText(label.text)) return
    analysis.entities.forEach((e, ei) => {
      if (e.type !== 'line' || e.style !== 'dimension' || !hasArrow(e) || used.has(ei)) return
      const d = segmentDistance(label.position.x * width, label.position.y * height, e.start.x * width, e.start.y * height, e.end.x * width, e.end.y * height)
      if (d <= maxDistance) pairs.push({ label: li, line: ei, distance: d })
    })
  })
  pairs.sort((a, b) => a.distance - b.distance)
  const chosen = new Map<number, number>(), lines = new Set<number>()
  for (const p of pairs) {
    if (chosen.has(p.label) || lines.has(p.line)) continue
    chosen.set(p.label, p.line); lines.add(p.line)
  }
  const labels = analysis.labels.map((label, i) => chosen.has(i) ? { ...label, dimensionIndex: chosen.get(i)! } : label)
  const unlinked = analysis.labels.flatMap((l, i) => l.dimensionIndex === undefined && !chosen.has(i) ? [i] : [])
  return { analysis: { ...analysis, labels }, linked: chosen.size, unlinked }
}

export interface DimensionMeasure {
  labelIndex: number; text: string; lineIndex: number
  kind: 'linear' | 'diameter'; value: number
  /** Length of the dimension line, or the circle's diameter, in image pixels. */
  measuredPx: number
  /** Pixels per millimetre implied by this dimension. */
  scale: number
  /** Relative difference from the median scale. */
  deviation: number
  flagged: boolean
}

export interface ViewExtent {
  name: 'front' | 'top' | 'unknown'
  bboxPx: { left: number; top: number; right: number; bottom: number }
  widthMm: number | null
  heightMm: number | null
}

export interface Calibration {
  scale: number | null
  dimensions: DimensionMeasure[]
  views: ViewExtent[]
  /** Facts the user stated, as opposed to assumptions made by the program. */
  confirmed: string[]
  assumptions: string[]
  warnings: string[]
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** Splits the drawing into views stacked vertically, by gaps in the object's outline. */
function findViews(analysis: Analysis, width: number, height: number) {
  const geometry = analysis.entities.filter(e => e.type === 'ellipse' || (e.type === 'line' && (e.style === 'visible' || e.style === 'hidden' || e.style === 'unknown')))
  const boxes = geometry.map(e => ({
    left: Math.min(e.start.x, e.end.x) * width, right: Math.max(e.start.x, e.end.x) * width,
    top: Math.min(e.start.y, e.end.y) * height, bottom: Math.max(e.start.y, e.end.y) * height,
  })).sort((a, b) => a.top - b.top)
  const clusters: { left: number; top: number; right: number; bottom: number }[] = []
  for (const box of boxes) {
    const last = clusters[clusters.length - 1]
    if (last && box.top - last.bottom < 0.03 * height) {
      last.left = Math.min(last.left, box.left); last.right = Math.max(last.right, box.right); last.bottom = Math.max(last.bottom, box.bottom)
    } else clusters.push({ ...box })
  }
  return clusters
}

export function calibrate(analysis: Analysis, width: number, height: number): Calibration {
  const confirmed = ['Đơn vị là mm (người dùng xác nhận).']
  const assumptions = ['Hai hình chiếu dùng chung một tỷ lệ.']
  const warnings: string[] = []
  const clusters = findViews(analysis, width, height)

  const rows: Omit<DimensionMeasure, 'scale' | 'deviation' | 'flagged'>[] = []
  analysis.labels.forEach((label, labelIndex) => {
    const parsed = parseDimensionText(label.text)
    if (!parsed) { warnings.push(`Không hiểu số đo "${label.text}"; bỏ qua.`); return }
    if (label.dimensionIndex === undefined) { warnings.push(`Số đo "${label.text}" chưa gắn với đường kích thước; bỏ qua.`); return }
    const line = analysis.entities[label.dimensionIndex]
    if (!line || line.type !== 'line') return
    let measuredPx: number
    if (parsed.kind === 'diameter') {
      const circles = analysis.entities.filter(e => e.type === 'ellipse')
      if (!circles.length) { warnings.push(`"${label.text}" là đường kính nhưng không có hình tròn nào được nhận diện.`); return }
      const lx = label.position.x * width, ly = label.position.y * height
      const near = circles.reduce((best, c) => {
        const d = Math.hypot((c.start.x + c.end.x) / 2 * width - lx, (c.start.y + c.end.y) / 2 * height - ly)
        return d < best.d ? { c, d } : best
      }, { c: circles[0]!, d: Infinity }).c
      measuredPx = (Math.abs(near.end.x - near.start.x) * width + Math.abs(near.end.y - near.start.y) * height) / 2
    } else {
      measuredPx = Math.hypot((line.end.x - line.start.x) * width, (line.end.y - line.start.y) * height)
    }
    rows.push({ labelIndex, text: label.text, lineIndex: label.dimensionIndex, kind: parsed.kind, value: parsed.value, measuredPx })
  })

  const usable = rows.filter(r => r.measuredPx > 0)
  const scale = usable.length ? median(usable.map(r => r.measuredPx / r.value)) : null
  if (usable.length < 2) warnings.push('Cần ít nhất 2 số đo đã gắn với đường để kiểm tra tỷ lệ.')
  const dimensions: DimensionMeasure[] = usable.map(r => {
    const s = r.measuredPx / r.value
    const deviation = scale ? s / scale - 1 : 0
    return { ...r, scale: s, deviation, flagged: Math.abs(deviation) > 0.1 }
  })
  for (const d of dimensions) if (d.flagged) warnings.push(`Số đo "${d.text}" lệch ${(d.deviation * 100).toFixed(0)}% so với tỷ lệ chung; liên kết hoặc tọa độ có thể sai.`)

  let names: ViewExtent['name'][] = clusters.map(() => 'unknown')
  if (clusters.length === 2) {
    names = ['front', 'top']
    assumptions.push('Hình trên là hình chiếu đứng, hình dưới là hình chiếu bằng (phép chiếu góc thứ nhất).')
  } else warnings.push(`Tìm thấy ${clusters.length} hình xếp dọc thay vì 2; chưa gán được tên hình chiếu.`)
  const views: ViewExtent[] = clusters.map((c, i) => ({
    name: names[i] ?? 'unknown', bboxPx: c,
    widthMm: scale ? (c.right - c.left) / scale : null, heightMm: scale ? (c.bottom - c.top) / scale : null,
  }))
  const [front, top] = views
  if (front?.name === 'front' && top?.name === 'top' && front.widthMm && top.widthMm && Math.abs(front.widthMm / top.widthMm - 1) > 0.05) {
    warnings.push(`Bề rộng hai hình chiếu không khớp (${front.widthMm.toFixed(1)} và ${top.widthMm.toFixed(1)} mm); hai hình có thể không thẳng hàng hoặc tỷ lệ khác nhau.`)
  }
  return { scale, dimensions, views, confirmed, assumptions, warnings }
}
