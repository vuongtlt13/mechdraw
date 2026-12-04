import { describe, expect, it } from 'vitest'
import { detectTopCircle } from './iso-circle'
import type { z } from 'zod'
import type { analysisSchema } from './schema'

type Analysis = z.infer<typeof analysisSchema>
const W = 600, H = 400, SCALE = 4
function arc(): Analysis {
  const point = (t: number) => ({ x: (300 + Math.sqrt(1.5) * 40 * Math.cos(t)) / W, y: (180 + Math.sqrt(0.5) * 40 * Math.sin(t)) / H })
  const entities: Analysis['entities'] = Array.from({ length: 16 }, (_, i) => ({ type: 'line', style: 'visible', start: point(i * Math.PI / 16), end: point((i + 1) * Math.PI / 16) }))
  return { entities, labels: [{ text: 'Ø20', position: { x: 0.5, y: 0.4 } }], warnings: [] }
}
describe('detectTopCircle', () => {
  it('fits an isometric horizontal circular arc', () => {
    const result = detectTopCircle(arc(), W, H, SCALE)
    expect(result).not.toBeNull()
    expect(result!.center[0]).toBeCloseTo(300)
    expect(result!.center[1]).toBeCloseTo(180)
    expect(result!.diameter).toBeCloseTo(20)
    expect(result!.entityIndices).toHaveLength(16)
  })
  it('refuses a diameter inconsistent with the drawn arc', () => {
    const a = arc(); a.labels[0]!.text = 'Ø40'
    expect(detectTopCircle(a, W, H, SCALE)).toBeNull()
  })
  it('refuses ambiguous multiple diameter labels', () => {
    const a = arc(); a.labels.push({ text: 'Ø10', position: { x: 0.6, y: 0.5 } })
    expect(detectTopCircle(a, W, H, SCALE)).toBeNull()
  })
  it('does not treat a straight chain as a circle', () => {
    const a = arc()
    a.entities = a.entities.map((e, i) => ({ ...e, start: { x: 0.2 + i * 0.01, y: 0.5 }, end: { x: 0.21 + i * 0.01, y: 0.5 } }))
    expect(detectTopCircle(a, W, H, SCALE)).toBeNull()
  })
})
