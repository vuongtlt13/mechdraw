import { cellCounts, cellIndex, contains as containsCells, extent, trueEdges, type CellSolid } from './cells'
import { traceEdges, type Circle2D, type Edge2D, type Plane } from './views'

/** A vertical cylindrical through-hole in an axis-aligned cell solid, in millimetres. */
export interface VerticalHole { x: number; y: number; diameter: number }
export interface RoundSolid { base: CellSolid; holes: VerticalHole[] }

/** Material occupancy. The hole is explicitly through the complete height. */
export function containsRound(s: RoundSolid, x: number, y: number, z: number): boolean {
  return containsCells(s.base, x, y, z) && !s.holes.some(h => Math.hypot(x - h.x, y - h.y) < h.diameter / 2)
}

/**
 * Validate a through-hole before projecting it. At this stage only a hole surrounded by material through the
 * entire height is supported. Refuse intersection with any outside face, notch or other hole: the projection
 * of a partially obscured or intersecting circle needs arc clipping, not an unconditional complete circle.
 */
export function validateRoundSolid(s: RoundSolid): string | null {
  const { X, Y, Z } = extent(s.base)
  const [nx, ny, nz] = cellCounts(s.base)
  for (let hIndex = 0; hIndex < s.holes.length; hIndex++) {
    const h = s.holes[hIndex]!, r = h.diameter / 2
    if (![h.x, h.y, h.diameter].every(Number.isFinite) || r <= 0) return 'Lỗ cần tâm hữu hạn và đường kính dương.'
    if (h.x - r <= 0 || h.x + r >= X || h.y - r <= 0 || h.y + r >= Y) return 'Lỗ chạm đường bao; chưa hỗ trợ cắt đường tròn.'
    for (const other of s.holes.slice(0, hIndex)) if (Math.hypot(h.x - other.x, h.y - other.y) <= r + other.diameter / 2) return 'Các lỗ giao nhau; chưa hỗ trợ.'
    // Test every lattice cell overlapped by the disk, not only points on the circumference.
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x = Math.max(s.base.xs[i]!, Math.min(h.x, s.base.xs[i + 1]!))
      const y = Math.max(s.base.ys[j]!, Math.min(h.y, s.base.ys[j + 1]!))
      if (Math.hypot(x - h.x, y - h.y) > r) continue
      for (let k = 0; k < nz; k++) if (!s.base.occ[cellIndex(s.base, i, j, k)]) return 'Lỗ giao phần rỗng hoặc bậc; chưa hỗ trợ cắt cung.'
    }
  }
  if (!(X > 0 && Y > 0 && Z > 0)) return 'Kích thước vật thể không hợp lệ.'
  return null
}

/** Three-view edges for the supported through holes. Throws instead of producing misleading clipped edges. */
export function roundView(s: RoundSolid, plane: Plane): { edges: Edge2D[]; circles: Circle2D[] } {
  const error = validateRoundSolid(s)
  if (error) throw new RangeError(error)
  const { X, Y, Z } = extent(s.base)
  const candidates = trueEdges(s.base).map(e => ({ a: e.a, b: e.b }))
  if (plane !== 'top') for (const h of s.holes) {
    const r = h.diameter / 2
    for (const sign of [-1, 1]) {
      if (plane === 'front') candidates.push({ a: [h.x + sign * r, h.y, 0], b: [h.x + sign * r, h.y, Z] })
      else candidates.push({ a: [h.x, h.y + sign * r, 0], b: [h.x, h.y + sign * r, Z] })
    }
  }
  const edges = traceEdges((x, y, z) => containsRound(s, x, y, z), [X, Y, Z], candidates, plane)
  const ext = 3
  for (const h of s.holes) {
    const r = h.diameter / 2
    if (plane === 'top') {
      edges.push({ a: [h.x - r - ext, h.y], b: [h.x + r + ext, h.y], kind: 'center' }, { a: [h.x, h.y - r - ext], b: [h.x, h.y + r + ext], kind: 'center' })
    } else {
      const center = plane === 'front' ? h.x : h.y
      edges.push({ a: [center, -ext], b: [center, Z + ext], kind: 'center' })
    }
  }
  return { edges, circles: plane === 'top' ? s.holes.map(h => ({ cx: h.x, cy: h.y, d: h.diameter })) : [] }
}
