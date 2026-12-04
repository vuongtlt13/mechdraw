import { describe, expect, it } from 'vitest'
import { cellIndex, contains, fullSolid, isoVisibleKeys, mergeCollinear, trueEdges, type CellSolid } from './cells'

/** A 40 x 30 x 20 block with a 10 x 30 x 10 step cut out of the top at x = 30..40 (open to the right). */
function stepped(): CellSolid {
  const s = fullSolid([0, 30, 40], [0, 30], [0, 10, 20])
  s.occ[cellIndex(s, 1, 0, 1)] = false
  return s
}

describe('trueEdges', () => {
  it('gives a plain box its twelve edges, one segment each', () => {
    const e = trueEdges(fullSolid([0, 40], [0, 30], [0, 20]))
    expect(e).toHaveLength(12)
  })
  it('draws no line across a flat face split by the lattice', () => {
    // The same box, but the lattice also has a cut at x = 20: still twelve edges, now in 16 segments.
    const e = trueEdges(fullSolid([0, 20, 40], [0, 30], [0, 20]))
    expect(e).toHaveLength(16)
    expect(e.some(g => g.a[0] === 20 && g.b[0] === 20)).toBe(false) // nothing runs across x = 20
  })
  it('finds the edges a step adds', () => {
    const e = trueEdges(stepped())
    expect(e.some(g => g.axis === 'y' && g.a[0] === 30 && g.a[2] === 20)).toBe(true) // top of the riser
    expect(e.some(g => g.axis === 'y' && g.a[0] === 30 && g.a[2] === 10)).toBe(true) // foot of the riser
  })
})

describe('contains', () => {
  it('is false in the removed cell and on the outside, true elsewhere', () => {
    const s = stepped()
    expect(contains(s, 35, 15, 15)).toBe(false)
    expect(contains(s, 35, 15, 5)).toBe(true)
    expect(contains(s, 10, 15, 15)).toBe(true)
    expect(contains(s, 50, 15, 5)).toBe(false)
  })
})

describe('isoVisibleKeys', () => {
  it('sees nine of a box\'s twelve edges: the three at the far corner are hidden', () => {
    expect(isoVisibleKeys(fullSolid([0, 40], [0, 30], [0, 20])).size).toBe(9)
  })
  it('hides the foot of a riser that faces away from the viewer but keeps its top edge', () => {
    // The step is open toward +x; the viewer stands on the -x side, so the riser at x = 30 faces away.
    const s = stepped(), seen = isoVisibleKeys(s)
    const find = (z: number) => trueEdges(s).find(g => g.axis === 'y' && g.a[0] === 30 && g.a[2] === z)!
    expect(seen.has(find(20).key)).toBe(true)
    expect(seen.has(find(10).key)).toBe(false)
  })
})

describe('mergeCollinear', () => {
  it('turns the sixteen segments of a box split at x = 20 back into its twelve edges', () => {
    expect(mergeCollinear(trueEdges(fullSolid([0, 20, 40], [0, 30], [0, 20])))).toHaveLength(12)
  })
  it('does not join segments that are on one line but have a gap between them', () => {
    const s = fullSolid([0, 10, 20, 30], [0, 10], [0, 10])
    s.occ[cellIndex(s, 1, 0, 0)] = false // a slot through the middle of the block
    const edges = mergeCollinear(trueEdges(s)).filter(e => e.a[1] === 0 && e.a[2] === 10 && e.a[0] !== e.b[0])
    expect(edges.length).toBe(2) // top-front edge is broken by the slot, not drawn across it
  })
})
