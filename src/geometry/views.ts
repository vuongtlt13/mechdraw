import { contains, type Prism } from './prism'

export interface Edge2D { a: [number, number]; b: [number, number]; kind: 'visible' | 'hidden' | 'center' | 'hatch' }
export interface Circle2D { cx: number; cy: number; d: number }
export type Plane = 'front' | 'top' | 'side'

/*
 * Coordinates: x runs left to right, y is the distance from the BACK face (so it grows toward the
 * front viewer), z is height. First-angle layout: the front view looks along -y, the top view sits below
 * it with y growing downward, and the left view sits to its right with y growing to the right.
 */
type P3 = [number, number, number]

const EPS = 0.2

export type Inside = (x: number, y: number, z: number) => boolean

// Face and edge neighbours. A point lying exactly on a sloped face is ambiguous for the polygon test, so the
// diagonal neighbours are what make it reliably "inside on one side, outside on the other".
const NEIGHBOURS: readonly (readonly [number, number, number])[] = (() => {
  const out: [number, number, number][] = []
  for (const sx of [-1, 0, 1]) for (const sy of [-1, 0, 1]) for (const sz of [-1, 0, 1]) {
    const n = Math.abs(sx) + Math.abs(sy) + Math.abs(sz)
    if (n === 1 || n === 2) out.push([sx * EPS, sy * EPS, sz * EPS])
  }
  return out
})()

function onBoundary(solid: Inside, p: P3): boolean {
  let inside = 0, outside = 0
  for (const d of NEIGHBOURS) {
    if (solid(p[0] + d[0], p[1] + d[1], p[2] + d[2])) inside++; else outside++
  }
  return inside > 0 && outside > 0
}

const MARGIN = 0.1

export type Bounds = readonly [number, number, number]

/**
 * Material all around the point, not merely on one side of a face. Neighbours that would fall outside the
 * part's bounding box are pulled back onto its faces, so a point lying on the bottom or top face still
 * counts as inside the material it belongs to.
 */
function deepInside(solid: Inside, b: Bounds, x: number, y: number, z: number): boolean {
  // The point itself is tested as is, so a point outside the part never blocks; only its neighbours are pulled back.
  if (!solid(x, y, z)) return false
  const at = (dx: number, dy: number, dz: number) => solid(Math.min(b[0], Math.max(0, x + dx)), Math.min(b[1], Math.max(0, y + dy)), Math.min(b[2], Math.max(0, z + dz)))
  return at(MARGIN, 0, 0) && at(-MARGIN, 0, 0) && at(0, MARGIN, 0) && at(0, -MARGIN, 0) && at(0, 0, MARGIN) && at(0, 0, -MARGIN)
}

/**
 * A point is visible when the ray toward the viewer meets no material. Only a point well inside the material
 * blocks it: an edge lying in a face has a ray running along that face, which must not count as blocked.
 */
function visibleFrom(solid: Inside, b: Bounds, p: P3, dir: P3, step = 0.5): boolean {
  for (let t = step; t < 150; t += step) if (deepInside(solid, b, p[0] + dir[0] * t, p[1] + dir[1] * t, p[2] + dir[2] * t)) return false
  return true
}

/** Height of the top surface at x once round cuts are taken out: the groove's floor where the cut is deeper than the profile. */
export function topAt(s: Prism, x: number): number {
  let z = topZ(s.profile, x)
  for (const c of s.cuts ?? []) if (Math.abs(x - c.x) < c.r) z = Math.min(z, c.z - Math.sqrt(c.r * c.r - (x - c.x) ** 2))
  return z
}

/** Points where the circle meets a straight outline segment, in (x, z). */
function circleSegment(c: { x: number; z: number; r: number }, a: [number, number], b: [number, number]): [number, number][] {
  const dx = b[0] - a[0], dz = b[1] - a[1], fx = a[0] - c.x, fz = a[1] - c.z
  const A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - c.r * c.r
  const disc = B * B - 4 * A * C
  if (A < 1e-12 || disc < 0) return []
  const out: [number, number][] = []
  for (const t of [(-B - Math.sqrt(disc)) / (2 * A), (-B + Math.sqrt(disc)) / (2 * A)]) if (t >= -1e-9 && t <= 1 + 1e-9) out.push([a[0] + dx * t, a[1] + dz * t])
  return out
}

