import type { z } from 'zod'
import type { analysisSchema } from './schema'
import { parseDimensionText } from './calibrate'
import { classifyEdge, type Axis, type P2 } from '../geometry/iso'

type Analysis = z.infer<typeof analysisSchema>
type Entity = Analysis['entities'][number]

/** A tentative measurement tied to two explicit geometry vertices via extension lines. Indices refer to input JSON. */
export interface DimensionLink {
  labelIndex: number
  dimensionIndex: number
  value: number
  axis: Axis
  extensionIndices: [number, number]
  /** Each vertex identifies the source object edge and which endpoint of that edge was matched. */
  vertices: [{ entityIndex: number; endpoint: 'start' | 'end' }, { entityIndex: number; endpoint: 'start' | 'end' }]
  /** Lower is better; pixel distances are retained for review, never silently treated as exact. */
  residualPx: number
}
export interface DimensionLinks { links: DimensionLink[]; unresolved: { labelIndex: number; reason: string }[] }

const distance = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1])
const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1]
const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]]
const point = (p: Entity['start'], w: number, h: number): P2 => [p.x * w, p.y * h]
const geometry = (e: Entity) => e.type === 'line' && (e.style === 'visible' || e.style === 'hidden' || e.style === 'unknown')
const tips = (e: Entity): number[] => [
  ...(e.arrows === 'start' || e.arrows === 'both' ? [0] : []),
  ...(e.arrows === 'end' || e.arrows === 'both' ? [1] : []),
  ...(e.midArrows?.map(a => a.at) ?? (e.arrowAt === undefined ? [] : [e.arrowAt])),
].sort((a, b) => a - b)

/**
 * Links each dimension tip to a dimension-style extension line, then to a geometry endpoint. The dimension line
 * and extensions may overrun their intersections. Parallel extensions and distinct object endpoints are required;
 * an ambiguous endpoint or multiple plausible extension pairs is reported, not guessed.
 */
export function linkIsoDimensions(analysis: Analysis, w: number, h: number, tolerance = Math.max(w, h) * 0.015): DimensionLinks {
  const links: DimensionLink[] = [], unresolved: DimensionLinks['unresolved'] = []
  if (!(w > 0 && h > 0 && tolerance > 0)) throw new RangeError('Kích thước ảnh và sai số phải dương.')
  const candidates = analysis.entities.flatMap((e, index) => e.type === 'line' && e.style === 'dimension' && !tips(e).length ? [{ e, index }] : [])
  const vertices = analysis.entities.flatMap((e, entityIndex) => geometry(e) ? ([{ entityIndex, endpoint: 'start' as const, p: point(e.start, w, h) }, { entityIndex, endpoint: 'end' as const, p: point(e.end, w, h) }]) : [])
  for (const [labelIndex, label] of analysis.labels.entries()) {
    const parsed = parseDimensionText(label.text)
    if (!parsed || parsed.kind !== 'linear') continue
    const dimensionIndex = label.dimensionIndex
    const line = dimensionIndex === undefined ? undefined : analysis.entities[dimensionIndex]
    if (dimensionIndex === undefined || !line || line.type !== 'line' || line.style !== 'dimension') { unresolved.push({ labelIndex, reason: 'Chưa có đường kích thước.' }); continue }
    const axis = classifyEdge(point(line.start, w, h), point(line.end, w, h), 8)?.axis
    const ts = tips(line)
    if (!axis || ts.length !== 2 || ts[1]! - ts[0]! < 0.001) { unresolved.push({ labelIndex, reason: 'Hướng trục hoặc hai mũi tên chưa xác định.' }); continue }
    const a = point(line.start, w, h), b = point(line.end, w, h)
    const arrow = ts.map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as P2)
    type Match = { extension: number; vertex: typeof vertices[number]; direction: P2; error: number }
    const match = (tip: P2): Match[] => {
      const out: Match[] = []
      for (const { e, index } of candidates) {
        if (index === dimensionIndex) continue
        const p = point(e.start, w, h), q = point(e.end, w, h), d = sub(q, p), len = Math.hypot(...d)
        if (len < tolerance) continue
        const u: P2 = [d[0] / len, d[1] / len]
        const along = dot(sub(tip, p), u), perp = Math.abs(u[0] * (tip[1] - p[1]) - u[1] * (tip[0] - p[0]))
        if (perp > tolerance || along < -tolerance || along > len + tolerance) continue
        // A dimension line that is almost parallel to the extension cannot identify a unique intersection.
        const dim = sub(b, a), dimLen = Math.hypot(...dim)
        if (Math.abs((u[0] * dim[1] - u[1] * dim[0]) / dimLen) < 0.25) continue
        for (const v of vertices) {
          const da = distance(v.p, p), db = distance(v.p, q), near = Math.min(da, db)
          if (near <= tolerance) out.push({ extension: index, vertex: v, direction: u, error: perp + near })
        }
      }
      return out
    }
    const left = match(arrow[0]!), right = match(arrow[1]!)
    const pairs = left.flatMap(l => right.flatMap(r => {
      if (l.extension === r.extension || distance(l.vertex.p, r.vertex.p) < tolerance) return []
      if (Math.abs(l.direction[0] * r.direction[1] - l.direction[1] * r.direction[0]) > 0.25) return []
      return [{ l, r, error: l.error + r.error }]
    })).sort((x, y) => x.error - y.error)
    const best = pairs[0]
    if (!best) { unresolved.push({ labelIndex, reason: 'Chưa tìm được hai đường gióng và hai đầu mút vật thể phù hợp.' }); continue }
    // Equivalent vertices at shared corners do not count as ambiguity; different physical endpoints do.
    const ambiguous = pairs.some(p => p.error <= best.error + tolerance * 0.25 && (distance(p.l.vertex.p, best.l.vertex.p) > tolerance || distance(p.r.vertex.p, best.r.vertex.p) > tolerance))
    if (ambiguous) { unresolved.push({ labelIndex, reason: 'Có nhiều cặp đường gióng phù hợp, chưa chọn chắc chắn.' }); continue }
    const ref = (v: Match['vertex']) => ({ entityIndex: v.entityIndex, endpoint: v.endpoint })
    links.push({ labelIndex, dimensionIndex, value: parsed.value, axis, extensionIndices: [best.l.extension, best.r.extension], vertices: [ref(best.l.vertex), ref(best.r.vertex)], residualPx: best.error })
  }
  return { links, unresolved }
}
