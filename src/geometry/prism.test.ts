import { describe, expect, it } from 'vitest'
import { contains, silhouette, type Prism } from './prism'

const part: Prism = {
  profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 10], [70, 0]],
  depth: 38,
  pockets: [
    { x0: 0, x1: 15, y0: 8, y1: 30, floor: 10 },
    { x0: 55, x1: 70, y0: 8, y1: 30, floor: 10 },
  ],
  holes: [{ x: 35, y: 19, d: 14 }],
}

describe('prism', () => {
  it('is solid where expected and empty in pockets and the hole', () => {
    expect(contains(part, 5, 2, 5)).toBe(true)
    expect(contains(part, 5, 19, 12)).toBe(false) // above pocket floor, inside the pocket
    expect(contains(part, 5, 19, 5)).toBe(true) // below the pocket floor
    expect(contains(part, 5, 2, 12)).toBe(true) // outside the pocket in y
    expect(contains(part, 35, 19, 16)).toBe(false) // hole, through
    expect(contains(part, 35, 19, 1)).toBe(false)
    expect(contains(part, 5, 2, 20)).toBe(false) // above the slope
  })

  it('projects to a trapezoid from the front and a full rectangle from the top', () => {
    const f = silhouette(part, 'front', 1).grid, t = silhouette(part, 'top', 1).grid
    expect(f.length).toBe(32); expect(f[0]!.length).toBe(70)
    expect(f[31]![5]).toBe(false); expect(f[31]![35]).toBe(true) // top corners cut by slopes
    expect(t.length).toBe(38)
    expect(t.every(row => row.every(Boolean))).toBe(false) // the hole is see-through from the top
    expect(t[19]![35]).toBe(false); expect(t[2]![5]).toBe(true)
  })

  it('shows the side view as a full 38 x 32 rectangle', () => {
    const s = silhouette(part, 'side', 1).grid
    expect(s.length).toBe(32); expect(s[0]!.length).toBe(38)
    // Material in front of or behind the hole fills every cell, so nothing shows through along x.
    expect(s.every(row => row.every(Boolean))).toBe(true)
  })
})
