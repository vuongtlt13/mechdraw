import { contains, type Prism } from './prism'
import { topAt, topZ } from './views'
import type { CellSolid } from './cells'

/**
 * A dimension in the page coordinates of one view (the same (u, v) that view's edges use), in mm.
 * u runs left to right. v is height for the front and side views, and depth (downward) for the top view.
 *
 * The dimension line lies `offset` mm outside the view's bounding box on `side`, so no dimension line ever runs
 * across the drawing. Extension lines join it to the features, which sit at `from` and `to` along the measuring
 * axis and at `start` on the other axis.
 */
export interface Dimension {
  kind: 'linear' | 'diameter' | 'radius'
  /** 'h' measures along u, 'v' measures along v. */
  axis: 'h' | 'v'
  from: number
  to: number
  /** The coordinate of the measured features on the other axis, where the extension lines start. */
  start: number
  /** Where the extension line of `to` starts, when the two features are not level with each other. */
  startTo?: number
  side: 'top' | 'bottom' | 'left' | 'right'
  /** Distance of the dimension line from the view's bounding box. Small sizes close in, overall sizes outermost. */
  offset: number
  /**
   * Overrides `side`/`offset`: the dimension line sits at this coordinate on the other axis (u for a vertical
   * dimension, v for a horizontal one), e.g. inside a notch so its extension lines never cross the part.
   */
  lineAt?: number
  value: number
  text: string
  circle?: { cx: number; cy: number; d: number }
}

export type DimPlane = 'front' | 'top' | 'side'

const fmt = (v: number) => { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1) }

