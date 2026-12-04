import { contains, type Prism } from './prism'
import { merge, topAt, topZ, viewCircles, viewEdges, type Circle2D, type Edge2D, type Inside } from './views'

/**
 * Full section of the prism. The cutting plane is parallel to the view it replaces (TCVN practice):
 *  - 'front': plane y = at, seen from the front, the part nearer the viewer (y > at) is removed;
 *  - 'side' : plane x = at, seen from the left, the part nearer the viewer (x < at) is removed;
 *  - 'top'  : plane z = at, seen from above, the part nearer the viewer (z > at) is removed.
 * Coordinates are the same as in views.ts: x along the length, y the depth, z the height.
 */
export type SectionPlane = 'front' | 'side' | 'top'
export interface SectionSpec { plane: SectionPlane; at: number }

export interface SectionDrawing {
  /** Outline of the cut face, visible edges behind it, and hole centre lines. No hidden lines. */
  edges: Edge2D[]
  /** 45° hatching of the material in the cut plane. */
  hatch: Edge2D[]
  circles: Circle2D[]
}

export interface CutLine {
  /** The view on which the cutting-plane line is drawn. */
  reference: 'front' | 'top'
  a: [number, number]
  b: [number, number]
  /** Direction of sight, in the reference view's own coordinates. */
  dir: [number, number]
}

type P3 = [number, number, number]
const EPS = 0.2
const HATCH_SPACING = 2.5 // mm, measured perpendicular to the hatch lines
const SAMPLE = 0.25 // mm

const dims = (s: Prism) => ({ X: Math.max(...s.profile.map(p => p[0])), Y: s.depth, Z: Math.max(...s.profile.map(p => p[1])) })

/** Size of the page area of a view in this plane: width and height in mm. */
export function planeSize(s: Prism, plane: SectionPlane): { width: number; height: number } {
  const { X, Y, Z } = dims(s)
  return plane === 'front' ? { width: X, height: Z } : plane === 'side' ? { width: Y, height: Z } : { width: X, height: Y }
}

const lengthOf = (s: Prism, plane: SectionPlane) => { const { X, Y, Z } = dims(s); return plane === 'front' ? Y : plane === 'side' ? X : Z }
/** Positions that cut through material; the very faces are excluded because they have no thickness. */
export function sectionRange(s: Prism, plane: SectionPlane): [number, number] { return [0.5, lengthOf(s, plane) - 0.5] }
/** "Cut in half": the middle of the part along the axis the plane is perpendicular to. */
export function defaultSectionAt(s: Prism, plane: SectionPlane): number { return lengthOf(s, plane) / 2 }

function kept(s: Prism, spec: SectionSpec): Inside {
  const { plane, at } = spec
  return (x, y, z) => contains(s, x, y, z) && (plane === 'front' ? y <= at + 1e-9 : plane === 'side' ? x >= at - 1e-9 : z <= at + 1e-9)
}

const toP3 = (plane: SectionPlane, at: number) => (u: number, v: number): P3 =>
  plane === 'front' ? [u, at, v] : plane === 'side' ? [at, u, v] : [u, v, at]

type Seg = [[number, number], [number, number]]