export function topZ(prof: [number, number][], x: number): number {
  let best = 0
  for (let i = 0; i < prof.length; i++) {
    const [x1, z1] = prof[i]!, [x2, z2] = prof[(i + 1) % prof.length]!
    if (x1 === x2 || x < Math.min(x1, x2) - 1e-9 || x > Math.max(x1, x2) + 1e-9) continue
    best = Math.max(best, z1 + (z2 - z1) * (x - x1) / (x2 - x1))
  }
  return best
}

export function candidateEdges(s: Prism, plane: Plane | 'iso'): { a: P3; b: P3 }[] {
  const Y = s.depth, Z = Math.max(...s.profile.map(p => p[1]))
  const raw: { a: P3; b: P3 }[] = []
  const prof = s.profile
  for (let i = 0; i < prof.length; i++) {
    const p = prof[i]!, q = prof[(i + 1) % prof.length]!
    raw.push({ a: [p[0], 0, p[1]], b: [q[0], 0, q[1]] }, { a: [p[0], Y, p[1]], b: [q[0], Y, q[1]] }, { a: [p[0], 0, p[1]], b: [p[0], Y, p[1]] })
  }
  for (const k of s.pockets) {
    for (const x of [k.x0, k.x1]) for (const y of [k.y0, k.y1]) raw.push({ a: [x, y, k.floor], b: [x, y, Math.max(k.floor, topZ(prof, x))] })
    // Where each pocket wall meets the sloped top, the wall's upper edge runs across the pocket width.
    for (const x of [k.x0, k.x1]) {
      const z = topZ(prof, x)
      if (z > k.floor + EPS) raw.push({ a: [x, k.y0, z], b: [x, k.y1, z] })
    }
    // Along each side wall of the pocket, the edge where the wall meets the sloped top: the outline's slanted
    // segments clipped to the pocket's length.
    for (let i = 0; i < prof.length; i++) {
      const [x1, z1] = prof[i]!, [x2, z2] = prof[(i + 1) % prof.length]!
      if (x1 === x2 || z1 === z2) continue
      const lo = Math.max(k.x0, Math.min(x1, x2)), hi = Math.min(k.x1, Math.max(x1, x2))
      if (hi - lo < EPS) continue
      const zAt = (x: number) => z1 + (z2 - z1) * (x - x1) / (x2 - x1)
      if (Math.max(zAt(lo), zAt(hi)) <= k.floor + EPS) continue
      for (const y of [k.y0, k.y1]) raw.push({ a: [lo, y, zAt(lo)], b: [hi, y, zAt(hi)] })
    }
    for (const y of [k.y0, k.y1]) raw.push({ a: [k.x0, y, k.floor], b: [k.x1, y, k.floor] })
    for (const x of [k.x0, k.x1]) raw.push({ a: [x, k.y0, k.floor], b: [x, k.y1, k.floor] })
  }
  for (const c of s.cuts ?? []) {
    // The groove's outline on the two end faces; edges that are not on the part's boundary are dropped later.
    const N = 72
    for (const y of [0, Y]) for (let i = 0; i < N; i++) {
      const t0 = (2 * Math.PI * i) / N, t1 = (2 * Math.PI * (i + 1)) / N
      raw.push({ a: [c.x + c.r * Math.cos(t0), y, c.z + c.r * Math.sin(t0)], b: [c.x + c.r * Math.cos(t1), y, c.z + c.r * Math.sin(t1)] })
    }
    // Where the cylinder meets the outline (the top flat, a slope): a line along the whole depth.
    for (let i = 0; i < prof.length; i++) {
      for (const [x, z] of circleSegment(c, prof[i]!, prof[(i + 1) % prof.length]!)) raw.push({ a: [x, 0, z], b: [x, Y, z] })
    }
    // The line where the surface turns away from the viewer: below the cut for the side view, tilted for the isometric view.
    if (plane === 'side') raw.push({ a: [c.x, 0, c.z - c.r], b: [c.x, Y, c.z - c.r] })
    if (plane === 'iso') { const k = c.r * Math.SQRT1_2; raw.push({ a: [c.x - k, 0, c.z - k], b: [c.x - k, Y, c.z - k] }) }
  }
  for (const h of s.holes) {
    const r = h.d / 2
    // Only the lines that form the hole's outline in this view; the others are not silhouette edges.
    if (plane === 'front') for (const sign of [-1, 1]) raw.push({ a: [h.x + sign * r, h.y, 0], b: [h.x + sign * r, h.y, Z] })
    if (plane === 'side') for (const sign of [-1, 1]) raw.push({ a: [h.x, h.y + sign * r, 0], b: [h.x, h.y + sign * r, Z] })
  }
  return raw
}

