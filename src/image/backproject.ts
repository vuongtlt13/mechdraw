import type { z } from 'zod'
import type { analysisSchema } from './schema'
import type { Prism } from '../geometry/prism'
import { viewCircles, viewEdges, type Edge2D } from '../geometry/views'
import { calibrate } from './calibrate'
import { isGeometry } from './infer'

type Analysis = z.infer<typeof analysisSchema>

export interface ViewCheck {
  view: 'front' | 'top'
  /** Share of the drawn input length that the model's edges reproduce (0..1). */
  inputCovered: number
  /** Share of the model's edge length that the input drawing contains (0..1). */
  modelCovered: number
  /** Input segments the model does not reproduce, in mm. */
  missing: string[]
  /** Model edges absent from the input, in mm. */
  extra: string[]
  /** Circles in the input vs the model: matched when centre and diameter agree within tolerance. */
  circles: { input: number; model: number; matched: number }
}

function segmentsOf(analysis: Analysis, w: number, h: number, box: { left: number; top: number; right: number; bottom: number }, scale: number, flipZ: boolean): Edge2D[] {
  const m = 0.02 * h
  return analysis.entities.filter(e => e.type === 'line' && isGeometry(e.style)
    && [e.start, e.end].every(p => p.x * w >= box.left - m && p.x * w <= box.right + m && p.y * h >= box.top - m && p.y * h <= box.bottom + m))
    .map(e => {
      const c = (p: { x: number; y: number }): [number, number] => [(p.x * w - box.left) / scale, flipZ ? (box.bottom - p.y * h) / scale : (p.y * h - box.top) / scale]
      return { a: c(e.start), b: c(e.end), kind: e.style === 'hidden' ? 'hidden' as const : 'visible' as const }
    })
}

const length = (e: Edge2D) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])
function distance(p: [number, number], e: Edge2D) {
  const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], l2 = dx * dx + dy * dy
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - e.a[0]) * dx + (p[1] - e.a[1]) * dy) / l2))
  return Math.hypot(p[0] - (e.a[0] + t * dx), p[1] - (e.a[1] + t * dy))
}
/** Fraction of `of`'s length lying within `tol` mm of some edge in `against`. */
function coverage(of: Edge2D[], against: Edge2D[], tol: number): { ratio: number; uncovered: Edge2D[] } {
  let total = 0, hit = 0; const uncovered: Edge2D[] = []
  for (const e of of) {
    const n = Math.max(2, Math.ceil(length(e) / 0.5)); let miss = 0
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, p: [number, number] = [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t]
      if (against.some(g => distance(p, g) <= tol)) hit++; else miss++
    }
    total += n
    if (miss / n > 0.5) uncovered.push(e)
  }
  return { ratio: total ? hit / total : 1, uncovered }
}
const fmt = (e: Edge2D) => `(${e.a[0].toFixed(1)}, ${e.a[1].toFixed(1)}) → (${e.b[0].toFixed(1)}, ${e.b[1].toFixed(1)})`

/**
 * Projects the solid back onto the front and top views and compares each with the drawn input.
 * The comparison ignores line style: hidden lines drawn as solid are still the same edge.
 */
export function backProject(solid: Prism, analysis: Analysis, w: number, h: number, tolMm = 2): ViewCheck[] {
  const cal = calibrate(analysis, w, h)
  const [front, top] = cal.views
  if (!cal.scale || front?.name !== 'front' || top?.name !== 'top') return []
  const checks: ViewCheck[] = []
  for (const [name, view, flip] of [['front', front, true], ['top', top, false]] as const) {
    const input = segmentsOf(analysis, w, h, view.bboxPx, cal.scale, flip)
    const model = viewEdges(solid, name).filter(e => e.kind !== 'center')
    const a = coverage(input, model, tolMm), b = coverage(model, input, tolMm)
    const drawn = analysis.entities.filter(e => e.type === 'ellipse').flatMap(e => {
      const cx = (e.start.x + e.end.x) / 2 * w, cy = (e.start.y + e.end.y) / 2 * h
      const inside = cx >= view.bboxPx.left && cx <= view.bboxPx.right && cy >= view.bboxPx.top && cy <= view.bboxPx.bottom
      return inside ? [{ cx: (cx - view.bboxPx.left) / cal.scale!, cy: (cy - view.bboxPx.top) / cal.scale!, d: (Math.abs(e.end.x - e.start.x) * w + Math.abs(e.end.y - e.start.y) * h) / 2 / cal.scale! }] : []
    })
    const modelCircles = viewCircles(solid, name)
    const matched = drawn.filter(c => modelCircles.some(m => Math.hypot(m.cx - c.cx, m.cy - c.cy) <= tolMm && Math.abs(m.d - c.d) <= tolMm)).length
    checks.push({ view: name, inputCovered: a.ratio, modelCovered: b.ratio, missing: a.uncovered.map(fmt), extra: b.uncovered.map(fmt), circles: { input: drawn.length, model: modelCircles.length, matched } })
  }
  return checks
}
