import type { P3 } from './iso'
import { ISO_DIR } from './iso'
import { traceEdges, type Edge2D, type Plane } from './views'

/**
 * A solid made of axis-parallel boxes, stored as a grid of cells. `xs`, `ys`, `zs` are the increasing lattice
 * coordinates in mm (every edge of the part lies on one of them); cell (i, j, k) spans xs[i]..xs[i+1] and so on.
 * Coordinates follow views.ts: x along the length, y the depth growing toward the viewer, z the height.
 */
export interface CellSolid { xs: number[]; ys: number[]; zs: number[]; occ: boolean[] }

export const cellCounts = (s: CellSolid) => [s.xs.length - 1, s.ys.length - 1, s.zs.length - 1] as const
export const cellIndex = (s: CellSolid, i: number, j: number, k: number) => (i * (s.ys.length - 1) + j) * (s.zs.length - 1) + k
export const extent = (s: CellSolid) => ({ X: s.xs[s.xs.length - 1]! - s.xs[0]!, Y: s.ys[s.ys.length - 1]! - s.ys[0]!, Z: s.zs[s.zs.length - 1]! - s.zs[0]! })

export function fullSolid(xs: number[], ys: number[], zs: number[]): CellSolid {
  return { xs, ys, zs, occ: Array((xs.length - 1) * (ys.length - 1) * (zs.length - 1)).fill(true) }
}

/** Index of the cell span containing v, or -1 outside. A point on the far face belongs to the last cell. */
function span(c: number[], v: number): number {
  if (v < c[0]! || v > c[c.length - 1]!) return -1
  let lo = 0, hi = c.length - 2
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (c[mid]! <= v) lo = mid; else hi = mid - 1 }
  return lo
}

export function contains(s: CellSolid, x: number, y: number, z: number): boolean {
  const i = span(s.xs, x), j = span(s.ys, y), k = span(s.zs, z)
  return i >= 0 && j >= 0 && k >= 0 && s.occ[cellIndex(s, i, j, k)]!
}

const occupied = (s: CellSolid, i: number, j: number, k: number) => {
  const [nx, ny, nz] = cellCounts(s)
  return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && s.occ[cellIndex(s, i, j, k)]!
}

export type AxisName = 'x' | 'y' | 'z'
export interface LatticeEdge { axis: AxisName; /** lattice index of the segment's start on every axis */ at: [number, number, number]; a: P3; b: P3; key: string }

/**
 * The true edges of the solid, one per lattice segment. Around an edge there are four cells; it is an edge when
 * one or three of them are material, or two that touch only along the edge. Two cells side by side form a flat
 * face, and no line is drawn there.
 */
export function trueEdges(s: CellSolid): LatticeEdge[] {
  const out: LatticeEdge[] = []
  const lat = [s.xs, s.ys, s.zs] as const
  const names: AxisName[] = ['x', 'y', 'z']
  for (let a = 0; a < 3; a++) {
    const p = (a + 1) % 3, q = (a + 2) % 3
    for (let ia = 0; ia < lat[a]!.length - 1; ia++) for (let ip = 0; ip < lat[p]!.length; ip++) for (let iq = 0; iq < lat[q]!.length; iq++) {
      const cell = (dp: number, dq: number) => {
        const idx: [number, number, number] = [0, 0, 0]
        idx[a] = ia; idx[p] = ip + dp; idx[q] = iq + dq
        return occupied(s, idx[0], idx[1], idx[2])
      }
      const c00 = cell(-1, -1), c10 = cell(0, -1), c01 = cell(-1, 0), c11 = cell(0, 0)
      const n = +c00 + +c10 + +c01 + +c11
      if (!(n === 1 || n === 3 || (n === 2 && c00 === c11))) continue
      const at: [number, number, number] = [0, 0, 0]
      at[a] = ia; at[p] = ip; at[q] = iq
      const pa: P3 = [0, 0, 0], pb: P3 = [0, 0, 0]
      pa[a] = lat[a]![ia]!; pb[a] = lat[a]![ia + 1]!
      pa[p] = pb[p] = lat[p]![ip]!; pa[q] = pb[q] = lat[q]![iq]!
      out.push({ axis: names[a]!, at, a: pa, b: pb, key: `${names[a]}:${at.join(',')}` })
    }
  }
  return out
}

/** Direction from the part toward the viewer in the isometric view, slightly off the lattice so no ray runs along a face. */
const TOWARD: P3 = [-1 + 0.00031, 1 + 0.00047, 1 - 0.00053]

/** Keys of the true edges that can be seen in the isometric view: no material between the edge and the viewer. */
export function isoVisibleKeys(s: CellSolid): Set<string> {
  const { X, Y, Z } = extent(s)
  const far = (X + Y + Z) / 0.9, step = 0.25
  const visible = new Set<string>()
  for (const e of trueEdges(s)) {
    const m: P3 = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2, (e.a[2] + e.b[2]) / 2]
    let blocked = false
    for (let t = 0.02; t < far && !blocked; t += step) blocked = contains(s, m[0] + TOWARD[0] * t, m[1] + TOWARD[1] * t, m[2] + TOWARD[2] * t)
    if (!blocked) visible.add(e.key)
  }
  return visible
}

/** Page segments (before scaling) of the visible edges, for drawing the part in its isometric view. */
export function isoVisibleSegments(s: CellSolid): LatticeEdge[] {
  const keys = isoVisibleKeys(s)
  return trueEdges(s).filter(e => keys.has(e.key))
}

export { ISO_DIR }

/** Edges of the solid in an orthographic view, with hidden lines, found the same way as for the prism. */
export function cellViewEdges(s: CellSolid, plane: Plane): Edge2D[] {
  const { X, Y, Z } = extent(s)
  return traceEdges((x, y, z) => contains(s, x, y, z), [X, Y, Z], trueEdges(s).map(e => ({ a: e.a, b: e.b })), plane)
}

/** Joins lattice segments that lie on one line and touch, so a long edge is drawn once, without seams at the lattice. */
export function mergeCollinear(edges: LatticeEdge[]): { a: P3; b: P3 }[] {
  const idx = { x: 0, y: 1, z: 2 } as const
  const groups = new Map<string, LatticeEdge[]>()
  for (const e of edges) {
    const k = idx[e.axis], other = e.a.filter((_, i) => i !== k).join(',')
    const key = `${e.axis}|${other}`
    ;(groups.get(key) ?? groups.set(key, []).get(key)!).push(e)
  }
  const out: { a: P3; b: P3 }[] = []
  for (const g of groups.values()) {
    const k = idx[g[0]!.axis]
    const sorted = [...g].sort((p, q) => p.a[k]! - q.a[k]!)
    let cur = { a: [...sorted[0]!.a] as P3, b: [...sorted[0]!.b] as P3 }
    for (const e of sorted.slice(1)) {
      if (e.a[k]! <= cur.b[k]! + 1e-9) cur.b[k] = Math.max(cur.b[k]!, e.b[k]!)
      else { out.push(cur); cur = { a: [...e.a] as P3, b: [...e.b] as P3 } }
    }
    out.push(cur)
  }
  return out
}
