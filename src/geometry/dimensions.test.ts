import { describe, expect, it } from 'vitest'
import type { Prism } from './prism'
import { sectionDimensions, viewDimensions } from './dimensions'

const part: Prism = {
  profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 10], [70, 0]],
  depth: 38,
  pockets: [{ x0: 0, x1: 15, y0: 8, y1: 30, floor: 10 }, { x0: 55, x1: 70, y0: 8, y1: 30, floor: 10 }],
  holes: [{ x: 35, y: 19, d: 14 }],
}
const texts = (d: { text: string }[]) => d.map(x => x.text).sort()

describe('viewDimensions', () => {
  it('gives exactly the numbers printed on the source drawing, each once', () => {
    expect(texts(viewDimensions(part, 'front'))).toEqual(['10', '32', '32', '70'])
    expect(texts(viewDimensions(part, 'top'))).toEqual(['15', '22', 'Ø14', '38'].sort())
    expect(viewDimensions(part, 'side')).toEqual([]) // depth and height are already given elsewhere
  })

  it('puts every dimension line outside the view and the small ones nearer than the overall ones', () => {
    for (const plane of ['front', 'top'] as const) {
      const dims = viewDimensions(part, plane).filter(d => d.kind === 'linear')
      expect(dims.every(d => d.offset > 0)).toBe(true)
      for (const side of ['left', 'bottom', 'top', 'right'] as const) {
        const onSide = dims.filter(d => d.side === side).sort((a, b) => a.offset - b.offset)
        const overall = onSide[onSide.length - 1]
        if (onSide.length > 1) expect(overall!.value).toBeGreaterThanOrEqual(onSide[0]!.value)
      }
    }
  })

  it('reports a pocket floor that differs from the shoulder, and drops one that repeats it', () => {
    expect(viewDimensions(part, 'front').filter(d => d.text === '10')).toHaveLength(1)
    const deep: Prism = { ...part, pockets: part.pockets.map(k => ({ ...k, floor: 6 })) }
    expect(texts(viewDimensions(deep, 'front'))).toEqual(['10', '32', '32', '6', '70'].sort())
  })

  it('refuses a shape it does not know', () => {
    expect(viewDimensions({ ...part, profile: [[0, 0], [10, 0], [10, 10], [0, 10]] }, 'front')).toEqual([])
  })
})

describe('sectionDimensions', () => {
  it('front section through the pocket and the hole dimensions what the plane cuts', () => {
    const t = texts(sectionDimensions(part, 'front', 19))
    expect(t).toEqual(['10', '14', '15', '32', '32', '70'].sort())
  })

  it('front section outside the pocket and the hole has neither of their dimensions', () => {
    const t = texts(sectionDimensions(part, 'front', 4))
    expect(t).not.toContain('15')
    expect(t).not.toContain('14')
  })

  it('pocket length measures from the wall top so its extension lines never cross the part', () => {
    const d = sectionDimensions(part, 'front', 19).find(x => x.text === '15')!
    expect(d.side).toBe('top')
    expect(d.start).toBe(10) // the shoulder edge at the end face
    expect(d.startTo).toBeCloseTo(10 + 22 * 15 / 19, 6) // where the wall meets the slope
  })

  it('side section through the hole axis gives the hole chord and the section size', () => {
    expect(texts(sectionDimensions(part, 'side', 35))).toEqual(['14', '32', '38'].sort())
  })

  it('side section off the hole axis gives a narrower chord', () => {
    const chord = sectionDimensions(part, 'side', 30).find(d => d.kind === 'linear' && d.side === 'bottom' && d.offset === 7)!
    expect(chord.value).toBeCloseTo(2 * Math.sqrt(49 - 25), 3) // 4.9 mm from the axis
  })

  it('top section gives the width of the cut face at that height, which is not a printed number', () => {
    const t = sectionDimensions(part, 'top', 16)
    const width = t.find(d => d.axis === 'h' && d.side === 'bottom' && d.value > 50)!
    expect(width.value).toBeCloseTo(70 - 2 * (19 * 6 / 22), 3)
    expect(texts(t)).toContain('Ø14')
  })

  it('top section below the pocket floor has no pocket dimensions', () => {
    const t = texts(sectionDimensions(part, 'top', 5))
    expect(t).not.toContain('22')
    expect(t).not.toContain('15')
  })
})

