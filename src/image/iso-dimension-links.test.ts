import { describe, expect, it } from 'vitest'
import { isoProject } from '../geometry/iso'
import { linkIsoDimensions } from './iso-dimension-links'
import type { z } from 'zod'
import type { analysisSchema } from './schema'

type Analysis = z.infer<typeof analysisSchema>
const W = 500, H = 400
const p = (x: number, y: number) => ({ x: x / W, y: y / H })
function example(): Analysis {
  const a = isoProject([0, 0, 0], [100, 200], 3), b = isoProject([40, 0, 0], [100, 200], 3)
  const da = [a[0], a[1] + 35], db = [b[0], b[1] + 35]
  return { entities: [
    { type: 'line', style: 'visible', start: p(...a), end: p(...b) },
    { type: 'line', style: 'dimension', arrows: 'both', start: p(da[0]!, da[1]!), end: p(db[0]!, db[1]!) },
    { type: 'line', style: 'dimension', arrows: 'none', start: p(...a), end: p(da[0]!, da[1]! + 3) },
    { type: 'line', style: 'dimension', arrows: 'none', start: p(...b), end: p(db[0]!, db[1]! + 3) },
  ], labels: [{ text: '40', position: p(200, 150), dimensionIndex: 1 }], warnings: [] }
}
describe('isometric dimension extension links', () => {
  it('binds the dimension to the object endpoints through extension lines', () => {
    const r = linkIsoDimensions(example(), W, H)
    expect(r.unresolved).toEqual([])
    expect(r.links[0]).toMatchObject({ axis: 'x', value: 40, extensionIndices: [2, 3], vertices: [{ entityIndex: 0, endpoint: 'start' }, { entityIndex: 0, endpoint: 'end' }] })
  })
  it('accepts a few pixels of reading error', () => {
    const a = example(); a.entities[2]!.start.x += 2 / W
    expect(linkIsoDimensions(a, W, H).links).toHaveLength(1)
  })
  it('does not link based only on similar lengths when an extension is missing', () => {
    const a = example(); a.entities.pop()
    expect(linkIsoDimensions(a, W, H).links).toHaveLength(0)
    expect(linkIsoDimensions(a, W, H).unresolved).toHaveLength(1)
  })
  it('does not infer a diameter as a linear dimension', () => {
    const a = example(); a.labels[0]!.text = 'Ø40'
    expect(linkIsoDimensions(a, W, H).links).toHaveLength(0)
    expect(linkIsoDimensions(a, W, H).unresolved).toHaveLength(0)
  })
})