/** Straight lines where the plane can meet the faces of the solid; they are kept only where material actually ends. */
function candidates(s: Prism, spec: SectionSpec): { segs: Seg[]; circles: Circle2D[] } {
  const { plane, at } = spec
  const { Y, Z } = dims(s)
  const segs: Seg[] = []
  const add = (u1: number, v1: number, u2: number, v2: number) => segs.push([[u1, v1], [u2, v2]])
  const circles: Circle2D[] = []
  const prof = s.profile
  if (plane === 'front') {
    for (let i = 0; i < prof.length; i++) { const p = prof[i]!, q = prof[(i + 1) % prof.length]!; add(p[0], p[1], q[0], q[1]) }
    for (const k of s.pockets) if (at >= k.y0 && at <= k.y1) {
      for (const x of [k.x0, k.x1]) add(x, k.floor, x, Math.max(k.floor, topZ(prof, x)))
      add(k.x0, k.floor, k.x1, k.floor)
    }
    for (const h of s.holes) { const dy = at - h.y, r = h.d / 2; if (Math.abs(dy) < r) { const w = Math.sqrt(r * r - dy * dy); add(h.x - w, 0, h.x - w, Z); add(h.x + w, 0, h.x + w, Z) } }
  } else if (plane === 'side') {
    const zt = topAt(s, at)
    add(0, 0, 0, zt); add(Y, 0, Y, zt); add(0, 0, Y, 0); add(0, zt, Y, zt)
    for (const k of s.pockets) if (at >= k.x0 && at <= k.x1) {
      for (const y of [k.y0, k.y1]) add(y, k.floor, y, zt)
      add(k.y0, k.floor, k.y1, k.floor)
    }
    for (const h of s.holes) { const dx = at - h.x, r = h.d / 2; if (Math.abs(dx) < r) { const w = Math.sqrt(r * r - dx * dx); add(h.y - w, 0, h.y - w, Z); add(h.y + w, 0, h.y + w, Z) } }
  } else {
    const xs: number[] = []
    for (let i = 0; i < prof.length; i++) {
      const [x1, z1] = prof[i]!, [x2, z2] = prof[(i + 1) % prof.length]!
      if (x1 === x2) { if (at >= Math.min(z1, z2) && at <= Math.max(z1, z2)) xs.push(x1) }
      else if (z1 !== z2 && at >= Math.min(z1, z2) && at <= Math.max(z1, z2)) xs.push(x1 + (x2 - x1) * (at - z1) / (z2 - z1))
    }
    if (xs.length >= 2) {
      const lo = Math.min(...xs), hi = Math.max(...xs)
      for (const x of new Set(xs.map(v => Math.round(v * 1000) / 1000))) add(x, 0, x, Y)
      add(lo, 0, hi, 0); add(lo, Y, hi, Y)
    }
    // A round groove cut across the part splits the face where the plane is inside its circle.
    for (const c of s.cuts ?? []) if (Math.abs(at - c.z) < c.r) {
      const w = Math.sqrt(c.r * c.r - (at - c.z) ** 2)
      for (const x of [c.x - w, c.x + w]) add(x, 0, x, Y)
    }
    for (const k of s.pockets) if (at >= k.floor) {
      for (const x of [k.x0, k.x1]) add(x, k.y0, x, k.y1)
      for (const y of [k.y0, k.y1]) add(k.x0, y, k.x1, y)
    }
    const solid = kept(s, spec)
    for (const h of s.holes) if (solid(h.x + h.d / 2 + 0.3, h.y, at)) circles.push({ cx: h.x, cy: h.y, d: h.d })
  }
  return { segs, circles }
}

/** Material test in the plane's own (u, v) coordinates. */
function plane2D(s: Prism, spec: SectionSpec) {
  const solid = kept(s, spec), p3 = toP3(spec.plane, spec.at)
  return (u: number, v: number) => { const p = p3(u, v); return solid(p[0], p[1], p[2]) }
}

function outline(inMaterial: (u: number, v: number) => boolean, segs: Seg[]): Edge2D[] {
  const isBoundary = (u: number, v: number) => {
    let inside = 0, outside = 0
    for (const [du, dv] of [[EPS, 0], [-EPS, 0], [0, EPS], [0, -EPS], [EPS, EPS], [-EPS, EPS], [EPS, -EPS], [-EPS, -EPS]] as const) {
      if (inMaterial(u + du, v + dv)) inside++; else outside++
    }
    return inside > 0 && outside > 0
  }
  const out: Edge2D[] = []
  for (const [a, b] of segs) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 1e-6) continue
    const n = Math.max(2, Math.ceil(len / SAMPLE))
    let run: Edge2D | undefined
    for (let i = 0; i <= n; i++) {
      const t = i / n, p: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      if (!isBoundary(p[0], p[1])) { run = undefined; continue }
      if (run) run.b = p; else { run = { a: p, b: p, kind: 'visible' }; out.push(run) }
    }
  }
  return out
}

