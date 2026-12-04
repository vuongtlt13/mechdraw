import { describe, expect, it } from 'vitest'
import type { Prism } from './prism'
import { cutLine, defaultSectionAt, halfAxis, halfSection, planeSize, sectionDrawing, sectionRange } from './section'

const part: Prism = {
  profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 10], [70, 0]],
  depth: 38,
  pockets: [{ x0: 0, x1: 15, y0: 8, y1: 30, floor: 10 }, { x0: 55, x1: 70, y0: 8, y1: 30, floor: 10 }],
  holes: [{ x: 35, y: 19, d: 14 }],
}
const near = (a: number, b: number, tol = 0.5) => Math.abs(a - b) <= tol
type Edges = ReturnType<typeof sectionDrawing>['edges']
const hasLine = (edges: Edges, kind: string, a: [number, number], b: [number, number], tol = 0.6) =>
  edges.some(e => e.kind === kind && ((near(e.a[0], a[0], tol) && near(e.a[1], a[1], tol) && near(e.b[0], b[0], tol) && near(e.b[1], b[1], tol)) || (near(e.a[0], b[0], tol) && near(e.a[1], b[1], tol) && near(e.b[0], a[0], tol) && near(e.b[1], a[1], tol))))
/** Total hatched length: proportional to the cut area, so it is a quick check on how much material was cut. */
const hatchLength = (d: ReturnType<typeof sectionDrawing>) => d.hatch.reduce((s, e) => s + Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), 0)

