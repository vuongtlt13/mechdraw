import type { z } from 'zod'
import type { analysisSchema } from './schema'

type Entity = z.infer<typeof analysisSchema>['entities'][number]

/** Display-only alignment in pixel space; never alters source coordinates. */
export function alignLine(entity: Entity, width: number, height: number): Entity {
  if (entity.type !== 'line') return entity
  const dx = (entity.end.x - entity.start.x) * width
  const dy = (entity.end.y - entity.start.y) * height
  const length = Math.hypot(dx, dy)
  if (length < 4) return entity
  const tolerance = Math.sin(2 * Math.PI / 180)
  if (Math.abs(dy) / length <= tolerance) {
    const y = (entity.start.y + entity.end.y) / 2
    return { ...entity, start: { ...entity.start, y }, end: { ...entity.end, y } }
  }
  if (Math.abs(dx) / length <= tolerance) {
    const x = (entity.start.x + entity.end.x) / 2
    return { ...entity, start: { ...entity.start, x }, end: { ...entity.end, x } }
  }
  return entity
}

/** Label aligned to a chosen dimension line, with readable orientation and a gap. */
export function dimensionLabel(entity: Entity, width: number, height: number, fontSize: number, flipSide = false) {
  const x1 = entity.start.x * width, y1 = entity.start.y * height
  const dx = (entity.end.x - entity.start.x) * width, dy = (entity.end.y - entity.start.y) * height
  if (entity.type !== 'line' || entity.style !== 'dimension' || Math.hypot(dx, dy) < 1) return null
  let angle = Math.atan2(dy, dx) * 180 / Math.PI
  if (angle >= 90) angle -= 180
  if (angle < -90) angle += 180
  const radians = angle * Math.PI / 180
  const offset = flipSide ? -fontSize * 1.15 : fontSize * 0.35
  return { x: x1 + dx / 2 + Math.sin(radians) * offset, y: y1 + dy / 2 - Math.cos(radians) * offset, angle }
}

/** Relative drafting styles for screen display, not physical pen widths. */
export function lineAppearance(style: Entity['style'], scale: number): { width: number; dash: string | null } {
  const thin = scale / 800
  switch (style) {
    case 'visible': return { width: thin * 4, dash: null }
    case 'hidden': return { width: thin, dash: `${thin * 8} ${thin * 4}` }
    case 'center': return { width: thin, dash: `${thin * 16} ${thin * 4} ${thin * 2} ${thin * 4}` }
    case 'dimension': return { width: thin, dash: null }
    case 'unknown': return { width: thin, dash: null }
  }
}