function hatching(inMaterial: (u: number, v: number) => boolean, width: number, height: number, plane: SectionPlane): Edge2D[] {
  // The hatch rises to the right on the page. The top view's second axis points down the page, so its lines fall in (x, y).
  const sgn = plane === 'top' ? -1 : 1
  const step = HATCH_SPACING * Math.SQRT2
  const cs = [0, height].flatMap(v => [0, width].map(u => v - sgn * u))
  const out: Edge2D[] = []
  for (let c = Math.ceil(Math.min(...cs) / step) * step; c <= Math.max(...cs); c += step) {
    let start: [number, number] | undefined, last: [number, number] | undefined
    const flush = () => { if (start && last && Math.hypot(last[0] - start[0], last[1] - start[1]) > 0.8) out.push({ a: start, b: last, kind: 'hatch' }); start = last = undefined }
    for (let u = 0; u <= width + 1e-9; u += SAMPLE) {
      const v = sgn * u + c
      if (v >= 0 && v <= height && inMaterial(u, v)) { last = [u, v]; start ??= last } else flush()
    }
    flush()
  }
  return out
}

function dedupe(edges: Edge2D[]): Edge2D[] {
  const seen = new Set<string>(), out: Edge2D[] = []
  for (const e of edges) {
    const key = e.kind + [e.a, e.b].map(p => p.map(n => Math.round(n * 5) / 5).join(',')).sort().join('|')
    if (!seen.has(key)) { seen.add(key); out.push(e) }
  }
  return out
}

/**
 * Height ranges over which material surrounds a vertical hole. The hole's rim circles are at the ends of each range:
 * the top and bottom of the part for a plain through hole, but a slot floor or a notch roof for a hole that opens
 * into one. Ends are found by bisection so they land on the exact size, not on the sampling step.
 */
function boreRuns(s: Prism, h: { x: number; y: number; d: number }, Z: number): [number, number][] {
  const r = h.d / 2 + 0.3, step = 0.25
  const around = (z: number) => [0, 1, 2, 3, 4, 5, 6, 7].some(i => contains(s, h.x + r * Math.cos(i * Math.PI / 4), h.y + r * Math.sin(i * Math.PI / 4), z))
  const edge = (lo: number, hi: number) => { for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (around(m) === around(lo)) lo = m; else hi = m } return (lo + hi) / 2 }
  const runs: [number, number][] = []
  let from: number | undefined = around(0.0001) ? 0 : undefined
  for (let z = step; z <= Z + 1e-9; z += step) {
    const now = around(Math.min(z, Z - 0.0001)), before = around(z - step + 0.0001)
    if (now && !before) from = edge(z - step + 0.0001, Math.min(z, Z - 0.0001))
    if (!now && before && from !== undefined) { runs.push([from, edge(z - step + 0.0001, z)]); from = undefined }
  }
  if (from !== undefined) runs.push([from, Z])
  return runs
}

export function sectionDrawing(s: Prism, spec: SectionSpec): SectionDrawing {
  const { plane, at } = spec
  const { Z } = dims(s)
  const { width, height } = planeSize(s, plane)
  const inMaterial = plane2D(s, spec)
  const { segs, circles } = candidates(s, spec)
  const onPlane = (p: P3) => Math.abs((plane === 'front' ? p[1] : plane === 'side' ? p[0] : p[2]) - at) < 1e-6
  const behind = viewEdges(s, plane, { inside: kept(s, spec), skip: onPlane, hidden: false, center: false })
  // Where the plane passes through a hole, the far half of the bore is seen beyond the cut. Its upper and lower
  // rims are circles seen edge-on, so they run across the opening at the top and bottom of the part.
  const rims: Edge2D[] = []
  for (const h of s.holes) {
    const dist = plane === 'front' ? at - h.y : plane === 'side' ? at - h.x : Infinity
    const r = h.d / 2
    if (Math.abs(dist) >= r) continue
    const w = Math.sqrt(r * r - dist * dist), c = plane === 'front' ? h.x : h.y
    for (const [lo, hi] of boreRuns(s, h, Z)) for (const v of [lo, hi]) rims.push({ a: [c - w, v], b: [c + w, v], kind: 'visible' })
  }
  const edges: Edge2D[] = dedupe(merge([...outline(inMaterial, segs), ...behind.filter(e => e.kind === 'visible'), ...rims]))
  // A hole cut through its axis gets a centre line, as in the ordinary views.
  const ext = 3
  for (const h of s.holes) {
    if (plane === 'front' && Math.abs(at - h.y) <= 0.5) edges.push({ a: [h.x, -ext], b: [h.x, Z + ext], kind: 'center' })
    if (plane === 'side' && Math.abs(at - h.x) <= 0.5) edges.push({ a: [h.y, -ext], b: [h.y, Z + ext], kind: 'center' })
  }
  for (const c of circles) {
    edges.push({ a: [c.cx - c.d / 2 - ext, c.cy], b: [c.cx + c.d / 2 + ext, c.cy], kind: 'center' })
    edges.push({ a: [c.cx, c.cy - c.d / 2 - ext], b: [c.cx, c.cy + c.d / 2 + ext], kind: 'center' })
  }
  return { edges, hatch: hatching(inMaterial, width, height, plane), circles }
}

