import { ISO_DIR, type Axis, type P2, type P3 } from './iso'

export interface VertexConstraint { from: number; to: number; axis: Axis; value: number }
export interface AxisConstraint { from: number; to: number; axis: Axis }
export interface VertexSolution { points: P3[]; maxPixelError: number; maxDimensionError: number }

/**
 * Recover 3D vertices from their isometric positions and explicit coordinate constraints. The first vertex fixes
 * the arbitrary translation. The projection has a null direction, so callers must provide enough constraints;
 * an underdetermined or inconsistent system is rejected rather than completed with an invented solid.
 */
export function solveVertices(points: readonly P2[], scale: number, dimensions: readonly VertexConstraint[], equalities: readonly AxisConstraint[], tolerancePx = 4, toleranceMm = 1): VertexSolution | null {
  if (points.length < 2 || points.length > 100 || !Number.isFinite(scale) || scale <= 0) return null
  const n = points.length * 3, rows: { terms: [number, number][]; target: number }[] = []
  const axisIndex = (a: Axis) => a === 'x' ? 0 : a === 'y' ? 1 : 2
  for (let i = 1; i < points.length; i++) {
    for (let coord = 0; coord < 2; coord++) {
      const terms: [number, number][] = []
      for (const [j, axis] of (['x', 'y', 'z'] as const).entries()) {
        terms.push([3 * i + j, ISO_DIR[axis][coord]!], [j, -ISO_DIR[axis][coord]!])
      }
      rows.push({ terms, target: (points[i]![coord]! - points[0]![coord]!) / scale })
    }
  }
  // Translation is free: use vertex 0 as origin.
  for (let i = 0; i < 3; i++) rows.push({ terms: [[i, 1]], target: 0 })
  const valid = (v: { from: number; to: number; axis: Axis }) => Number.isInteger(v.from) && Number.isInteger(v.to) && v.from >= 0 && v.to >= 0 && v.from < points.length && v.to < points.length
  for (const c of dimensions) {
    if (!valid(c) || !Number.isFinite(c.value)) return null
    const a = axisIndex(c.axis)
    rows.push({ terms: [[c.to * 3 + a, 1], [c.from * 3 + a, -1]], target: c.value })
  }
  for (const c of equalities) {
    if (!valid(c)) return null
    const a = axisIndex(c.axis)
    rows.push({ terms: [[c.to * 3 + a, 1], [c.from * 3 + a, -1]], target: 0 })
  }
  const matrix: Float64Array[] = Array.from({ length: n }, () => new Float64Array(n + 1))
  for (const row of rows) for (const [i, x] of row.terms) {
    matrix[i]![n] = matrix[i]![n]! + x * row.target
    for (const [j, y] of row.terms) matrix[i]![j] = matrix[i]![j]! + x * y
  }
  for (let i = 0; i < n; i++) {
    let pivot = i
    for (let j = i + 1; j < n; j++) if (Math.abs(matrix[j]![i]!) > Math.abs(matrix[pivot]![i]!)) pivot = j
    if (Math.abs(matrix[pivot]![i]!) < 1e-9) return null
    ;[matrix[i], matrix[pivot]] = [matrix[pivot]!, matrix[i]!]
    const divisor = matrix[i]![i]!
    for (let k = i; k <= n; k++) matrix[i]![k] = matrix[i]![k]! / divisor
    for (let j = 0; j < n; j++) if (j !== i) {
      const factor = matrix[j]![i]!
      for (let k = i; k <= n; k++) matrix[j]![k] = matrix[j]![k]! - factor * matrix[i]![k]!
    }
  }
  const result: P3[] = points.map((_, i) => [matrix[3 * i]![n]!, matrix[3 * i + 1]![n]!, matrix[3 * i + 2]![n]!])
  let maxPixelError = 0
  for (let i = 1; i < points.length; i++) {
    const p = result[i]!, o = result[0]!
    const dx = (p[0] - o[0]) * ISO_DIR.x[0] + (p[1] - o[1]) * ISO_DIR.y[0]
    const dy = (p[0] - o[0]) * ISO_DIR.x[1] + (p[1] - o[1]) * ISO_DIR.y[1] + (p[2] - o[2]) * ISO_DIR.z[1]
    maxPixelError = Math.max(maxPixelError, Math.hypot(dx * scale - (points[i]![0] - points[0]![0]), dy * scale - (points[i]![1] - points[0]![1])))
  }
  let maxDimensionError = 0
  for (const c of dimensions) maxDimensionError = Math.max(maxDimensionError, Math.abs(result[c.to]![axisIndex(c.axis)] - result[c.from]![axisIndex(c.axis)] - c.value))
  for (const c of equalities) maxDimensionError = Math.max(maxDimensionError, Math.abs(result[c.to]![axisIndex(c.axis)] - result[c.from]![axisIndex(c.axis)]))
  return maxPixelError <= tolerancePx && maxDimensionError <= toleranceMm ? { points: result, maxPixelError, maxDimensionError } : null
}
