import { describe, expect, it } from 'vitest'
import { analysisSchema, projectSchema } from './schema'

describe('image project validation', () => {
  const analysis = { entities: [{ type: 'line', start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, style: 'visible' }], labels: [{ text: 'Ø14', position: { x: 0.5, y: 0.5 } }], warnings: [] }
  it('accepts a project with valid coordinates', () => {
    expect(projectSchema.safeParse({ version: 1, image: 'data:image/png;base64,YQ==', analysis }).success).toBe(true)
  })
  it('accepts recognized arrow endpoints and rejects unknown arrow values', () => {
    const dimension = { ...analysis.entities[0], style: 'dimension', arrows: 'both' }
    expect(analysisSchema.safeParse({ ...analysis, entities: [dimension] }).success).toBe(true)
    expect(analysisSchema.safeParse({ ...analysis, entities: [{ ...dimension, arrows: 'up' }] }).success).toBe(false)
  })
  it('checks that dimension labels reference a dimension line', () => {
    const label = { ...analysis.labels[0], dimensionIndex: 0 }
    expect(analysisSchema.safeParse({ ...analysis, entities: [{ ...analysis.entities[0], style: 'dimension' }], labels: [label] }).success).toBe(true)
    expect(analysisSchema.safeParse({ ...analysis, labels: [label] }).success).toBe(false)
    expect(analysisSchema.safeParse({ ...analysis, labels: [{ ...label, dimensionIndex: 9 }] }).success).toBe(false)
  })
  it('accepts valid views and rejects invalid crop bounds', () => {
    const view = { type: 'front', bbox: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 }, note: 'Ước lượng' }
    expect(analysisSchema.safeParse({ ...analysis, views: [view] }).success).toBe(true)
    expect(analysisSchema.safeParse({ ...analysis, views: [{ ...view, bbox: { ...view.bbox, left: 0.95 } }] }).success).toBe(false)
    expect(analysisSchema.safeParse(analysis).success).toBe(true)
  })
  it('rejects untrusted image URLs and out-of-bounds coordinates', () => {
    expect(projectSchema.safeParse({ version: 1, image: 'https://example.com/image.png', analysis }).success).toBe(false)
    expect(analysisSchema.safeParse({ ...analysis, entities: [{ ...analysis.entities[0], start: { x: 2, y: 0 } }] }).success).toBe(false)
  })
})
