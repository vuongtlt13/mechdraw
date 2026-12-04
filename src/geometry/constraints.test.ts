import { describe, expect, it } from 'vitest'
import { isoProject } from './iso'
import { solveVertices } from './constraints'

describe('solveVertices', () => {
  it('recovers an inclined edge when its endpoints lie in the same y plane', () => {
    const points = [isoProject([0, 0, 0], [100, 100], 4), isoProject([10, 0, 20], [100, 100], 4)]
    const result = solveVertices(points, 4, [], [{ from: 0, to: 1, axis: 'y' }])
    expect(result).not.toBeNull()
    expect(result!.points[1]![0]).toBeCloseTo(10)
    expect(result!.points[1]![1]).toBeCloseTo(0)
    expect(result!.points[1]![2]).toBeCloseTo(20)
  })
  it('does not invent depth for an unconstrained inclined edge', () => {
    const points = [isoProject([0, 0, 0]), isoProject([10, 0, 20])]
    expect(solveVertices(points, 1, [], [])).toBeNull()
  })
  it('rejects incompatible dimensions', () => {
    const points = [isoProject([0, 0, 0], [0, 0], 4), isoProject([10, 0, 0], [0, 0], 4)]
    expect(solveVertices(points, 4, [{ from: 0, to: 1, axis: 'x', value: 40 }], [{ from: 0, to: 1, axis: 'y' }, { from: 0, to: 1, axis: 'z' }])).toBeNull()
  })
})