/*
 * Combined view and section ("hình cắt kết hợp", half section) for a symmetric part: one half of the view is the
 * outside of the part, the other half is the section, split by the axis of symmetry drawn as a chain line.
 * By the usual rule the section half is to the right of a vertical axis, or below a horizontal one.
 */
export interface HalfAxis {
  /** 0: vertical axis at u = at (front and side views); 1: horizontal axis at v = at (top view). */
  index: 0 | 1
  at: number
}

/**
 * The axis of the combined view, or null when the part is not mirror-symmetric about it.
 * The test samples the solid itself, so it fails for a part that is only roughly symmetric.
 */
export const SYMMETRY_TOLERANCE = 0.5 // mm: features may differ by this much between the two halves

export function halfAxis(s: Prism, plane: SectionPlane): HalfAxis | null {
  const { X, Y, Z } = dims(s)
  const c = plane === 'front' ? X / 2 : Y / 2
  const mirror = (x: number, y: number, z: number, shift: number): P3 => (plane === 'front' ? [2 * c - x + shift, y, z] : [x, 2 * c - y + shift, z])
  const step = 0.7, off = 0.31 // offset so that no sample sits exactly on a face
  for (let x = off; x < X; x += step) for (let y = off; y < Y; y += step) for (let z = off; z < Z; z += step) {
    const here = contains(s, x, y, z)
    // A boundary that is a fraction of a millimetre off still counts as symmetric, so a mismatch has to survive
    // moving the mirrored point by the tolerance in either direction.
    let agrees = false
    for (const shift of [0, SYMMETRY_TOLERANCE, -SYMMETRY_TOLERANCE]) {
      const m = mirror(x, y, z, shift)
      if (contains(s, m[0], m[1], m[2]) === here) { agrees = true; break }
    }
    if (!agrees) return null
  }
  return plane === 'top' ? { index: 1, at: c } : { index: 0, at: c }
}

export interface HalfSection {
  axis: HalfAxis
  /** Outside of the part, on the side of the axis that is not sectioned. No hidden lines. */
  exterior: Edge2D[]
  /** Outline of the cut face on the other side of the axis. */
  section: Edge2D[]
  hatch: Edge2D[]
  /** Circular outlines (the hole seen from above), clipped to the half they belong to. */
  arcs: [number, number][][]
  /** The chain line along the axis of symmetry. */
  axisLine: Edge2D
}

/** Centre lines are drawn where the hole is, which can sit a fraction of a mm off the exact middle. */
const onAxis = (e: Edge2D, i: 0 | 1, c: number) => {
  const tol = e.kind === 'center' ? SYMMETRY_TOLERANCE : 1e-6
  return Math.abs(e.a[i] - c) < tol && Math.abs(e.b[i] - c) < tol
}

/** Keeps the part of an edge with coordinate i on the chosen side of c. 'lo' keeps <= c, 'hi' keeps >= c. */
function clipEdge(e: Edge2D, i: 0 | 1, c: number, keep: 'lo' | 'hi'): Edge2D | null {
  const sign = keep === 'lo' ? -1 : 1
  const ia = sign * (e.a[i] - c), ib = sign * (e.b[i] - c)
  const eps = 1e-9
  if (onAxis(e, i, c)) return keep === 'lo' ? e : null // an edge lying on the axis belongs to the outside half only
  if (ia >= -eps && ib >= -eps) return e
  if (ia <= eps && ib <= eps) return null
  const t = ia / (ia - ib)
  const p: [number, number] = [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t]
  return ia > 0 ? { ...e, b: p } : { ...e, a: p }
}

