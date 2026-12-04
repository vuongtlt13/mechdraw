import { describe, expect, it } from 'vitest'
import { snapToPixels, type GrayImage } from './snap'

const W = 200, H = 120

function canvas(): { image: GrayImage; hline(y: number, x1: number, x2: number, t?: number): void; vline(x: number, y1: number, y2: number, t?: number): void } {
  const data = new Uint8Array(W * H).fill(255)
  const image: GrayImage = { width: W, height: H, data }
  return {
    image,
    hline(y, x1, x2, t = 2) { for (let x = x1; x <= x2; x++) for (let k = 0; k < t; k++) data[(y + k) * W + x] = 0 },
    vline(x, y1, y2, t = 2) { for (let y = y1; y <= y2; y++) for (let k = 0; k < t; k++) data[y * W + x + k] = 0 },
  }
}

const line = (x1: number, y1: number, x2: number, y2: number, style: 'visible' | 'dimension' = 'visible') => ({
  type: 'line' as const, style, start: { x: x1 / W, y: y1 / H }, end: { x: x2 / W, y: y2 / H },
})
const wrap = (entities: ReturnType<typeof line>[]) => ({ entities, labels: [], warnings: [] })
const px = (e: { x: number; y: number }) => ({ x: e.x * W, y: e.y * H })

describe('snapToPixels', () => {
  it('moves a mis-estimated horizontal and vertical line onto the real stroke', () => {
    const c = canvas()
    c.hline(40, 20, 160); c.vline(30, 10, 100)
    const { analysis, report } = snapToPixels(wrap([line(20, 46, 160, 46), line(35, 10, 35, 100)]), c.image)
    expect(report.snapped).toBe(2)
    expect(px(analysis.entities[0]!.start).y).toBeCloseTo(41, 0)
    expect(px(analysis.entities[0]!.end).y).toBeCloseTo(41, 0)
    expect(px(analysis.entities[1]!.start).x).toBeCloseTo(31, 0)
    expect(px(analysis.entities[1]!.end).x).toBeCloseTo(31, 0)
    expect(report.maxShift).toBeGreaterThan(4)
  })

  it('leaves lines unchanged when no stroke exists nearby, and reports it', () => {
    const c = canvas()
    const input = wrap([line(20, 60, 160, 60)])
    const { analysis, report } = snapToPixels(input, c.image)
    expect(report.notFound).toBe(1)
    expect(report.snapped).toBe(0)
    expect(analysis.entities[0]).toEqual(input.entities[0])
  })

  it('does not touch diagonal lines or ellipses', () => {
    const c = canvas()
    c.hline(40, 20, 160)
    const diagonal = line(20, 20, 120, 90)
    const ellipse = { type: 'ellipse' as const, style: 'visible' as const, start: { x: 0.2, y: 0.2 }, end: { x: 0.4, y: 0.5 } }
    const input = { entities: [diagonal, ellipse], labels: [], warnings: [] }
    const { analysis, report } = snapToPixels(input, c.image)
    expect(report.skipped).toBe(2)
    expect(analysis.entities[0]).toEqual(diagonal)
    expect(analysis.entities[1]).toEqual(ellipse)
  })

  it('preserves line direction so arrows keep pointing the same way', () => {
    const c = canvas()
    c.hline(40, 20, 160)
    const reversed = line(160, 44, 20, 44)
    const { analysis } = snapToPixels(wrap([reversed]), c.image)
    expect(px(analysis.entities[0]!.start).x).toBeGreaterThan(px(analysis.entities[0]!.end).x)
  })

  it('joins corners of two perpendicular strokes', () => {
    const c = canvas()
    c.hline(80, 30, 120); c.vline(30, 20, 81)
    const { analysis } = snapToPixels(wrap([line(33, 84, 120, 84), line(34, 20, 34, 84)]), c.image)
    const horizontalStart = px(analysis.entities[0]!.start), verticalEnd = px(analysis.entities[1]!.end)
    expect(horizontalStart.x).toBeCloseTo(31, 0)
    expect(verticalEnd.y).toBeCloseTo(81, 0)
  })

  it('keeps mid-line arrows on the same spot when the line is trimmed', () => {
    const c = canvas()
    c.hline(40, 40, 140)
    const dimension = { ...line(20, 41, 160, 41, 'dimension'), midArrows: [{ at: 0.5, reverse: false }] }
    const { analysis } = snapToPixels(wrap([dimension]), c.image)
    const moved = analysis.entities[0]!
    const arrowX = px(moved.start).x + (px(moved.end).x - px(moved.start).x) * moved.midArrows![0]!.at
    expect(arrowX).toBeCloseTo(90, 0)
  })

  it('keeps other analysis fields such as labels and arrows', () => {
    const c = canvas()
    c.hline(40, 20, 160)
    const dimension = { ...line(20, 44, 160, 44, 'dimension'), arrows: 'both' as const }
    const input = { entities: [dimension], labels: [{ text: '70', position: { x: 0.5, y: 0.2 }, dimensionIndex: 0 }], warnings: ['x'] }
    const { analysis } = snapToPixels(input, c.image)
    expect(analysis.entities[0]!.arrows).toBe('both')
    expect(analysis.labels).toEqual(input.labels)
    expect(analysis.warnings).toEqual(['x'])
  })
})