describe('section geometry', () => {
  it('sizes each view and defaults to cutting in half', () => {
    expect(planeSize(part, 'front')).toEqual({ width: 70, height: 32 })
    expect(planeSize(part, 'side')).toEqual({ width: 38, height: 32 })
    expect(planeSize(part, 'top')).toEqual({ width: 70, height: 38 })
    expect(defaultSectionAt(part, 'front')).toBe(19); expect(defaultSectionAt(part, 'side')).toBe(35); expect(defaultSectionAt(part, 'top')).toBe(16)
    expect(sectionRange(part, 'side')).toEqual([0.5, 69.5])
  })

  it('front section through the hole shows the hole as a gap with its centre line, and the pockets as notches', () => {
    const d = sectionDrawing(part, { plane: 'front', at: 19 })
    // The hole walls at x = 28 and 42 run the full height.
    expect(hasLine(d.edges, 'visible', [28, 0], [28, 32])).toBe(true)
    expect(hasLine(d.edges, 'visible', [42, 0], [42, 32])).toBe(true)
    expect(d.edges.some(e => e.kind === 'center' && near(e.a[0], 35) && near(e.b[0], 35))).toBe(true)
    // Pocket floor and wall appear as the outline of the cut (y = 19 lies inside the pockets, 8..30).
    expect(hasLine(d.edges, 'visible', [0, 10], [15, 10])).toBe(true)
    expect(hasLine(d.edges, 'visible', [15, 10], [15, 27.4])).toBe(true)
    expect(d.hatch.length).toBeGreaterThan(10)
  })

  it('a section outside a pocket keeps the full profile and no pocket lines', () => {
    const d = sectionDrawing(part, { plane: 'front', at: 4 })
    expect(hasLine(d.edges, 'visible', [0, 10], [19, 32])).toBe(true)
    expect(hasLine(d.edges, 'visible', [0, 10], [15, 10])).toBe(false)
    expect(d.edges.some(e => e.kind === 'center')).toBe(false) // the hole is not cut at y = 4
  })

  it('has less hatching the more material a pocket removes', () => {
    const through = hatchLength(sectionDrawing(part, { plane: 'front', at: 19 }))
    const outside = hatchLength(sectionDrawing(part, { plane: 'front', at: 4 }))
    expect(through).toBeLessThan(outside)
  })

  it('side section through the hole axis is a full-height rectangle with a slot for the hole', () => {
    const d = sectionDrawing(part, { plane: 'side', at: 35 })
    // The bore runs from y = 12 to 26 and the rims of its far half cross the opening at the bottom and the top,
    // so those two edges are drawn without a gap from end to end.
    expect(hasLine(d.edges, 'visible', [0, 0], [38, 0], 0.6)).toBe(true)
    expect(hasLine(d.edges, 'visible', [0, 32], [38, 32], 0.6)).toBe(true)
    expect(hasLine(d.edges, 'visible', [12, 0], [12, 32])).toBe(true)
    expect(hasLine(d.edges, 'visible', [26, 0], [26, 32])).toBe(true)
    expect(d.edges.some(e => e.kind === 'center' && near(e.a[0], 19) && near(e.b[0], 19))).toBe(true)
  })

  it('side section through a pocket shows the pocket as a step', () => {
    const d = sectionDrawing(part, { plane: 'side', at: 8 })
    // At x = 8 the cut face is 10 + 22*8/19 = 19.26 high outside the pocket (y < 8 and y > 30) and only 10 high
    // inside it. Beyond the cut, the pocket's back wall rises to 10 + 22*15/19 = 27.37 where it meets the slope,
    // so the step edges at y = 8 and 30 run from the floor up to that height.
    const wall = 10 + 22 * 15 / 19, cutTop = 10 + 22 * 8 / 19
    expect(hasLine(d.edges, 'visible', [0, cutTop], [8, cutTop])).toBe(true)
    expect(hasLine(d.edges, 'visible', [30, cutTop], [38, cutTop])).toBe(true)
    expect(hasLine(d.edges, 'visible', [8, 10], [30, 10])).toBe(true)
    expect(hasLine(d.edges, 'visible', [8, 10], [8, wall])).toBe(true)
    expect(hasLine(d.edges, 'visible', [30, 10], [30, wall])).toBe(true)
    expect(hasLine(d.edges, 'visible', [8, wall], [30, wall])).toBe(true)
  })

  it('horizontal section through the pockets and the hole shows the circle and the pocket outlines', () => {
    const d = sectionDrawing(part, { plane: 'top', at: 16 })
    expect(d.circles).toEqual([{ cx: 35, cy: 19, d: 14 }])
    expect(d.edges.filter(e => e.kind === 'center')).toHaveLength(2)
    expect(hasLine(d.edges, 'visible', [15, 8], [15, 30])).toBe(true) // pocket wall in plan
    expect(hasLine(d.edges, 'visible', [0, 8], [15, 8])).toBe(true)
  })

  it('a horizontal section below the pocket floor has no pockets, and above the top it is empty', () => {
    const low = sectionDrawing(part, { plane: 'top', at: 5 })
    expect(hasLine(low.edges, 'visible', [15, 8], [15, 30])).toBe(false)
    expect(low.circles).toHaveLength(1)
    const high = sectionDrawing(part, { plane: 'top', at: 31.8 })
    expect(high.circles).toHaveLength(1)
    expect(hatchLength(high)).toBeLessThan(hatchLength(low))
  })

  it('never draws hidden lines in a section', () => {
    for (const plane of ['front', 'side', 'top'] as const) {
      const d = sectionDrawing(part, { plane, at: defaultSectionAt(part, plane) })
      expect(d.edges.every(e => e.kind === 'visible' || e.kind === 'center')).toBe(true)
    }
  })

  it('finds the axis of symmetry for a symmetric part and refuses an asymmetric one', () => {
    expect(halfAxis(part, 'front')).toEqual({ index: 0, at: 35 })
    expect(halfAxis(part, 'side')).toEqual({ index: 0, at: 19 })
    expect(halfAxis(part, 'top')).toEqual({ index: 1, at: 19 })
    const longPocket: Prism = { ...part, pockets: [{ ...part.pockets[0]!, x1: 22 }, part.pockets[1]!] }
    expect(halfAxis(longPocket, 'front')).toBeNull() // left and right differ along x
    expect(halfAxis(longPocket, 'side')).not.toBeNull() // still symmetric front to back
    const lowShoulder: Prism = { ...part, profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 4], [70, 0]] }
    expect(halfAxis(lowShoulder, 'front')).toBeNull()
    const offHole: Prism = { ...part, holes: [{ x: 35, y: 26, d: 14 }] }
    expect(halfAxis(offHole, 'side')).toBeNull()
    expect(halfAxis(offHole, 'front')).not.toBeNull()
  })

  it('tolerates the sub-millimetre noise of a drawing read from an image', () => {
    const noisy: Prism = { ...part, pockets: [{ ...part.pockets[0]!, x1: 15.3 }, { ...part.pockets[1]!, x0: 55.2 }], holes: [{ x: 34.9, y: 19.1, d: 14.4 }] }
    for (const plane of ['front', 'side', 'top'] as const) expect(halfAxis(noisy, plane)).not.toBeNull()
  })

  it('combined front view: outside on the left of the axis, section on the right, outline only when hidden lines are off', () => {
    const h = halfSection(part, { plane: 'front', at: 19 }, { hidden: false })!
    expect(h.axisLine).toEqual({ a: [35, -3], b: [35, 35], kind: 'center' })
    // Outside half: only the outline, with no pocket or hole lines because they are hidden from outside.
    expect(h.exterior.every(e => e.a[0] <= 35.001 && e.b[0] <= 35.001)).toBe(true)
    expect(hasLine(h.exterior, 'visible', [0, 10], [19, 32])).toBe(true)
    expect(h.exterior.some(e => Math.abs(e.a[0] - 15) < 0.5 && Math.abs(e.b[0] - 15) < 0.5)).toBe(false)
    expect(h.exterior.some(e => e.kind === 'hidden' as string)).toBe(false)
    // Section half: the hole wall at x = 42 and the right pocket step are cut.
    expect(h.section.every(e => e.a[0] >= 34.999 && e.b[0] >= 34.999)).toBe(true)
    expect(hasLine(h.section, 'visible', [42, 0], [42, 32])).toBe(true)
    expect(hasLine(h.section, 'visible', [55, 10], [70, 10])).toBe(true)
    expect(h.hatch.every(e => e.a[0] >= 34.999 && e.b[0] >= 34.999)).toBe(true)
    expect(h.hatch.length).toBeGreaterThan(5)
  })

  it('combined top view puts the section below the axis and splits the hole circle between the halves', () => {
    const h = halfSection(part, { plane: 'top', at: 16 })!
    expect(h.axis).toEqual({ index: 1, at: 19 })
    expect(h.hatch.every(e => e.a[1] >= 18.999 && e.b[1] >= 18.999)).toBe(true)
    expect(h.arcs).toHaveLength(2) // upper half-circle (outside) and lower half-circle (section)
    const ys = h.arcs.map(a => a.map(p => p[1]))
    expect(ys.some(a => a.every(y => y <= 19.001))).toBe(true)
    expect(ys.some(a => a.every(y => y >= 18.999))).toBe(true)
    for (const arc of h.arcs) for (const [x, y] of arc) expect(Math.hypot(x - 35, y - 19)).toBeCloseTo(7, 3)
  })

  it('shows hidden lines in the outside half by default, can drop them, and never has them in the section half', () => {
    const off = halfSection(part, { plane: 'front', at: 19 }, { hidden: false })!
    expect(off.exterior.some(e => e.kind === ('hidden' as string))).toBe(false)
    expect(halfSection(part, { plane: 'front', at: 19 })!.exterior.some(e => e.kind === ('hidden' as string))).toBe(true)
    const on = halfSection(part, { plane: 'front', at: 19 }, { hidden: true })!
    const hidden = on.exterior.filter(e => e.kind === ('hidden' as string))
    expect(hidden.length).toBeGreaterThan(0)
    // The hole wall at x = 28 and the left pocket (floor z = 10, wall x = 15) are hidden behind the outside faces.
    expect(hasLine(on.exterior, 'hidden' as never, [28, 0], [28, 32])).toBe(true)
    expect(hasLine(on.exterior, 'hidden' as never, [15, 10], [15, 27.4])).toBe(true)
    expect(hasLine(on.exterior, 'hidden' as never, [0, 10], [15, 10])).toBe(true)
    // Every hidden line is on the outside half (x <= 35); the right-hand hole wall at x = 42 belongs to the section.
    expect(hidden.every(e => e.a[0] <= 35.001 && e.b[0] <= 35.001)).toBe(true)
    expect(on.section.some(e => e.kind === ('hidden' as string))).toBe(false)
    // The outline itself is unchanged.
    expect(on.section).toEqual(off.section)
  })

  it('returns nothing for a part that is not symmetric about the axis', () => {
    const lowShoulder: Prism = { ...part, profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 4], [70, 0]] }
    expect(halfSection(lowShoulder, { plane: 'front', at: 19 })).toBeNull()
  })

  it('places the cutting-plane line on the reference view and points the sight toward the kept part', () => {
    expect(cutLine(part, { plane: 'front', at: 19 })).toEqual({ reference: 'top', a: [0, 19], b: [70, 19], dir: [0, -1] })
    expect(cutLine(part, { plane: 'side', at: 35 })).toEqual({ reference: 'front', a: [35, 0], b: [35, 32], dir: [1, 0] })
    expect(cutLine(part, { plane: 'top', at: 16 }).reference).toBe('front')
  })
})