export interface ViewOptions {
  /** Material test to use instead of the whole prism, e.g. the part that remains after a cut. */
  inside?: Inside
  /** Drop sample points for which this is true (used to leave the cut plane to the section outline). */
  skip?: (p: P3) => boolean
  /** Keep hidden edges (default true). Section views leave them out. */
  hidden?: boolean
  /** Add hole centre lines (default true). */
  center?: boolean
}

export type Candidate = { a: P3; b: P3 }

/**
 * Core of every view: tests each candidate edge against any material test `solid` and returns the visible and
 * hidden runs, merged. `bounds` is the part's bounding box (x, y, z extents from the origin).
 */
export function traceEdges(solid: Inside, bounds: Bounds, candidates: Candidate[], plane: Plane | 'iso', opts: Pick<ViewOptions, 'skip' | 'hidden'> & { /** Sampling step in mm; coarser is faster and only suits searching, not drawing. */ step?: number } = {}): Edge2D[] {
  const stepMm = opts.step ?? 0.5
  // 'iso' is the standard isometric view (iso.ts): page x = (x + y)·cos30°, page y down = (y − x)/2 − z.
  const C = Math.sqrt(3) / 2
  const project = (p: P3): [number, number] => plane === 'iso' ? [(p[0] + p[1]) * C, (p[1] - p[0]) / 2 - p[2]] : plane === 'front' ? [p[0], p[2]] : plane === 'top' ? [p[0], p[1]] : [p[1], p[2]]
  const toward: P3 = plane === 'iso' ? [-0.5774, 0.5774, 0.5774] : plane === 'front' ? [0, 1, 0] : plane === 'top' ? [0, 0, 1] : [-1, 0, 0]
  type Sample = { pt: [number, number]; vis: boolean; dir: [number, number] }
  const perEdge: (Sample | null)[][] = []
  for (const e of candidates) {
    const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2])
    const n = Math.max(2, Math.ceil(len / stepMm))
    const samples: (Sample | null)[] = []
    // Direction of the edge on the page; an edge seen end-on has none and can never hide another.
    const pa = project(e.a), pb = project(e.b), plen = Math.hypot(pb[0] - pa[0], pb[1] - pa[1])
    const dir: [number, number] = plen < 1e-6 ? [0, 0] : [(pb[0] - pa[0]) / plen, (pb[1] - pa[1]) / plen]
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const p: P3 = [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t, e.a[2] + (e.b[2] - e.a[2]) * t]
      samples.push(!opts.skip?.(p) && onBoundary(solid, p) ? { pt: project(p), vis: visibleFrom(solid, bounds, p, toward, stepMm), dir } : null)
    }
    // Corners are ambiguous for the boundary and visibility tests; an end sample takes its neighbour's state.
    const afterStart = samples[1]
    if (afterStart) samples[0] = { pt: project(e.a), vis: afterStart.vis, dir }
    const beforeEnd = samples[n - 1]
    if (beforeEnd) samples[n] = { pt: project(e.b), vis: beforeEnd.vis, dir }
    perEdge.push(samples)
  }
  // A hidden edge that coincides with a visible one is not drawn.
  // Only a visible edge running the SAME way hides it; one that merely crosses leaves the dashes unbroken.
  const seen = new Map<string, { pt: [number, number]; dir: [number, number] }[]>()
  const cell = (p: [number, number]) => [Math.floor(p[0] / 0.5), Math.floor(p[1] / 0.5)] as const
  for (const samples of perEdge) for (const sm of samples) if (sm?.vis && (sm.dir[0] !== 0 || sm.dir[1] !== 0)) {
    const [i, j] = cell(sm.pt); (seen.get(`${i},${j}`) ?? seen.set(`${i},${j}`, []).get(`${i},${j}`)!).push({ pt: sm.pt, dir: sm.dir })
  }
  const covered = (p: [number, number], dir: [number, number]) => {
    if (dir[0] === 0 && dir[1] === 0) return false
    const [i, j] = cell(p)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of seen.get(`${i + a},${j + b}`) ?? []) {
      if (Math.hypot(q.pt[0] - p[0], q.pt[1] - p[1]) < 0.4 && Math.abs(q.dir[0] * dir[1] - q.dir[1] * dir[0]) < 0.15) return true
    }
    return false
  }
  const out: Edge2D[] = []
  for (const samples of perEdge) {
    let run: Edge2D | undefined
    for (const sm of samples) {
      const kind = !sm ? undefined : sm.vis ? 'visible' : opts.hidden === false || covered(sm.pt, sm.dir) ? undefined : 'hidden'
      if (!sm || !kind) { run = undefined; continue }
      if (run && run.kind === kind) run.b = sm.pt
      else { run = { a: sm.pt, b: sm.pt, kind }; out.push(run) }
    }
  }
  return merge(out.filter(e => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) > 0.2))
}

