import type { z } from 'zod'
import type { analysisSchema } from './schema'

type Analysis = z.infer<typeof analysisSchema>
type Point = [number, number]

export interface IsoCircleCandidate {
  /** Centre in image pixels. */
  center: Point
  /** Diameter estimated from the arc, in mm. */
  diameter: number
  /** RMS deviation in image-equivalent pixels after undoing isometric foreshortening. */
  residual: number
  /** Indices of the line segments used; these remain editable in the original analysis. */
  entityIndices: number[]
}

/** Solve a 3x3 linear system by Gaussian elimination, rejecting singular fits. */
function solve(a: number[][], b: number[]): number[] | null {
  const m = a.map((row, i) => [...row, b[i]!])
  for (let i = 0; i < 3; i++) {
    let pivot = i
    for (let j = i + 1; j < 3; j++) if (Math.abs(m[j]![i]!) > Math.abs(m[pivot]![i]!)) pivot = j
    if (Math.abs(m[pivot]![i]!) < 1e-9) return null
    ;[m[i], m[pivot]] = [m[pivot]!, m[i]!]
    const d = m[i]![i]!
    for (let k = i; k < 4; k++) m[i]![k] = m[i]![k]! / d
    for (let j = 0; j < 3; j++) if (j !== i) {
      const f = m[j]![i]!
      for (let k = i; k < 4; k++) m[j]![k] = m[j]![k]! - f * m[i]![k]!
    }
  }
  return m.map(row => row[3]!)
}

/** Fit a circle after undoing the projection of a horizontal circle: ellipse axes sqrt(3/2), sqrt(1/2). */
function fit(points: Point[], scale: number): Omit<IsoCircleCandidate, 'entityIndices'> | null {
  const sx = Math.sqrt(1.5), sy = Math.sqrt(0.5)
  // Translate first to keep normal equations well conditioned for large images.
  const ox = points[0]![0], oy = points[0]![1]
  const q = points.map(([x, y]) => [(x - ox) / sx, (y - oy) / sy] as Point)
  const matrix = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rhs = [0, 0, 0]
  for (const [x, y] of q) {
    const row = [x, y, 1], target = -(x * x + y * y)
    for (let i = 0; i < 3; i++) { rhs[i] = rhs[i]! + row[i]! * target; for (let j = 0; j < 3; j++) matrix[i]![j] = matrix[i]![j]! + row[i]! * row[j]! }
  }
  const solution = solve(matrix, rhs)
  if (!solution) return null
  const [a, b, c] = solution as [number, number, number], cx = -a / 2, cy = -b / 2
  const radius2 = cx * cx + cy * cy - c
  if (radius2 <= 0) return null
  const radius = Math.sqrt(radius2)
  const residual = Math.sqrt(q.reduce((sum, [x, y]) => sum + (Math.hypot(x - cx, y - cy) - radius) ** 2, 0) / q.length)
  return { center: [ox + cx * sx, oy + cy * sy], diameter: 2 * radius / scale, residual }
}

/**
 * Find a polygonal approximation to a horizontal circular arc, as requested by ISO_TASK_PROMPT. The supported
 * representation is consecutive, ordered visible line entities. We require a printed diameter, a substantial arc,
 * an approximately matching diameter and a small residual. A result is evidence, not proof of a hole or its depth.
 */
export function detectTopCircle(analysis: Analysis, width: number, height: number, scale: number): IsoCircleCandidate | null {
  if (!(width > 0 && height > 0 && scale > 0 && Number.isFinite(scale))) return null
  const labels = analysis.labels.flatMap(l => {
    const m = /^\s*[Ø⌀øφΦ]\s*(\d+(?:[.,]\d+)?)\s*$/.exec(l.text)
    return m ? [Number(m[1]!.replace(',', '.'))] : []
  }).filter(v => v > 0)
  if (labels.length !== 1) return null
  const diameter = labels[0]!, joinTolerance = Math.max(2, Math.max(width, height) * 0.006)
  let best: IsoCircleCandidate | null = null
  const entities = analysis.entities
  for (let start = 0; start < entities.length; start++) {
    const first = entities[start]!
    if (first.type !== 'line' || first.style !== 'visible') continue
    const p = (pt: { x: number; y: number }): Point => [pt.x * width, pt.y * height]
    const points: Point[] = [p(first.start), p(first.end)]
    const indices = [start]
    for (let end = start + 1; end < Math.min(entities.length, start + 40); end++) {
      const e = entities[end]!
      if (e.type !== 'line' || e.style !== 'visible') break
      const a = p(e.start), b = p(e.end), prev = points[points.length - 1]!
      if (Math.hypot(prev[0] - a[0], prev[1] - a[1]) > joinTolerance) break
      points.push(b); indices.push(end)
      if (indices.length < 8) continue
      const candidate = fit(points, scale)
      if (!candidate || Math.abs(candidate.diameter / diameter - 1) > 0.15 || candidate.residual > Math.max(1.5, scale * 0.4)) continue
      // Require substantial coverage in the deprojected circle, not a short almost-straight line.
      const angles = points.map(([x, y]) => Math.atan2((y - candidate.center[1]) / Math.sqrt(0.5), (x - candidate.center[0]) / Math.sqrt(1.5)))
      let sweep = 0
      for (let i = 1; i < angles.length; i++) sweep += Math.atan2(Math.sin(angles[i]! - angles[i - 1]!), Math.cos(angles[i]! - angles[i - 1]!))
      if (Math.abs(sweep) < Math.PI / 2 || Math.abs(sweep) > Math.PI * 2.1) continue
      if (!best || indices.length > best.entityIndices.length || (indices.length === best.entityIndices.length && candidate.residual < best.residual)) best = { ...candidate, entityIndices: [...indices] }
    }
  }
  return best
}
