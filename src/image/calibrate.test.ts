import { describe, expect, it } from 'vitest'
import { autoLinkLabels, calibrate, parseDimensionText } from './calibrate'

const W = 400, H = 400
const L = (x1: number, y1: number, x2: number, y2: number, style: 'visible' | 'dimension' = 'visible', extra = {}) =>
  ({ type: 'line' as const, style, start: { x: x1 / W, y: y1 / H }, end: { x: x2 / W, y: y2 / H }, ...extra })

// Scale 2 px/mm. Front view 100x40 mm at y 20..100, top view 100x50 mm at y 200..300; width dimension 100 = 200px.
const base = () => ({
  entities: [
    L(50, 20, 250, 20), L(250, 20, 250, 100), L(250, 100, 50, 100), L(50, 100, 50, 20),
    L(50, 200, 250, 200), L(250, 200, 250, 300), L(250, 300, 50, 300), L(50, 300, 50, 200),
    L(50, 130, 250, 130, 'dimension', { arrows: 'both' }), // 100 mm wide
    L(30, 200, 30, 300, 'dimension', { arrows: 'both' }), // 50 mm deep
    L(50, 100, 50, 135, 'dimension'), // extension line, no arrows
  ],
  labels: [
    { text: '100', position: { x: 150 / W, y: 122 / H } },
    { text: '50', position: { x: 22 / W, y: 250 / H } },
  ],
  warnings: [],
})

describe('parseDimensionText', () => {
  it('reads linear and diameter values', () => {
    expect(parseDimensionText('70')).toEqual({ kind: 'linear', value: 70 })
    expect(parseDimensionText('Ø14')).toEqual({ kind: 'diameter', value: 14 })
    expect(parseDimensionText('12,5')).toEqual({ kind: 'linear', value: 12.5 })
    expect(parseDimensionText('R5')).toBeNull()
    expect(parseDimensionText('0')).toBeNull()
  })
})

describe('autoLinkLabels', () => {
  it('links labels to arrowed dimension lines and never to extension lines', () => {
    const { analysis, linked, unlinked } = autoLinkLabels(base(), W, H)
    expect(linked).toBe(2); expect(unlinked).toEqual([])
    expect(analysis.labels.map(l => l.dimensionIndex)).toEqual([8, 9])
  })
  it('keeps existing links and leaves far-away labels unlinked', () => {
    const input = base(); input.labels[0] = { ...input.labels[0]!, dimensionIndex: 9 } as never
    input.labels.push({ text: '7', position: { x: 0.9, y: 0.9 } })
    const { analysis, unlinked } = autoLinkLabels(input, W, H)
    expect(analysis.labels[0]!.dimensionIndex).toBe(9)
    expect(unlinked).toContain(2)
  })
})

describe('calibrate', () => {
  it('derives one scale from consistent dimensions and sizes each view in mm', () => {
    const { analysis } = autoLinkLabels(base(), W, H)
    const result = calibrate(analysis, W, H)
    expect(result.scale).toBeCloseTo(2)
    expect(result.dimensions.every(d => !d.flagged)).toBe(true)
    expect(result.views.map(v => v.name)).toEqual(['front', 'top'])
    expect(result.views[0]!.widthMm).toBeCloseTo(100); expect(result.views[0]!.heightMm).toBeCloseTo(40)
    expect(result.views[1]!.heightMm).toBeCloseTo(50)
    expect(result.warnings).toEqual([])
    expect(result.confirmed).toEqual(['Đơn vị là mm (người dùng xác nhận).'])
    expect(result.assumptions.join(' ')).not.toContain('Đơn vị')
    expect(result.assumptions.length).toBeGreaterThan(1)
  })
  it('flags a dimension whose value disagrees with the others', () => {
    const { analysis } = autoLinkLabels(base(), W, H)
    analysis.labels.push({ text: '30', position: { x: 150 / W, y: 122 / H }, dimensionIndex: 8 })
    const result = calibrate(analysis, W, H)
    expect(result.dimensions.some(d => d.flagged)).toBe(true)
    expect(result.warnings.some(w => w.includes('"30"'))).toBe(true)
  })
  it('measures a diameter from the circle, not from the leader line', () => {
    const input = base()
    input.entities.push({ type: 'ellipse' as never, style: 'visible', start: { x: 130 / W, y: 230 / H }, end: { x: 170 / W, y: 270 / H } } as never)
    input.entities.push(L(100, 250, 150, 250, 'dimension', { arrows: 'end' }) as never)
    input.labels.push({ text: 'Ø20', position: { x: 120 / W, y: 244 / H }, dimensionIndex: 12 } as never)
    const d = calibrate(input as never, W, H).dimensions.find(x => x.kind === 'diameter')!
    expect(d.measuredPx).toBeCloseTo(40); expect(d.scale).toBeCloseTo(2)
  })
  it('reports unlinked labels and missing views instead of guessing', () => {
    const result = calibrate({ entities: [], labels: [{ text: '70', position: { x: 0.5, y: 0.5 } }], warnings: [] }, W, H)
    expect(result.scale).toBeNull()
    expect(result.warnings.length).toBeGreaterThanOrEqual(2)
  })
})
