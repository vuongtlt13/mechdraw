/*
 * Isometric (vuông góc đều) projection, in the same solid coordinates as views.ts: x along the length, y the
 * depth growing toward the viewer, z the height.
 *
 * The viewer stands on the -x, +y, +z side, so the three visible faces are the top, the front (y max) and the left
 * end (x = 0). On the page (y down) the axes run:
 *     x: up and to the right   (cos30°, -sin30°)
 *     y: down and to the right (cos30°, +sin30°)
 *     z: straight up           (0, -1)
 * Edges of every axis-parallel part keep these three directions, and, with unit scale, a length in mm is a length
 * on the page divided by the same px/mm for all three axes (the isometric coefficient is 1 in TCVN drawings).
 */
export type Axis = 'x' | 'y' | 'z'
export type P2 = [number, number]
export type P3 = [number, number, number]

const C = Math.sqrt(3) / 2
export const ISO_DIR: Record<Axis, P2> = { x: [C, -0.5], y: [C, 0.5], z: [0, -1] }
const AXES: readonly Axis[] = ['x', 'y', 'z']

/** Page position of a solid point; `origin` is where (0,0,0) lands and `scale` is px per mm. */
export function isoProject(p: P3, origin: P2 = [0, 0], scale = 1): P2 {
  return [
    origin[0] + scale * (p[0] * ISO_DIR.x[0] + p[1] * ISO_DIR.y[0]),
    origin[1] + scale * (p[0] * ISO_DIR.x[1] + p[1] * ISO_DIR.y[1] + p[2] * ISO_DIR.z[1]),
  ]
}

export interface AxisEdge { axis: Axis; /** signed length along the axis in page px (positive = along ISO_DIR) */ signed: number; length: number }

/**
 * Which solid axis a drawn segment follows, or null when it follows none within `tolDeg` (a slanted face edge,
 * a curve chord, a dimension line drawn off-axis). `signed` is the length along the axis, with sign.
 */
export function classifyEdge(a: P2, b: P2, tolDeg = 4): AxisEdge | null {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
  if (len < 1e-9) return null
  let best: AxisEdge | null = null, bestAngle = Infinity
  for (const axis of AXES) {
    const d = ISO_DIR[axis], dot = (dx * d[0] + dy * d[1]) / len
    const angle = Math.acos(Math.min(1, Math.abs(dot))) * 180 / Math.PI
    if (angle < bestAngle) { bestAngle = angle; best = { axis, signed: dx * d[0] + dy * d[1], length: len } }
  }
  return bestAngle <= tolDeg ? best : null
}

export interface Lifted {
  /** 3D position in px units (divide by the scale for mm), relative to the first vertex of the component. */
  points: Map<number, P3>
  /** Edges whose two ends were placed by different routes and disagree by more than `tol` px. */
  conflicts: { edge: number; error: number }[]
  /** Segments that follow no axis; they are not used to place anything. */
  skipped: number[]
}

/**
 * Gives every vertex reachable from `start` a 3D position by walking along axis-parallel edges: an edge parallel
 * to x changes only x, and so on. Vertices are merged when they lie within `snap` px of each other. A closed loop
 * that does not return to where it began is reported as a conflict, which is how a mis-read line shows up.
 */
export function liftVertices(segments: { a: P2; b: P2 }[], snap = 3, tol = 4, angleTol = 4): Lifted & { vertices: P2[]; edges: [number, number][] } {
  const vertices: P2[] = []
  const vertexAt = (p: P2) => {
    const i = vertices.findIndex(v => Math.hypot(v[0] - p[0], v[1] - p[1]) <= snap)
    if (i >= 0) return i
    vertices.push(p); return vertices.length - 1
  }
  const edges: [number, number][] = [], info: (AxisEdge | null)[] = [], skipped: number[] = []
  segments.forEach((s, i) => {
    const u = vertexAt(s.a), v = vertexAt(s.b)
    edges.push([u, v])
    const c = u === v ? null : classifyEdge(vertices[u]!, vertices[v]!, angleTol)
    info.push(c)
    if (!c) skipped.push(i)
  })
  const adj = new Map<number, { to: number; edge: number; sign: 1 | -1 }[]>()
  const link = (from: number, to: number, edge: number, sign: 1 | -1) => (adj.get(from) ?? adj.set(from, []).get(from)!).push({ to, edge, sign })
  edges.forEach(([u, v], i) => { if (info[i]) { link(u, v, i, 1); link(v, u, i, -1) } })

  const points = new Map<number, P3>(), conflicts: Lifted['conflicts'] = []
  const start = adj.keys().next().value
  if (start !== undefined) {
    points.set(start, [0, 0, 0])
    const queue = [start]
    while (queue.length) {
      const cur = queue.shift()!, from = points.get(cur)!
      for (const { to, edge, sign } of adj.get(cur) ?? []) {
        const e = info[edge]!, delta = sign * e.signed // px along the axis; ISO_DIR is a unit vector
        const next: P3 = [from[0] + (e.axis === 'x' ? delta : 0), from[1] + (e.axis === 'y' ? delta : 0), from[2] + (e.axis === 'z' ? delta : 0)]
        const had = points.get(to)
        if (!had) { points.set(to, next); queue.push(to) }
        else {
          const error = Math.hypot(had[0] - next[0], had[1] - next[1], had[2] - next[2])
          if (error > tol && !conflicts.some(c => c.edge === edge)) conflicts.push({ edge, error })
        }
      }
    }
  }
  return { points, conflicts, skipped, vertices, edges }
}
