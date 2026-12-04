import { describe, expect, it } from 'vitest'
import { compareProjectedSegments } from './projection-match'

describe('compareProjectedSegments', () => {
  it('matches an input edge split into separate model segments', () => {
    const result = compareProjectedSegments([{ a: [0, 0], b: [10, 0] }], [{ a: [0, 0], b: [5, 0] }, { a: [5, 0], b: [10, 0] }], 0.1, 0.2)
    expect(result.inputCoverage).toBeCloseTo(1)
    expect(result.modelCoverage).toBeCloseTo(1)
  })
  it('reports both omitted input edges and invented model edges', () => {
    const result = compareProjectedSegments([{ a: [0, 0], b: [10, 0] }, { a: [0, 4], b: [10, 4] }], [{ a: [0, 0], b: [10, 0] }, { a: [0, 8], b: [10, 8] }], 0.2, 0.5)
    expect(result.inputCoverage).toBeCloseTo(0.5)
    expect(result.modelCoverage).toBeCloseTo(0.5)
    expect(result.missingInput).toEqual([1]); expect(result.extraModel).toEqual([1])
  })
  it('does not report empty drawings as a perfect match', () => {
    expect(compareProjectedSegments([], [], 1, 1).inputCoverage).toBe(0)
  })
  it('rejects a nonpositive sampling interval', () => {
    expect(() => compareProjectedSegments([], [], 1, 0)).toThrow(RangeError)
  })
})
