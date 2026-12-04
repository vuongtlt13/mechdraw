import { z } from 'zod'

const coord = z.number().finite().min(0).max(1)
const point = z.object({ x: coord, y: coord }).strict()
export const analysisSchema = z.object({
  entities: z.array(z.object({
    type: z.enum(['line', 'ellipse']),
    start: point, end: point,
    style: z.enum(['visible', 'hidden', 'center', 'dimension', 'unknown']),
    arrows: z.enum(['none', 'start', 'end', 'both']).optional(),
    reverseArrows: z.boolean().optional(),
    arrowAt: coord.optional(),
    midArrows: z.array(z.object({ at: coord, reverse: z.boolean() }).strict()).max(20).optional(),
  }).strict()).max(500),
  labels: z.array(z.object({ text: z.string().max(100), position: point, dimensionIndex: z.number().int().nonnegative().optional(), flipSide: z.boolean().optional(), mirrorText: z.boolean().optional() }).strict()).max(100),
  warnings: z.array(z.string().max(500)).max(50),
  views: z.array(z.object({
    type: z.enum(['front', 'top', 'side', 'axonometric', 'unknown']),
    bbox: z.object({ left: coord, top: coord, right: coord, bottom: coord }).strict().refine(b => b.left < b.right && b.top < b.bottom),
    note: z.string().max(500),
  }).strict()).max(10).optional(),
}).strict().superRefine((analysis, ctx) => {
  analysis.labels.forEach((label, index) => {
    if (label.dimensionIndex === undefined) return
    const entity = analysis.entities[label.dimensionIndex]
    if (!entity || entity.type !== 'line' || entity.style !== 'dimension') {
      ctx.addIssue({ code: 'custom', path: ['labels', index, 'dimensionIndex'], message: 'Phải tham chiếu tới một đường kích thước hợp lệ.' })
    }
  })
})
export const projectSchema = z.object({
  version: z.literal(1),
  image: z.string().max(7_000_000).regex(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/),
  analysis: analysisSchema,
}).strict()
export type Project = z.infer<typeof projectSchema>
