import { describe, expect, it } from 'vitest'
import { cellIndex, contains, fullSolid, isoVisibleSegments, type CellSolid } from '../geometry/cells'
import { isoProject, type P2, type P3 } from '../geometry/iso'
import { inferIso } from './iso-infer'

const W = 700, H = 500, S = 5 // px per mm
const ORIGIN: P2 = [160, 330]

/** The solid drawn the way the AI would return it: visible edges, plus three dimension lines with labels. */
function drawing(s: CellSolid, jitter = 0) {
  let seed = 7
  const noise = () => { seed = (seed * 16807) % 2147483647; return ((seed / 2147483647) - 0.5) * 2 * jitter }
  const pt = (p: P3): { x: number; y: number } => { const q = isoProject(p, ORIGIN, S); return { x: (q[0] + noise()) / W, y: (q[1] + noise()) / H } }
  const entities: any[] = isoVisibleSegments(s).map(e => ({ type: 'line', style: 'visible', start: pt(e.a), end: pt(e.b) }))
  const X = s.xs[s.xs.length - 1]!, Y = s.ys[s.ys.length - 1]!, Z = s.zs[s.zs.length - 1]!
  const dim = (a: P3, b: P3, text: string) => {
    entities.push({ type: 'line', style: 'dimension', start: pt(a), end: pt(b), arrows: 'both' })
    const m = pt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])
    return { text, position: m, dimensionIndex: entities.length - 1 }
  }
  const labels = [dim([0, Y + 8, 0], [X, Y + 8, 0], String(X)), dim([X + 8, 0, 0], [X + 8, Y, 0], String(Y)), dim([-8, 0, 0], [-8, 0, Z], String(Z))]
  return { entities, labels, warnings: [] }
}

/** 60 x 40 x 30 block with a 20-wide notch through its full depth, 12 deep, at the top middle (a U shape). */
function uShape() {
  const s = fullSolid([0, 20, 40, 60], [0, 40], [0, 18, 30])
  s.occ[cellIndex(s, 1, 0, 1)] = false
  return s
}

