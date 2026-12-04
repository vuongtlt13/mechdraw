import { describe, expect, it } from 'vitest'
import { classifyEdge, isoProject, liftVertices, type P2, type P3 } from './iso'

const box = (X: number, Y: number, Z: number, scale = 4, origin: P2 = [100, 300]) => {
  const p = (x: number, y: number, z: number): P2 => isoProject([x, y, z] as P3, origin, scale)
  const segs: { a: P2; b: P2 }[] = []
  for (const [a, b] of [
    [[0, 0, 0], [X, 0, 0]], [[0, Y, 0], [X, Y, 0]], [[0, 0, Z], [X, 0, Z]], [[0, Y, Z], [X, Y, Z]],
    [[0, 0, 0], [0, Y, 0]], [[X, 0, 0], [X, Y, 0]], [[0, 0, Z], [0, Y, Z]], [[X, 0, Z], [X, Y, Z]],
    [[0, 0, 0], [0, 0, Z]], [[X, 0, 0], [X, 0, Z]], [[0, Y, 0], [0, Y, Z]], [[X, Y, 0], [X, Y, Z]],
  ] as [P3, P3][]) segs.push({ a: p(...a), b: p(...b) })
  return segs
}

describe('isoProject', () => {
  it('sends x up-right, y down-right and z up, 1:1 along each axis', () => {
    const o = isoProject([0, 0, 0]), x = isoProject([10, 0, 0]), y = isoProject([0, 10, 0]), z = isoProject([0, 0, 10])
    expect(Math.hypot(x[0] - o[0], x[1] - o[1])).toBeCloseTo(10)
    expect(x[0]).toBeGreaterThan(0); expect(x[1]).toBeLessThan(0)
    expect(y[0]).toBeGreaterThan(0); expect(y[1]).toBeGreaterThan(0)
    expect(z).toEqual([0, -10])
  })
  it('is a true isometric projection: the two rows are orthogonal and equally long', () => {
    const r1 = [1, 0, 0].map((_, i) => isoProject([i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0])[0])
    const r2 = [0, 1, 2].map(i => isoProject([i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0])[1])
    expect(r1[0]! * r2[0]! + r1[1]! * r2[1]! + r1[2]! * r2[2]!).toBeCloseTo(0)
    expect(Math.hypot(...r1)).toBeCloseTo(Math.hypot(...r2))
  })
})

describe('classifyEdge', () => {
  it('names the axis and the signed length, and refuses an off-axis line', () => {
    const o: P2 = [0, 0]
    expect(classifyEdge(o, isoProject([7, 0, 0]))).toMatchObject({ axis: 'x', signed: expect.closeTo(7, 5) })
    expect(classifyEdge(isoProject([0, 5, 0]), o)).toMatchObject({ axis: 'y', signed: expect.closeTo(-5, 5) })
    expect(classifyEdge(o, [0, -9])).toMatchObject({ axis: 'z' })
    expect(classifyEdge(o, [10, 0])).toBeNull() // horizontal on the page is no isometric axis
  })
  it('tolerates a pixel or two of reading error', () => {
    const b = isoProject([20, 0, 0], [0, 0], 3)
    expect(classifyEdge([0, 0], [b[0] + 1, b[1] - 1])?.axis).toBe('x')
  })
})

describe('liftVertices', () => {
  it('recovers the dimensions of a box from its twelve drawn edges', () => {
    const scale = 4
    const r = liftVertices(box(70, 38, 32, scale))
    expect(r.points.size).toBe(8)
    expect(r.conflicts).toEqual([])
    const all = [...r.points.values()]
    const span = (i: number) => (Math.max(...all.map(p => p[i]!)) - Math.min(...all.map(p => p[i]!))) / scale
    expect(span(0)).toBeCloseTo(70, 1); expect(span(1)).toBeCloseTo(38, 1); expect(span(2)).toBeCloseTo(32, 1)
  })
  it('reports a line that does not close the loop', () => {
    // One corner mis-read by 6 px along x: all three edges meeting there follow it, so the vertex stays
    // connected, but the loops around it no longer close.
    const segs = box(40, 30, 20), corner = isoProject([40, 30, 20], [100, 300], 4)
    const moved: P2 = [corner[0] + 6 * 0.866, corner[1] - 3]
    const bent = segs.map(s => ({
      a: Math.hypot(s.a[0] - corner[0], s.a[1] - corner[1]) < 0.01 ? moved : s.a,
      b: Math.hypot(s.b[0] - corner[0], s.b[1] - corner[1]) < 0.01 ? moved : s.b,
    }))
    expect(liftVertices(bent, 3, 2).conflicts.length).toBeGreaterThan(0)
    expect(liftVertices(segs, 3, 2).conflicts).toEqual([])
  })
  it('skips slanted edges instead of placing anything with them', () => {
    const r = liftVertices([...box(10, 10, 10), { a: [0, 0], b: [50, 0] }])
    expect(r.skipped).toEqual([12])
  })
})
