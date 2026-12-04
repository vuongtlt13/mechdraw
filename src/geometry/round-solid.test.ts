import { describe, expect, it } from 'vitest'
import { cellIndex, fullSolid } from './cells'
import { containsRound, roundView, validateRoundSolid, type RoundSolid } from './round-solid'

const part = (): RoundSolid => ({ base: fullSolid([0, 60], [0, 40], [0, 30]), holes: [{ x: 30, y: 20, diameter: 20 }] })

describe('vertical cylindrical holes', () => {
  it('subtracts material throughout the height', () => {
    const s = part()
    expect(containsRound(s, 30, 20, 1)).toBe(false)
    expect(containsRound(s, 30, 20, 29)).toBe(false)
    expect(containsRound(s, 10, 20, 15)).toBe(true)
  })
  it('draws a circle and centre lines from above', () => {
    const v = roundView(part(), 'top')
    expect(v.circles).toEqual([{ cx: 30, cy: 20, d: 20 }])
    expect(v.edges.filter(e => e.kind === 'center')).toHaveLength(2)
  })
  it('draws two hidden outlines in front and side views', () => {
    for (const plane of ['front', 'side'] as const) {
      const edges = roundView(part(), plane).edges
      const hidden = edges.filter(e => e.kind === 'hidden')
      expect(hidden).toHaveLength(2)
      const centers = hidden.map(e => e.a[0]).sort((a, b) => a - b)
      expect(centers).toEqual(plane === 'front' ? [20, 40] : [10, 30])
      expect(edges.filter(e => e.kind === 'center')).toHaveLength(1)
    }
  })
  it('refuses a hole intersecting the outside face', () => {
    const s = part(); s.holes[0]!.x = 5
    expect(validateRoundSolid(s)).toContain('đường bao')
    expect(() => roundView(s, 'top')).toThrow()
  })
  it('refuses a hole intersecting a pocket below the surface', () => {
    const s = part(); s.base = fullSolid([0, 30, 60], [0, 40], [0, 15, 30]); s.base.occ[cellIndex(s.base, 1, 0, 0)] = false
    expect(validateRoundSolid(s)).toContain('phần rỗng')
  })
})
