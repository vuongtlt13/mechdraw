import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analysisSchema } from './schema'
import { inferIso } from './iso-infer'
import { contains } from '../geometry/prism'

/** A real AI reading of a hand-drawn isometric bracket: 41 object lines, an arc of 17 chords, 12 printed sizes. */
const fixture = JSON.parse(readFileSync(new URL('./fixtures/iso-bracket.json', import.meta.url), 'utf8')) as { width: number; height: number; analysis: unknown }
const analysis = () => analysisSchema.parse(structuredClone(fixture.analysis))

describe('inferIso on a real bracket drawing (slanted faces, notches, Ø20 hole)', () => {
  it('rebuilds the solid from the printed sizes and checks it against the drawn edges', () => {
    const r = inferIso(analysis(), fixture.width, fixture.height)
    expect(r.prism).not.toBeNull()
    const s = r.prism!
    expect(Math.max(...s.profile.map(p => p[0]))).toBe(80)
    expect(Math.max(...s.profile.map(p => p[1]))).toBe(40)
    expect(s.depth).toBe(46)
    expect(s.holes).toEqual([{ x: 40, y: 23, d: 20 }])
    expect(1 - r.missing).toBeGreaterThan(0.97); expect(1 - r.extra).toBeGreaterThan(0.97)
  })
  it('puts every printed size on the part', () => {
    const s = inferIso(analysis(), fixture.width, fixture.height).prism!
    expect(s.profile).toContainEqual([12, 40]); expect(s.profile).toContainEqual([68, 40]) // flat top 56 wide
    expect(s.profile).toContainEqual([0, 15]) // shoulder 15
    const slot = s.pockets.find(p => p.y0 === 0 && p.y1 === 46)!
    expect(slot.x1 - slot.x0).toBe(34); expect(slot.floor).toBe(30) // 34 wide, 10 deep
    const end = s.pockets.find(p => p.x0 === 0)!
    expect(end.x1).toBe(8); expect(end.y1 - end.y0).toBe(22)
  })
  it('reads the hole diameter from the arc and takes it as a through hole', () => {
    const r = inferIso(analysis(), fixture.width, fixture.height)
    expect(r.evidence.join(' ')).toContain('Ø20')
    const s = r.prism!
    expect(contains(s, 40, 23, 20)).toBe(false) // inside the hole, below the slot floor (z = 30)
    expect(contains(s, 40, 23, 5)).toBe(false) // the hole runs through to the underside notch
    expect(contains(s, 40, 40, 20)).toBe(true) // same height, outside the hole: solid
    expect(contains(s, 40, 40, 35)).toBe(false) // above the slot floor: the open slot
    expect(contains(s, 40, 5, 25)).toBe(true) // slot floor, clear of the hole
  })
  it('states what the picture cannot show instead of presenting it as fact', () => {
    const r = inferIso(analysis(), fixture.width, fixture.height)
    const text = r.assumptions.join(' ')
    expect(text).toContain('đối xứng'); expect(text).toContain('xuyên suốt')
  })
  it('refuses when a drawn edge is not explained by the model', () => {
    const a = analysis()
    a.entities.push({ type: 'line', style: 'visible', start: { x: 0.05, y: 0.05 }, end: { x: 0.4, y: 0.9 } })
    a.entities.push({ type: 'line', style: 'visible', start: { x: 0.9, y: 0.05 }, end: { x: 0.2, y: 0.95 } })
    a.entities.push({ type: 'line', style: 'visible', start: { x: 0.5, y: 0.02 }, end: { x: 0.1, y: 0.8 } })
    expect(inferIso(a, fixture.width, fixture.height).prism).toBeNull()
  })
})