describe('inferIso', () => {
  it('rebuilds a plain box from its isometric drawing', () => {
    const r = inferIso(drawing(fullSolid([0, 60], [0, 40], [0, 30])), W, H)
    expect(r.warnings.join(' ')).not.toContain('lệch')
    expect(r.solid).not.toBeNull()
    expect(r.scale).toBeCloseTo(S, 1)
    expect(r.solid!.xs).toEqual([0, 60]); expect(r.solid!.ys).toEqual([0, 40]); expect(r.solid!.zs).toEqual([0, 30])
  })

  it('finds the notch of a U-shaped part and puts every printed size on the solid', () => {
    const r = inferIso(drawing(uShape()), W, H)
    expect(r.solid).not.toBeNull()
    const s = r.solid!
    expect(contains(s, 30, 20, 25)).toBe(false) // inside the notch
    expect(contains(s, 10, 20, 25)).toBe(true) // left arm
    expect(contains(s, 50, 20, 25)).toBe(true) // right arm
    expect(contains(s, 30, 20, 5)).toBe(true) // floor under the notch
    expect(r.missing).toBeLessThan(0.5); expect(r.extra).toBeLessThan(0.5)
  })

  it('survives a pixel or two of reading error and puts the printed sizes on the solid exactly', () => {
    const r = inferIso(drawing(uShape(), 1.2), W, H)
    expect(r.solid).not.toBeNull()
    // Overall sizes are printed, so they come out exact; the inner 20 and 18 are not printed but are within 0.4 mm of
    // a whole number, so they are rounded and the rounding is declared.
    const s = r.solid!
    expect(s.xs).toEqual([0, 20, 40, 60]); expect(s.ys).toEqual([0, 40]); expect(s.zs).toEqual([0, 18, 30])
    expect(r.assumptions.join(' ')).toContain('làm tròn')
    expect(r.assumptions.join(' ')).toContain('60')
  })

  it('measures only the span between two internal arrowheads', () => {
    const d = drawing(fullSolid([0, 60], [0, 40], [0, 30]))
    const line = d.entities[d.labels[0]!.dimensionIndex]!
    // The line extends from -30 to 90 mm; the arrowheads at 25% and 75% mark the actual 60 mm.
    const a = isoProject([-30, 48, 0], ORIGIN, S), b = isoProject([90, 48, 0], ORIGIN, S)
    line.start = { x: a[0] / W, y: a[1] / H }; line.end = { x: b[0] / W, y: b[1] / H }
    line.arrows = 'none'; line.midArrows = [{ at: 0.25, reverse: false }, { at: 0.75, reverse: true }]
    const r = inferIso(d, W, H)
    expect(r.scale).toBeCloseTo(5)
    expect(r.warnings.join(' ')).not.toContain('lệch')
  })

  it('does not use a dimension line whose arrowheads are ambiguous', () => {
    const d = drawing(fullSolid([0, 60], [0, 40], [0, 30]))
    const line = d.entities[d.labels[0]!.dimensionIndex]!
    line.arrows = 'none'
    const r = inferIso(d, W, H)
    expect(r.scale).toBeCloseTo(5)
    expect(r.warnings.join(' ')).toContain('cần đúng hai mũi tên')
  })

  it('accepts a small pixel discrepancy on a short dimension without asking for edits', () => {
    const d = drawing(fullSolid([0, 60], [0, 40], [0, 30]))
    const start = isoProject([0, 0, 0], ORIGIN, S), end = isoProject([6.7, 0, 0], ORIGIN, S)
    d.entities.push({ type: 'line', style: 'dimension', arrows: 'both', start: { x: start[0] / W, y: start[1] / H }, end: { x: end[0] / W, y: end[1] / H } })
    d.labels.push({ text: '6', position: { x: 0.4, y: 0.4 }, dimensionIndex: d.entities.length - 1 })
    const r = inferIso(d, W, H)
    expect(r.scale).toBeCloseTo(5)
    expect(r.warnings.join(' ')).not.toContain('"6" lệch')
    expect(r.evidence.join(' ')).toContain('ưu tiên số ghi 6 mm')
  })

  it('still flags a large discrepancy in pixels', () => {
    const d = drawing(fullSolid([0, 60], [0, 40], [0, 30]))
    const start = isoProject([0, 0, 0], ORIGIN, S), end = isoProject([12, 0, 0], ORIGIN, S)
    d.entities.push({ type: 'line', style: 'dimension', arrows: 'both', start: { x: start[0] / W, y: start[1] / H }, end: { x: end[0] / W, y: end[1] / H } })
    d.labels.push({ text: '8', position: { x: 0.4, y: 0.4 }, dimensionIndex: d.entities.length - 1 })
    expect(inferIso(d, W, H).warnings.join(' ')).toContain('"8" lệch')
  })

  it('refuses a drawing with an arc rather than guessing', () => {
    const d = drawing(fullSolid([0, 60], [0, 40], [0, 30]))
    d.entities.push({ type: 'ellipse', style: 'visible', start: { x: 0.3, y: 0.3 }, end: { x: 0.4, y: 0.4 } })
    const r = inferIso(d, W, H)
    expect(r.solid).toBeNull()
    expect(r.warnings.join(' ')).toContain('cung')
  })

  it('refuses a line that follows none of the three axes (a slanted face)', () => {
    const d = drawing(fullSolid([0, 60], [0, 40], [0, 30]))
    d.entities.push({ type: 'line', style: 'visible', start: { x: 0.1, y: 0.1 }, end: { x: 0.3, y: 0.1 } })
    const r = inferIso(d, W, H)
    expect(r.solid).toBeNull()
    expect(r.warnings.join(' ')).toContain('không song song các trục')
  })
})
