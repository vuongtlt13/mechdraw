import { describe, expect, it } from 'vitest'
import { autoLinkLabels } from './calibrate'
import { backProject } from './backproject'
import { inferPrism } from './infer'

const W = 400, H = 400, S = 3 // 3 px per mm
const L = (x1: number, y1: number, x2: number, y2: number, style: 'visible' | 'dimension' = 'visible', extra = {}) =>
  ({ type: 'line' as const, style, start: { x: x1 / W, y: y1 / H }, end: { x: x2 / W, y: y2 / H }, ...extra })

// Part 60 x 30 x 24 mm: trapezoid front view over a plain top view, one through hole Ø12 and no pockets.
function drawing(withHoleLines: boolean, withSlopeLines = true) {
  const x0 = 60, fz = 140, ty = 200 // front bottom edge at y=140, top view starts at y=200
  const X = (mm: number) => x0 + mm * S
  const entities = [
    L(X(0), fz, X(60), fz), L(X(0), fz, X(0), fz - 10 * S), L(X(0), fz - 10 * S, X(15), fz - 24 * S), L(X(15), fz - 24 * S, X(45), fz - 24 * S), L(X(45), fz - 24 * S, X(60), fz - 10 * S), L(X(60), fz - 10 * S, X(60), fz),
    L(X(0), ty, X(60), ty), L(X(60), ty, X(60), ty + 30 * S), L(X(60), ty + 30 * S, X(0), ty + 30 * S), L(X(0), ty + 30 * S, X(0), ty),
    { type: 'ellipse' as const, style: 'visible' as const, start: { x: X(24) / W, y: (ty + 9 * S) / H }, end: { x: X(36) / W, y: (ty + 21 * S) / H } },
    L(X(0), fz + 15, X(60), fz + 15, 'dimension', { arrows: 'both' }), // 60
    L(X(0) - 20, ty, X(0) - 20, ty + 30 * S, 'dimension', { arrows: 'both' }), // 30
    L(X(0) - 20, fz - 24 * S, X(0) - 20, fz, 'dimension', { arrows: 'both' }), // 24
  ]
  // A real top view shows where the slopes meet the flat top, at x = 15 and x = 45.
  if (withSlopeLines) entities.push(L(X(15), ty, X(15), ty + 30 * S), L(X(45), ty, X(45), ty + 30 * S))
  if (withHoleLines) entities.push(L(X(24), fz - 24 * S, X(24), fz), L(X(36), fz - 24 * S, X(36), fz))
  const n = entities.length
  return {
    entities, warnings: [],
    labels: [
      { text: '60', position: { x: X(30) / W, y: (fz + 8) / H } },
      { text: '30', position: { x: (X(0) - 28) / W, y: (ty + 45) / H } },
      { text: '24', position: { x: (X(0) - 28) / W, y: (fz - 36) / H } },
    ],
    n,
  }
}

describe('inferPrism + backProject', () => {
  it('rebuilds a trapezoid prism with a through hole and the back-projection matches', () => {
    const d = drawing(true)
    const linked = autoLinkLabels(d, W, H).analysis
    const r = inferPrism(linked, W, H)
    expect(r.solid).not.toBeNull()
    expect(r.solid!.holes).toHaveLength(1)
    expect(r.solid!.holes[0]!.d).toBeCloseTo(12, 0)
    expect(r.solid!.depth).toBeCloseTo(30, 0)
    expect(r.evidence.join(' ')).toContain('lỗ xuyên')
    for (const c of backProject(r.solid!, linked, W, H)) {
      expect(c.inputCovered).toBeGreaterThan(0.95)
      expect(c.modelCovered).toBeGreaterThan(0.95)
    }
  })

  it('reports model edges missing from an incomplete drawing instead of hiding the gap', () => {
    const linked = autoLinkLabels(drawing(true, false), W, H).analysis
    const solid = inferPrism(linked, W, H).solid!
    const top = backProject(solid, linked, W, H).find(c => c.view === 'top')!
    expect(top.modelCovered).toBeLessThan(0.9)
    expect(top.extra.length).toBe(2)
  })

  it('refuses to call a circle a through hole when the front view has no matching lines', () => {
    const linked = autoLinkLabels(drawing(false), W, H).analysis
    const r = inferPrism(linked, W, H)
    expect(r.solid!.holes).toHaveLength(0)
    expect(r.warnings.join(' ')).toContain('chưa kết luận lỗ xuyên')
  })

  it('mirrors left and right features that differ only by drawing noise, and says so', () => {
    const d = drawing(true)
    // Nudge the right shoulder and the hole by under a millimetre: noise, not a real asymmetry.
    d.entities[4] = L(60 + 45 * S, 140 - 72, 60 + 60 * S, 140 - 30 + 2)
    d.entities[5] = L(60 + 60 * S, 140 - 30 + 2, 60 + 60 * S, 140)
    const r = inferPrism(autoLinkLabels(d, W, H).analysis, W, H)
    const p = r.solid!.profile
    expect(p[1]![1]).toBeCloseTo(p[4]![1], 6)
    expect(p[2]![0]).toBeCloseTo(60 - p[3]![0], 6)
    expect(r.assumptions.join(' ')).toContain('đối xứng')
  })

  it('keeps a real asymmetry instead of erasing it', () => {
    const d = drawing(true)
    // Right shoulder 6 mm lower than the left one is well beyond drawing noise.
    d.entities[4] = L(60 + 45 * S, 140 - 72, 60 + 60 * S, 140 - 12)
    d.entities[5] = L(60 + 60 * S, 140 - 12, 60 + 60 * S, 140)
    const r = inferPrism(autoLinkLabels(d, W, H).analysis, W, H)
    const p = r.solid!.profile
    expect(Math.abs(p[1]![1] - p[4]![1])).toBeGreaterThan(5)
    expect(r.assumptions.join(' ')).not.toContain('đối xứng')
  })

  it('treats lines an AI labelled "unknown" as object edges, so pockets and holes are still found', () => {
    const d = drawing(true)
    // The thin hole lines come back as "unknown" from some AIs; they are still the hole's edges.
    for (const e of d.entities) if (e.style === 'visible' && e.type === 'line' && e.start.x === e.end.x && e.start.x !== 60 / W && e.start.x !== (60 + 60 * S) / W && e.start.y < 0.4) (e as { style: string }).style = 'unknown'
    const r = inferPrism(autoLinkLabels(d, W, H).analysis, W, H)
    expect(r.solid!.holes).toHaveLength(1)
    expect(r.solid!.holes[0]!.d).toBeCloseTo(12, 0)
  })

  it('does not guess when the views are not recognised', () => {
    const r = inferPrism({ entities: [], labels: [], warnings: [] }, W, H)
    expect(r.solid).toBeNull()
    expect(r.warnings.length).toBeGreaterThan(0)
  })

  it('a wrong model scores clearly lower than the right one', () => {
    const linked = autoLinkLabels(drawing(true), W, H).analysis
    const good = inferPrism(linked, W, H).solid!
    const bad = { ...good, holes: [] }
    const score = (s: typeof good) => backProject(s, linked, W, H).reduce((m, c) => Math.min(m, c.inputCovered), 1)
    expect(score(good) - score(bad)).toBeGreaterThan(0.1)
  })
})