describe('a second AI reading of the same bracket (different noise)', () => {
  const second = JSON.parse(readFileSync(new URL('./fixtures/iso-bracket-2.json', import.meta.url), 'utf8')) as { width: number; height: number; analysis: unknown }
  const run = (f: typeof fixture) => inferIso(analysisSchema.parse(structuredClone(f.analysis)), f.width, f.height)

  it('arrives at the same part from both readings', () => {
    const a = run(fixture).prism!, b = run(second).prism!
    expect(b.profile).toEqual(a.profile); expect(b.pockets).toEqual(a.pockets); expect(b.holes).toEqual(a.holes); expect(b.depth).toBe(a.depth)
  })
  it('does not ask the user to fix a number the model uses and the drawing confirms', () => {
    for (const f of [fixture, second]) {
      const r = run(f)
      expect(r.warnings).toEqual([])
      expect(r.evidence.join(' ')).toContain('Số đo 5')
      expect(r.evidence.join(' ')).toContain('đã xác nhận')
    }
  })
  it('refuses, and names the number, when a printed size is far from what the drawing shows', () => {
    const a = analysisSchema.parse(structuredClone(second.analysis))
    a.labels.find(l => l.text === '10')!.text = '17' // the dimension line is 10 mm long on the page
    const r = inferIso(a, second.width, second.height)
    expect(r.prism).toBeNull()
    expect(r.warnings.join(' ')).toContain('"17"')
  })
})

describe('the R15 groove bracket (round groove across the top, end pockets through the bottom)', () => {
  const groove = JSON.parse(readFileSync(new URL('./fixtures/iso-groove.json', import.meta.url), 'utf8')) as { width: number; height: number; analysis: unknown }
  const run = () => inferIso(analysisSchema.parse(structuredClone(groove.analysis)), groove.width, groove.height)

  it('rebuilds the part from the printed sizes and checks it against the drawn edges', () => {
    const r = run(), s = r.prism!
    expect(s).not.toBeNull()
    expect(s.profile).toEqual([[0, 0], [0, 10], [15, 32], [55, 32], [70, 10], [70, 0]]) // 70 long, 40 flat top, 10 shoulder, 32 high
    expect(s.depth).toBe(38)
    expect(s.cuts).toEqual([{ x: 35, z: 32, r: 15 }])
    expect(1 - r.missing).toBeGreaterThan(0.97); expect(1 - r.extra).toBeGreaterThan(0.97)
  })
  it('reads each end pocket as 11 long and 22 wide, running through the bottom', () => {
    const [left, right] = run().prism!.pockets
    expect(left).toEqual({ x0: 0, x1: 11, y0: 8, y1: 30, floor: 0 })
    expect(right).toEqual({ x0: 59, x1: 70, y0: 8, y1: 30, floor: 0 })
    expect(contains(run().prism!, 5, 19, 3)).toBe(false) // empty right down to the bottom
    expect(contains(run().prism!, 5, 3, 3)).toBe(true) // the wall beside the pocket
  })
  it('does not treat the radius label as a bad length, and says what it assumed about the groove', () => {
    const r = run()
    expect(r.warnings).toEqual([])
    expect(r.assumptions.join(' ')).toContain('R15')
    expect(r.assumptions.join(' ')).toContain('suốt từ mặt trên xuống đáy')
  })
  it('refuses, and names the radius to check, when the radius label is wrong', () => {
    for (const text of ['R9', 'R20']) {
      const a = analysisSchema.parse(structuredClone(groove.analysis))
      a.labels.find(l => l.text === 'R15')!.text = text
      const r = inferIso(a, groove.width, groove.height)
      expect(r.prism).toBeNull() // a groove of the wrong size does not reproduce the drawn arc
      expect(r.warnings.join(' ')).toContain(text)
    }
  })
})

describe('the same drawing at another resolution (a phone photo is several times larger)', () => {
  const groove = JSON.parse(readFileSync(new URL('./fixtures/iso-groove.json', import.meta.url), 'utf8')) as { width: number; height: number; analysis: unknown }
  // The JSON holds coordinates as fractions of the image, so a larger image is the same JSON with larger width/height.
  it.each([0.5, 2, 4, 6])('solves it at %sx the pixels with the same part', k => {
    const base = inferIso(analysisSchema.parse(structuredClone(groove.analysis)), groove.width, groove.height).prism!
    const r = inferIso(analysisSchema.parse(structuredClone(groove.analysis)), Math.round(groove.width * k), Math.round(groove.height * k))
    expect(r.prism).not.toBeNull()
    expect(r.prism!.profile).toEqual(base.profile); expect(r.prism!.cuts).toEqual(base.cuts); expect(r.prism!.pockets).toEqual(base.pockets)
  })
})