/** Edges of the prism in a view. Hidden edges are found by testing the 3D solid along the line of sight. */
export function viewEdges(s: Prism, plane: Plane, opts: ViewOptions = {}): Edge2D[] {
  const solid: Inside = opts.inside ?? ((x, y, z) => contains(s, x, y, z))
  const Z = Math.max(...s.profile.map(p => p[1]))
  const bounds: Bounds = [Math.max(...s.profile.map(p => p[0])), s.depth, Z]
  const lines = traceEdges(solid, bounds, candidateEdges(s, plane), plane, opts)
  // Centre lines of holes, extended 3 mm past the outline.
  const ext = 3
  for (const h of opts.center === false ? [] : s.holes) {
    if (plane === 'front') lines.push({ a: [h.x, -ext], b: [h.x, Z + ext], kind: 'center' })
    if (plane === 'side') lines.push({ a: [h.y, -ext], b: [h.y, Z + ext], kind: 'center' })
    if (plane === 'top') {
      lines.push({ a: [h.x - h.d / 2 - ext, h.y], b: [h.x + h.d / 2 + ext, h.y], kind: 'center' })
      lines.push({ a: [h.x, h.y - h.d / 2 - ext], b: [h.x, h.y + h.d / 2 + ext], kind: 'center' })
    }
  }
  return lines
}

/** Circles seen in a view: the holes' outlines in the top view. */
export function viewCircles(s: Prism, plane: Plane): Circle2D[] {
  return plane === 'top' ? s.holes.map(h => ({ cx: h.x, cy: h.y, d: h.d })) : []
}

/** Joins horizontal/vertical segments of one kind that lie on the same line and touch. */
export function merge(edges: Edge2D[]): Edge2D[] {
  const h = (e: Edge2D) => Math.abs(e.a[1] - e.b[1]) < 0.2, v = (e: Edge2D) => Math.abs(e.a[0] - e.b[0]) < 0.2
  const groups = new Map<string, Edge2D[]>()
  const out: Edge2D[] = []
  const slanted = new Set<string>()
  for (const e of edges) {
    if (!h(e) && !v(e)) {
      // The front and back faces both produce the same slanted edge; keep one.
      const key = e.kind + [e.a, e.b].map(p => p.map(n => Math.round(n * 5)).join(',')).sort().join('|')
      if (!slanted.has(key)) { slanted.add(key); out.push(e) }
      continue
    }
    const key = h(e) ? `h${e.kind}${Math.round((e.a[1] + e.b[1]) * 2)}` : `v${e.kind}${Math.round((e.a[0] + e.b[0]) * 2)}`
    ;(groups.get(key) ?? groups.set(key, []).get(key)!).push(e)
  }
  for (const g of groups.values()) {
    const horizontal = h(g[0]!), i = horizontal ? 0 : 1, c = horizontal ? 1 : 0
    const spans = g.map(e => [Math.min(e.a[i], e.b[i]), Math.max(e.a[i], e.b[i]), (e.a[c] + e.b[c]) / 2] as const).sort((p, q) => p[0] - q[0])
    let cur = spans[0]!
    const flush = (t: readonly [number, number, number]) => out.push({ a: horizontal ? [t[0], t[2]] : [t[2], t[0]], b: horizontal ? [t[1], t[2]] : [t[2], t[1]], kind: g[0]!.kind })
    for (const t of spans.slice(1)) { if (t[0] <= cur[1] + 0.6) cur = [cur[0], Math.max(cur[1], t[1]), cur[2]]; else { flush(cur); cur = t } }
    flush(cur)
  }
  return out
}
