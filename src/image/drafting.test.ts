import { describe, expect, it } from 'vitest'
import { alignLine, dimensionLabel, lineAppearance } from './drafting'

const line = { type: 'line', style: 'visible', start: { x: 0.1, y: 0.2 }, end: { x: 0.8, y: 0.202 } } as const

describe('drafting display', () => {
  it('aligns near-horizontal and vertical lines in pixel space without modifying input', () => {
    const aligned = alignLine(line, 400, 800)
    expect(aligned.start.y).toBe(aligned.end.y)
    expect(line.start.y).toBe(0.2)
    const vertical = alignLine({ ...line, end: { x: 0.101, y: 0.8 } }, 400, 800)
    expect(vertical.start.x).toBe(vertical.end.x)
  })
  it('preserves diagonal and short lines', () => {
    const diagonal = { ...line, end: { x: 0.8, y: 0.5 } }
    expect(alignLine(diagonal, 400, 800)).toBe(diagonal)
    const short = { ...line, end: { x: 0.101, y: 0.201 } }
    expect(alignLine(short, 400, 800)).toBe(short)
  })
  it('positions horizontal and vertical dimension labels in readable orientations', () => {
    const horizontal = { ...line, style: 'dimension' as const, end: { x: 0.8, y: 0.2 } }
    expect(dimensionLabel(horizontal, 400, 400, 10)).toEqual({ x: 180, y: 76.5, angle: 0 })
    expect(dimensionLabel(horizontal, 400, 400, 10, true)).toEqual({ x: 180, y: 91.5, angle: 0 })
    const vertical = { ...horizontal, end: { x: 0.1, y: 0.8 } }
    const placement = dimensionLabel(vertical, 400, 400, 10)!
    expect(placement.angle).toBe(-90)
    expect(placement.x).toBeCloseTo(36.5)
    const reversed = { ...vertical, start: vertical.end, end: vertical.start }
    expect(dimensionLabel(reversed, 400, 400, 10)!.x).toBeCloseTo(36.5)
    expect(dimensionLabel(line, 400, 400, 10)).toBeNull()
  })
  it('distinguishes line widths, hidden dashes, and chain centerlines', () => {
    expect(lineAppearance('visible', 800).width).toBe(4 * lineAppearance('dimension', 800).width)
    expect(lineAppearance('hidden', 800).dash).toBe('8 4')
    expect(lineAppearance('center', 800).dash).toBe('16 4 2 4')
  })
})
