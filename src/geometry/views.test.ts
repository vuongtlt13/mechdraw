import { describe, expect, it } from 'vitest'
import type { Prism } from './prism'
import { viewCircles, viewEdges } from './views'

const part: Prism = {
  profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 10], [70, 0]],
  depth: 38,
  pockets: [{ x0: 0, x1: 15, y0: 8, y1: 30, floor: 10 }, { x0: 55, x1: 70, y0: 8, y1: 30, floor: 10 }],
  holes: [{ x: 35, y: 19, d: 14 }],
}
const has = (edges: ReturnType<typeof viewEdges>, kind: string, x1: number, y1: number, x2: number, y2: number, tol = 1) =>
  edges.some(e => e.kind === kind && ((Math.hypot(e.a[0] - x1, e.a[1] - y1) < tol && Math.hypot(e.b[0] - x2, e.b[1] - y2) < tol) || (Math.hypot(e.a[0] - x2, e.a[1] - y2) < tol && Math.hypot(e.b[0] - x1, e.b[1] - y1) < tol)))

describe('viewEdges', () => {
  it('draws the hole as hidden lines in the front view and the pocket floor as hidden too', () => {
    const f = viewEdges(part, 'front')
    expect(f.some(e => e.kind === 'hidden' && Math.abs(e.a[0] - 28) < 0.6 && Math.abs(e.b[0] - 28) < 0.6)).toBe(true)
    expect(f.some(e => e.kind === 'hidden' && Math.abs(e.a[0] - 42) < 0.6 && Math.abs(e.b[0] - 42) < 0.6)).toBe(true)
    expect(has(f, 'visible', 0, 0, 70, 0)).toBe(true)
    expect(has(f, 'visible', 19, 32, 51, 32)).toBe(true)
  })

  it('keeps hidden hole lines unbroken where a visible line merely crosses them', () => {
    const length = (edges: ReturnType<typeof viewEdges>, x: number) =>
      edges.filter(e => e.kind === 'hidden' && Math.abs(e.a[0] - x) < 0.6 && Math.abs(e.b[0] - x) < 0.6).reduce((sum, e) => sum + Math.abs(e.b[1] - e.a[1]), 0)
    // Front view: the hole lines at x = 28 and 42 run the full 32 mm height.
    const f = viewEdges(part, 'front')
    expect(length(f, 28)).toBeGreaterThan(31); expect(length(f, 42)).toBeGreaterThan(31)
    // Side view: the hole lines at depth 12 and 26 cross the pocket floor (z = 10) and the pocket's top edge (z = 27)
    // but are still drawn over the whole height.
    const s = viewEdges(part, 'side')
    expect(length(s, 12)).toBeGreaterThan(31); expect(length(s, 26)).toBeGreaterThan(31)
  })

  it('shows the hole as a full circle outline source and no hidden lines in the top view', () => {
    const t = viewEdges(part, 'top')
    expect(t.filter(e => e.kind === 'hidden')).toHaveLength(0)
    expect(viewCircles(part, 'top')).toEqual([{ cx: 35, cy: 19, d: 14 }])
    expect(viewCircles(part, 'front')).toEqual([])
  })

  it('puts a centre line through the hole in every view', () => {
    for (const plane of ['front', 'top', 'side'] as const) expect(viewEdges(part, plane).some(e => e.kind === 'center')).toBe(true)
    const top = viewEdges(part, 'top').filter(e => e.kind === 'center')
    expect(top).toHaveLength(2)
  })

  it('side view: outline is the full depth by height, with the hole and pocket floors hidden', () => {
    const s = viewEdges(part, 'side')
    expect(has(s, 'visible', 0, 0, 38, 0)).toBe(true)
    expect(s.some(e => e.kind === 'hidden' && Math.abs(e.a[0] - 12) < 0.6 && Math.abs(e.b[0] - 12) < 0.6)).toBe(true)
    expect(s.some(e => e.kind === 'hidden' && Math.abs(e.a[0] - 26) < 0.6 && Math.abs(e.b[0] - 26) < 0.6)).toBe(true)
    // The pockets open onto the end face, so seen from the left their floor edge and walls are visible, not hidden.
    expect(has(s, 'visible', 0, 10, 38, 10)).toBe(true)
    expect(s.some(e => e.kind === 'visible' && Math.abs(e.a[0] - 8) < 0.6 && Math.abs(e.b[0] - 8) < 0.6)).toBe(true)
    expect(s.some(e => e.kind === 'visible' && Math.abs(e.a[0] - 30) < 0.6 && Math.abs(e.b[0] - 30) < 0.6)).toBe(true)
    // The back wall of the pocket meets the slope at z = 10 + 22 * 15 / 19 ≈ 27.4, closing the pocket's outline.
    expect(has(s, 'visible', 8, 27.37, 30, 27.37, 0.8)).toBe(true)
  })
})