describe('viewDimensions for the bracket family (underside notch, top slot, end pockets)', () => {
  const bracket: Prism = {
    profile: [[0, 0], [0, 15], [12, 40], [68, 40], [80, 15], [80, 0], [62.5, 0], [62.5, 5], [17.5, 5], [17.5, 0]],
    depth: 46,
    pockets: [{ x0: 23, x1: 57, y0: 0, y1: 46, floor: 30 }, { x0: 0, x1: 8, y0: 12, y1: 34, floor: 15 }, { x0: 72, x1: 80, y0: 12, y1: 34, floor: 15 }],
    holes: [{ x: 40, y: 23, d: 20 }],
  }
  it('gives every size printed on the source drawing, each once', () => {
    expect(texts(viewDimensions(bracket, 'front'))).toEqual(['10', '15', '34', '40', '45', '5', '56', '80'].sort())
    expect(texts(viewDimensions(bracket, 'top'))).toEqual(['22', '46', '8', 'Ø20'].sort())
  })
  it('measures the slot between the tops of its walls and its depth from the wall top to the floor', () => {
    const dims = viewDimensions(bracket, 'front')
    const width = dims.find(d => d.text === '34')!
    expect(width.start).toBe(40) // both slot walls end on the flat top, 40 mm high
    expect(width.side).toBe('top')
    const depth = dims.find(d => d.text === '10')!
    expect(depth.from).toBe(30); expect(depth.to).toBe(40)
    expect(depth.lineAt).toBeGreaterThan(23); expect(depth.lineAt).toBeLessThan(57) // in the air inside the slot
  })
  it('puts the notch height inside the notch and its length below the part, nearer than the overall length', () => {
    const dims = viewDimensions(bracket, 'front')
    const height = dims.find(d => d.text === '5')!
    expect(height.lineAt).toBeGreaterThan(17.5); expect(height.lineAt).toBeLessThan(62.5)
    const length = dims.find(d => d.text === '45')!, overall = dims.find(d => d.text === '80')!
    expect(length.side).toBe('bottom'); expect(overall.side).toBe('bottom')
    expect(length.offset).toBeLessThan(overall.offset)
  })
  it('refuses a ten-vertex outline that is not a notch in the underside', () => {
    const odd: Prism = { ...bracket, profile: bracket.profile.map((q, i) => i === 7 ? [62.5, 0] : q) as [number, number][] }
    expect(viewDimensions(odd, 'front')).toEqual([])
  })
})

describe('sectionDimensions for the bracket family', () => {
  const bracket: Prism = {
    profile: [[0, 0], [0, 15], [12, 40], [68, 40], [80, 15], [80, 0], [62.5, 0], [62.5, 5], [17.5, 5], [17.5, 0]],
    depth: 46,
    pockets: [{ x0: 23, x1: 57, y0: 0, y1: 46, floor: 30 }, { x0: 0, x1: 8, y0: 12, y1: 34, floor: 15 }, { x0: 72, x1: 80, y0: 12, y1: 34, floor: 15 }],
    holes: [{ x: 40, y: 23, d: 20 }],
  }
  it('front section through the middle has the profile sizes, the hole width and the end pocket', () => {
    expect(texts(sectionDimensions(bracket, 'front', 23))).toEqual(['10', '15', '20', '34', '40', '45', '5', '56', '8', '80'].sort())
  })
  it('front section outside the pockets and the hole leaves out their sizes', () => {
    const t = texts(sectionDimensions(bracket, 'front', 4))
    expect(t).not.toContain('8'); expect(t).not.toContain('20')
  })
  it('side section through the hole axis measures the material around the hole, not the whole height', () => {
    const dims = sectionDimensions(bracket, 'side', 40)
    expect(dims.find(d => d.axis === 'v')!.value).toBe(25) // from the notch roof (5) to the slot floor (30)
    expect(texts(dims)).toEqual(['20', '25', '46'].sort())
  })
  it('top section at z = 20 measures the cut face between the two slopes and the pocket from the slope edge', () => {
    const dims = sectionDimensions(bracket, 'top', 20)
    expect(dims.find(d => d.axis === 'h' && d.value > 70)!.value).toBeCloseTo(80 - 2 * 2.4, 6)
    expect(dims.find(d => d.text === '5.6')).toBeDefined() // 8 - 2.4
    expect(texts(dims)).toContain('Ø20'); expect(texts(dims)).toContain('22')
  })
  it('top section above the slot floor drops the hole, which is cut away there', () => {
    expect(texts(sectionDimensions(bracket, 'top', 35))).not.toContain('Ø20')
  })
})

describe('dimensions of a part with a round groove across the top', () => {
  const grooved: Prism = { profile: [[0, 0], [0, 10], [15, 32], [55, 32], [70, 10], [70, 0]], depth: 38, holes: [], cuts: [{ x: 35, z: 32, r: 15 }],
    pockets: [{ x0: 0, x1: 11, y0: 8, y1: 30, floor: 0 }, { x0: 59, x1: 70, y0: 8, y1: 30, floor: 0 }] }
  it('gives the radius as R, not as a length, and no size for a pocket that has no floor', () => {
    const dims = viewDimensions(grooved, 'front')
    expect(dims.find(d => d.kind === 'radius')).toMatchObject({ text: 'R15', value: 15 })
    expect(texts(dims)).toEqual(['10', '32', '40', '70', 'R15'].sort())
    expect(dims.every(d => d.text !== '0')).toBe(true)
  })
  it('side section through the groove measures the height of the floor it leaves', () => {
    expect(sectionDimensions(grooved, 'side', 35).find(d => d.axis === 'v')!.value).toBeCloseTo(17, 6) // 32 - 15
  })
})