export function linear(axis: 'h' | 'v', a: number, b: number, start: number, side: Dimension['side'], offset: number): Dimension {
  const value = Math.abs(b - a)
  return { kind: 'linear', axis, from: Math.min(a, b), to: Math.max(a, b), start, side, offset, value, text: fmt(value) }
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

interface PrismFeatures {
  X: number; Y: number; Z: number
  shoulder: number; topLeft: number; topRight: number
  /** Rectangular notch cut into the underside along the whole depth. */
  notch?: { x0: number; x1: number; h: number }
  /** Slot cut into the top along the whole depth. */
  slot?: Prism['pockets'][number]
  /** Pockets in the end faces, left to right. */
  ends: Prism['pockets']
  /** Round groove across the top. */
  groove?: NonNullable<Prism['cuts']>[number]
}

/** Reads the trapezoid prism family: 6 vertices, or 10 with a notch in the underside. Null for anything else. */
function features(s: Prism): PrismFeatures | null {
  const p = s.profile
  if (p.length !== 6 && p.length !== 10) return null
  const X = Math.max(...p.map(q => q[0])), Z = Math.max(...p.map(q => q[1])), Y = s.depth
  let notch: PrismFeatures['notch']
  if (p.length === 10) {
    const [a, b, c, d] = [p[6]!, p[7]!, p[8]!, p[9]!]
    const ok = near(a[1], 0) && near(d[1], 0) && near(a[0], b[0]) && near(c[0], d[0]) && near(b[1], c[1]) && c[0] < a[0] && b[1] > 0
    if (!ok) return null
    notch = { x0: c[0], x1: a[0], h: b[1] }
  }
  const slots = s.pockets.filter(k => k.y0 <= 0.05 && k.y1 >= Y - 0.05)
  if (slots.length > 1) return null
  const ends = s.pockets.filter(k => !slots.includes(k)).sort((m, n) => m.x0 - n.x0)
  if ((s.cuts?.length ?? 0) > 1) return null
  return { X, Y, Z, shoulder: p[1]![1], topLeft: p[2]![0], topRight: p[3]![0], notch, slot: slots[0], ends, groove: s.cuts?.[0] }
}

/**
 * The dimensions needed to redraw the part on paper, for one view. Sizes come from the solid itself, which carries
 * the numbers printed on the source drawing. Each size appears once, in the view where it reads best. Every
 * dimension line is outside the part, except those inside a notch or slot, which sit in the empty space there; the
 * detail sizes sit nearer the part than the overall sizes so that no dimension line crosses another. Returns []
 * for a shape this does not handle.
 */
export function viewDimensions(s: Prism, plane: DimPlane): Dimension[] {
  const f = features(s)
  if (!f) return []
  const { X, Y, Z, shoulder, topLeft, topRight, notch, slot } = f
  const pocket = f.ends[0]
  const out: Dimension[] = []

  if (plane === 'front') {
    out.push(linear('h', topLeft, topRight, Z, 'top', slot ? 15 : 7))           // width of the flat top
    if (slot) {
      // Width of the slot, measured between the tops of its walls; its depth goes inside the slot, in the air.
      const zl = topZ(s.profile, slot.x0), zr = topZ(s.profile, slot.x1)
      out.push({ ...linear('h', slot.x0, slot.x1, zl, 'top', 7), startTo: zr })
      if (zr - slot.floor > 0.05) out.push({ ...linear('v', slot.floor, zr, slot.x1, 'right', 0), lineAt: slot.x1 - Math.min(3.5, (slot.x1 - slot.x0) / 4) })
    }
    out.push(linear('h', 0, X, 0, 'bottom', notch ? 16 : 8))                    // overall length
    if (notch) {
      out.push(linear('h', notch.x0, notch.x1, 0, 'bottom', 7))                 // length of the underside notch
      if (notch.x1 - notch.x0 > 8) out.push({ ...linear('v', 0, notch.h, notch.x0, 'left', 0), lineAt: notch.x0 + Math.min(6, (notch.x1 - notch.x0) / 4) }) // its height, inside it
    }
    out.push(linear('v', 0, shoulder, 0, 'left', 7))                            // height of the shoulders
    out.push({ ...linear('v', 0, Z, 0, 'left', 16), startTo: topLeft })         // overall height: the top edge starts where the flat top does
    // The pocket floor is flush with the shoulder in this part, so it is only dimensioned when it differs; a pocket
    // that runs through the bottom has no floor to dimension.
    if (pocket && pocket.floor > 0.05 && Math.abs(pocket.floor - shoulder) > 0.05) out.push(linear('v', 0, pocket.floor, X, 'right', 7))
    if (f.groove) out.push({ kind: 'radius', axis: 'h', from: f.groove.x - f.groove.r, to: f.groove.x + f.groove.r, start: f.groove.z, side: 'top', offset: 0, value: f.groove.r, text: `R${fmt(f.groove.r)}`, circle: { cx: f.groove.x, cy: f.groove.z, d: 2 * f.groove.r } })
  }
  if (plane === 'top') {
    if (pocket) out.push(linear('h', pocket.x0, pocket.x1, Y, 'bottom', 7))     // length of a pocket
    out.push(linear('v', 0, Y, 0, 'left', 16))                                  // overall depth
    if (pocket) out.push(linear('v', pocket.y0, pocket.y1, 0, 'left', 7))       // width of a pocket
    for (const h of s.holes) {
      out.push({ kind: 'diameter', axis: 'h', from: h.x - h.d / 2, to: h.x + h.d / 2, start: h.y, side: 'top', offset: 0, value: h.d, text: `Ø${fmt(h.d)}`, circle: { cx: h.x, cy: h.y, d: h.d } })
    }
  }
  // The side view repeats the depth and height already given elsewhere; it is left uncluttered.
  return out
}

const chord = (r: number, offAxis: number) => (Math.abs(offAxis) < r ? 2 * Math.sqrt(r * r - offAxis * offAxis) : 0)

/**
 * Dimensions for a section view (cutting plane parallel to the view, as in section.ts), in that view's own (u, v):
 * the size of the cut face, where the hole or a pocket is cut, and the sizes that appear only in this section.
 * Only what the plane really cuts is dimensioned, so the numbers always describe lines on the page.
 */
export function sectionDimensions(s: Prism, plane: DimPlane, at: number): Dimension[] {
  const p = s.profile
  if (p.length === 10) return bracketSectionDimensions(s, plane, at)
  if (p.length !== 6) return []
  const X = Math.max(...p.map(q => q[0])), Z = Math.max(...p.map(q => q[1])), Y = s.depth
  const pockets = [...s.pockets].sort((a, b) => a.x0 - b.x0)
  const out: Dimension[] = []

  if (plane === 'front') {
    const shoulder = p[1]![1], topLeft = p[2]![0], topRight = p[3]![0]
    out.push(linear('h', 0, X, 0, 'bottom', 16))
    out.push({ ...linear('v', 0, Z, 0, 'left', 12), startTo: topLeft })
    out.push(linear('h', topLeft, topRight, Z, 'top', 7))
    out.push(linear('v', 0, shoulder, 0, 'left', 5))
    for (const h of s.holes) { const w = chord(h.d / 2, at - h.y); if (w) out.push(linear('h', h.x - w / 2, h.x + w / 2, 0, 'bottom', 7)) }
    const k = pockets[0]
    if (k && at >= k.y0 && at <= k.y1) {
      // Extension lines start where the pocket wall meets the slope, so they never cross the part.
      out.push({ ...linear('h', k.x0, k.x1, k.floor, 'top', 7), startTo: topZ(p, k.x1) })
      // A pocket that runs through the bottom has no floor to dimension.
      if (k.floor > 0.05 && Math.abs(k.floor - shoulder) > 0.05) out.push(linear('v', 0, k.floor, X, 'right', 7))
    }
  } else if (plane === 'side') {
    const zt = topAt(s, at)
    out.push(linear('h', 0, Y, 0, 'bottom', 16))
    out.push(linear('v', 0, zt, 0, 'left', 7))
    for (const h of s.holes) { const w = chord(h.d / 2, at - h.x); if (w) out.push(linear('h', h.y - w / 2, h.y + w / 2, 0, 'bottom', 7)) }
    const k = pockets.find(q => at >= q.x0 && at <= q.x1)
    if (k) out.push(linear('h', k.y0, k.y1, k.floor, 'top', 7))
  } else {
    // Width of the cut face at this height: where the plane meets the two slopes.
    const xs: number[] = []
    for (let i = 0; i < p.length; i++) {
      const [x1, z1] = p[i]!, [x2, z2] = p[(i + 1) % p.length]!
      if (z1 !== z2 && at >= Math.min(z1, z2) && at <= Math.max(z1, z2)) xs.push(x1 + (x2 - x1) * (at - z1) / (z2 - z1))
      else if (x1 === x2 && at >= Math.min(z1, z2) && at <= Math.max(z1, z2)) xs.push(x1)
    }
    if (xs.length >= 2) out.push(linear('h', Math.min(...xs), Math.max(...xs), Y, 'bottom', 15))
    out.push(linear('v', 0, Y, Math.min(...xs, X), 'left', 14))
    const k = pockets[0]
    if (k && at >= k.floor) {
      // The pocket opens onto a sloped end, so at this height its visible edge starts where the slope is.
      const edge = Math.max(k.x0, xs.length ? Math.min(...xs) : 0)
      out.push(linear('h', edge, k.x1, Y, 'bottom', 7))
      out.push(linear('v', k.y0, k.y1, edge, 'left', 7))
    }
    for (const h of s.holes) out.push({ kind: 'diameter', axis: 'h', from: h.x - h.d / 2, to: h.x + h.d / 2, start: h.y, side: 'top', offset: 0, value: h.d, text: `Ø${fmt(h.d)}`, circle: { cx: h.x, cy: h.y, d: h.d } })
  }
  return out
}

/**
 * Section dimensions for the bracket family (see `features`). Only what the cutting plane really meets is
 * dimensioned, and each number measures lines that are on the section's page: where the plane cuts a slope the
 * length is taken from the slope, not from the part's bounding box.
 */
function bracketSectionDimensions(s: Prism, plane: DimPlane, at: number): Dimension[] {
  const f = features(s)
  if (!f) return []
  const { X, Y, notch, slot } = f
  const p = s.profile
  const out: Dimension[] = []
  // A hole's void spans the height of the material around it; its width is dimensioned in the middle of that void.
  const voidBand = (x: number) => {
    const lo = notch && x >= notch.x0 && x <= notch.x1 ? notch.h : 0
    const hi = slot && x >= slot.x0 && x <= slot.x1 ? slot.floor : topZ(p, x)
    return [lo, hi] as const
  }
  const inside = (width: number, a: number, b: number, v: number): Dimension => ({ ...linear('h', a, b, v, 'bottom', 0), lineAt: v, value: width, text: fmt(width) })

  if (plane === 'front') {
    // The slot and the notch run the whole depth, so the profile's sizes are the same in every front section.
    out.push(...viewDimensions({ ...s, pockets: slot ? [slot] : [] }, 'front'))
    for (const h of s.holes) {
      const w = chord(h.d / 2, at - h.y)
      if (!w) continue
      const [lo, hi] = voidBand(h.x)
      out.push(inside(w, h.x - w / 2, h.x + w / 2, (lo + hi) / 2))
    }
    const k = f.ends.find(q => at >= q.y0 && at <= q.y1)
    if (k) {
      // Extension lines start where each pocket wall meets the slope (or the end face), so they never cross the part.
      out.push({ ...linear('h', k.x0, k.x1, k.x0 <= 1e-6 ? k.floor : topZ(p, k.x0), 'top', 7), startTo: k.x1 >= X - 1e-6 ? k.floor : topZ(p, k.x1) })
    }
  } else if (plane === 'side') {
    const [lo, hi] = voidBand(at)
    out.push(linear('h', 0, Y, lo, 'bottom', 16))
    out.push(linear('v', lo, hi, 0, 'left', 7))
    for (const h of s.holes) {
      const w = chord(h.d / 2, at - h.x)
      if (w) out.push(inside(w, h.y - w / 2, h.y + w / 2, (lo + hi) / 2))
    }
    const k = f.ends.find(q => at >= q.x0 && at <= q.x1)
    if (k) out.push(linear('h', k.y0, k.y1, k.floor, 'top', 7))
  } else {
    // Width of the cut face at this height: where the plane meets the slopes and the notch walls.
    const xs: number[] = []
    for (let i = 0; i < p.length; i++) {
      const [x1, z1] = p[i]!, [x2, z2] = p[(i + 1) % p.length]!
      if (z1 !== z2 && at >= Math.min(z1, z2) && at <= Math.max(z1, z2)) xs.push(x1 + (x2 - x1) * (at - z1) / (z2 - z1))
    }
    const left = xs.length ? Math.min(...xs) : 0
    if (xs.length >= 2) out.push(linear('h', left, Math.max(...xs), Y, 'bottom', 15))
    out.push(linear('v', 0, Y, left, 'left', 14))
    if (slot && at >= slot.floor) out.push(linear('h', slot.x0, slot.x1, Y, 'bottom', 7))
    const k = f.ends.find(q => at >= q.floor)
    if (k) {
      const edge = Math.max(k.x0, left) // the pocket opens onto the sloped end, so its visible edge starts there
      out.push(linear('h', edge, k.x1, Y, 'bottom', 7))
      out.push(linear('v', k.y0, k.y1, edge, 'left', 7))
    }
    for (const h of s.holes) {
      const r = h.d / 2
      // The hole is only cut where there is material around it at this height.
      if (!contains(s, h.x + r + 0.5, h.y, at) && !contains(s, h.x - r - 0.5, h.y, at)) continue
      out.push({ kind: 'diameter', axis: 'h', from: h.x - r, to: h.x + r, start: h.y, side: 'top', offset: 0, value: h.d, text: `Ø${fmt(h.d)}`, circle: { cx: h.x, cy: h.y, d: h.d } })
    }
  }
  return out
}

/**
 * Dimensions of a part built from boxes: the overall size and every step along an axis, each size in one view only
 * (length and height in the front view, depth in the top view). Steps sit nearer the part than the overall size.
 */
export function cellDimensions(s: CellSolid, plane: DimPlane): Dimension[] {
  const out: Dimension[] = []
  const chain = (axis: 'h' | 'v', c: number[], side: Dimension['side'], start: number) => {
    const total = c[c.length - 1]! - c[0]!
    if (c.length > 2) for (let i = 0; i + 1 < c.length; i++) out.push(linear(axis, c[i]!, c[i + 1]!, start, side, 7))
    out.push(linear(axis, c[0]!, c[c.length - 1]!, start, side, c.length > 2 ? 16 : 7))
    return total
  }
  if (plane === 'front') { chain('h', s.xs, 'bottom', 0); chain('v', s.zs, 'left', 0) }
  if (plane === 'top') chain('v', s.ys, 'left', 0)
  return out
}