describe('a hole that opens into a slot above and a notch below (bracket)', () => {
  const bracket: Prism = {
    profile: [[0, 0], [0, 15], [12, 40], [68, 40], [80, 15], [80, 0], [62.5, 0], [62.5, 5], [17.5, 5], [17.5, 0]],
    depth: 46,
    pockets: [{ x0: 23, x1: 57, y0: 0, y1: 46, floor: 30 }, { x0: 0, x1: 8, y0: 12, y1: 34, floor: 15 }, { x0: 72, x1: 80, y0: 12, y1: 34, floor: 15 }],
    holes: [{ x: 40, y: 23, d: 20 }],
  }
  // Visible horizontal edges at height z that together cover x0..x1 (rims join the roof and floor lines they touch).
  const covered = (at: number, z: number, x0: number, x1: number) => {
    const runs = sectionDrawing(bracket, { plane: 'front', at }).edges.filter(e => e.kind === 'visible' && Math.abs(e.a[1] - z) < 0.05 && Math.abs(e.b[1] - z) < 0.05)
    return runs.some(e => Math.min(e.a[0], e.b[0]) <= x0 + 0.05 && Math.max(e.a[0], e.b[0]) >= x1 - 0.05)
  }
  const strayAt = (at: number, z: number) => sectionDrawing(bracket, { plane: 'front', at }).edges.some(e => e.kind === 'visible' && Math.abs(e.a[1] - z) < 0.05 && Math.abs(e.b[1] - z) < 0.05 && Math.min(e.a[0], e.b[0]) > 29 && Math.max(e.a[0], e.b[0]) < 51)

  it('closes the bore at the notch roof (z = 5) and the slot floor (z = 30) across the opening', () => {
    expect(covered(23, 5, 30, 50)).toBe(true)
    expect(covered(23, 30, 30, 50)).toBe(true)
  })
  it('draws no rim at the part\'s bottom (z = 0) or top (z = 40), where the hole is already open', () => {
    expect(strayAt(23, 0)).toBe(false)
    expect(strayAt(23, 40)).toBe(false)
  })
  it('narrows the opening with the chord when the plane is off the hole axis', () => {
    // 6 mm off the axis the bore is 2 * sqrt(100 - 36) = 16 mm wide: x 32..48.
    expect(covered(29, 5, 32, 48)).toBe(true)
    expect(covered(29, 30, 32, 48)).toBe(true)
  })
})