describe('round groove across the part (cylinder along y)', () => {
  // 70 x 38 x 32 block, slanted on the right, with an R15 groove centred at the top: it meets the top at x = 13 and 43.
  const groove: Prism = { profile: [[0, 0], [0, 32], [56, 32], [70, 10], [70, 0]], depth: 38, pockets: [], holes: [], cuts: [{ x: 28, z: 32, r: 15 }] }
  const reach = (e: { a: [number, number]; b: [number, number] }) => Math.max(e.a[1], e.b[1])

  it('removes material inside the cylinder and nothing outside it', async () => {
    const { contains } = await import('./prism')
    expect(contains(groove, 28, 19, 31)).toBe(false) // just under the top, in the groove
    expect(contains(groove, 28, 19, 18)).toBe(false) // just above the groove floor (z = 32 - 15 = 17)
    expect(contains(groove, 28, 19, 16)).toBe(true) // just below it
    expect(contains(groove, 5, 19, 31)).toBe(true) // beside it
  })
  it('gives the top surface its lowest point at the centre of the groove', async () => {
    const { topAt } = await import('./views')
    expect(topAt(groove, 28)).toBeCloseTo(17, 6) // 32 - 15
    expect(topAt(groove, 10)).toBe(32) // outside the cut
    expect(topAt(groove, 13)).toBeCloseTo(32, 6) // the groove meets the top
  })
  it('shows the arc as the outline of the front view, between the two flat tops', () => {
    const front = viewEdges(groove, 'front').filter(e => e.kind === 'visible')
    const arc = front.filter(e => Math.hypot(e.a[0] - 28, e.a[1] - 32) < 15.5 && Math.hypot(e.b[0] - 28, e.b[1] - 32) < 15.5)
    expect(arc.length).toBeGreaterThan(20) // a polyline, not a straight chord
    expect(Math.min(...arc.map(e => Math.min(e.a[1], e.b[1])))).toBeCloseTo(17, 0)
    expect(front.some(e => Math.abs(e.a[1] - 32) < 0.3 && Math.abs(e.b[1] - 32) < 0.3 && e.a[0] >= 42.5 && e.b[0] <= 56.5)).toBe(true) // right flat top
  })
  it('shows the groove edges as vertical lines in the top view and its floor as a hidden line in the side view', () => {
    const top = viewEdges(groove, 'top').filter(e => e.kind === 'visible')
    for (const x of [13, 43]) expect(top.some(e => Math.abs(e.a[0] - x) < 0.5 && Math.abs(e.b[0] - x) < 0.5 && Math.abs(e.a[1] - e.b[1]) > 30)).toBe(true)
    const all = viewEdges(groove, 'side')
    // Seen from the left, the wall at x < 13 is 32 mm high and hides the groove floor (z = 17), so it is dashed.
    const floor = (kind: string) => all.some(e => e.kind === kind && Math.abs(e.a[1] - 17) < 0.3 && Math.abs(e.b[1] - 17) < 0.3 && Math.abs(e.b[0] - e.a[0]) > 30)
    expect(floor('hidden')).toBe(true); expect(floor('visible')).toBe(false)
    expect(Math.max(...all.filter(e => e.kind === 'visible').map(reach))).toBe(32)
  })
})