/** The arc(s) of a circle that lie on the chosen side of c, as point lists. */
function clipCircle(cx: number, cy: number, r: number, i: 0 | 1, c: number, keep: 'lo' | 'hi'): [number, number][][] {
  const sign = keep === 'lo' ? -1 : 1
  const f = (t: number) => sign * ((i === 0 ? cx + r * Math.cos(t) : cy + r * Math.sin(t)) - c)
  const pt = (t: number): [number, number] => [cx + r * Math.cos(t), cy + r * Math.sin(t)]
  const N = 240
  const root = (a: number, b: number) => { let lo = a, hi = b; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m } return (lo + hi) / 2 }
  const runs: [number, number][][] = []
  let cur: [number, number][] | undefined
  for (let k = 0; k < N; k++) {
    const t0 = (2 * Math.PI * k) / N, t1 = (2 * Math.PI * (k + 1)) / N
    const in0 = f(t0) >= -1e-9, in1 = f(t1) >= -1e-9
    if (in0 && !cur) { cur = [pt(t0)]; runs.push(cur) }
    if (in0 && in1) cur!.push(pt(t1))
    else if (in0 && !in1) { cur!.push(pt(root(t0, t1))); cur = undefined }
    else if (!in0 && in1) { cur = [pt(root(t0, t1)), pt(t1)]; runs.push(cur) }
  }
  // An arc that crosses the start angle is split into two runs; join them.
  if (runs.length > 1 && f(0) >= -1e-9) { const first = runs.shift()!; runs[runs.length - 1]!.push(...first.slice(1)) }
  return runs.filter(run => run.length > 1)
}

/** Null when the part is not symmetric about the axis of this view. */
export function halfSection(s: Prism, spec: SectionSpec, opts: { hidden?: boolean } = { hidden: true }): HalfSection | null {
  const axis = halfAxis(s, spec.plane)
  if (!axis) return null
  const { plane } = spec
  const { width, height } = planeSize(s, plane)
  const { index: i, at: c } = axis
  const full = sectionDrawing(s, spec)
  // Hidden lines belong to the outside half only: the section half already shows what is inside.
  const showHidden = opts.hidden ?? true
  const outside = viewEdges(s, plane, { hidden: showHidden })
  const outsideKinds: Edge2D['kind'][] = showHidden ? ['visible', 'center', 'hidden'] : ['visible', 'center']

  const take = (edges: Edge2D[], keep: 'lo' | 'hi', kinds: Edge2D['kind'][]) =>
    edges.filter(e => kinds.includes(e.kind)).flatMap(e => {
      if (e.kind === 'center' && onAxis(e, i, c)) return [] // replaced by the single axis line below
      const k = clipEdge(e, i, c, keep)
      return k ? [k] : []
    })
  const arcs: [number, number][][] = [
    ...viewCircles(s, plane).flatMap(k => clipCircle(k.cx, k.cy, k.d / 2, i, c, 'lo')),
    ...full.circles.flatMap(k => clipCircle(k.cx, k.cy, k.d / 2, i, c, 'hi')),
  ]
  const ext = 3
  const axisLine: Edge2D = i === 0 ? { a: [c, -ext], b: [c, height + ext], kind: 'center' } : { a: [-ext, c], b: [width + ext, c], kind: 'center' }
  return {
    axis,
    exterior: dedupe(merge(take(outside, 'lo', outsideKinds))),
    section: dedupe(merge(take(full.edges, 'hi', ['visible', 'center']))),
    hatch: full.hatch.flatMap(e => { const k = clipEdge(e, i, c, 'hi'); return k ? [k] : [] }),
    arcs,
    axisLine,
  }
}

/** Where the cutting-plane line goes, and which way the arrows point. */
export function cutLine(s: Prism, spec: SectionSpec): CutLine {
  const { X, Z } = dims(s)
  if (spec.plane === 'front') return { reference: 'top', a: [0, spec.at], b: [X, spec.at], dir: [0, -1] } // sight runs toward the back: up the top view
  if (spec.plane === 'side') return { reference: 'front', a: [spec.at, 0], b: [spec.at, Z], dir: [1, 0] } // sight runs from the left toward +x
  return { reference: 'front', a: [0, spec.at], b: [X, spec.at], dir: [0, -1] } // sight runs down
}
