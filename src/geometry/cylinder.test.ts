import { describe, expect, it } from 'vitest'
import { projectCylinder, type Cylinder } from './cylinder'

const c: Cylinder = { axis: 'z', origin: [12, 18, 4], radius: 10, length: 30 }

describe('orthographic cylinder projection', () => {
  it('projects the end of a vertical cylinder as a circle with two center lines', () => {
    const p = projectCylinder(c, 'top')
    expect(p.circles).toEqual([{ cx: 12, cy: 18, d: 20 }])
    expect(p.edges).toEqual([])
    expect(p.center).toHaveLength(2)
  })
  it('projects the side as a rectangle in front and side views', () => {
    const front = projectCylinder(c, 'front'), side = projectCylinder(c, 'side')
    expect(front.edges[0]).toEqual({ a: [2, 4], b: [2, 34], kind: 'visible' })
    expect(side.edges[1]).toEqual({ a: [28, 4], b: [28, 34], kind: 'visible' })
    expect(front.circles).toEqual([])
  })
  it('supports cylinders along each principal axis', () => {
    for (const [axis, plane] of [['x', 'side'], ['y', 'front'], ['z', 'top']] as const) {
      expect(projectCylinder({ ...c, axis }, plane).circles[0]?.d).toBe(20)
    }
  })
  it('refuses a degenerate cylinder', () => {
    expect(() => projectCylinder({ ...c, radius: 0 }, 'top')).toThrow(RangeError)
  })
})
