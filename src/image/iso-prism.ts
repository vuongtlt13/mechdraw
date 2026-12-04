import type { z } from 'zod'
import type { analysisSchema } from './schema'
import { parseDimensionText } from './calibrate'
import { compareProjectedSegments, type Segment2 } from '../geometry/projection-match'
import { prismIsoView } from '../geometry/iso-view'
import type { Prism } from '../geometry/prism'
import type { DimensionLinks } from './iso-dimension-links'
import type { IsoCircleCandidate } from './iso-circle'
import { isGeometry } from './infer'
import { classifyEdge, type Axis } from '../geometry/iso'

type Analysis = z.infer<typeof analysisSchema>

export interface PrismParams {
  /** Width of the flat top, shoulder height at both ends. */
  topW: number; shoulder: number
  /** Notch cut into the underside, full depth, centred. 0 = none. */
  notchW: number; notchH: number
  /** Slot cut into the top, full depth, centred. 0 = none. */
  slotW: number; slotD: number
  /** Pocket in each end face, centred in depth. 0 = none. Its floor is the shoulder, or 0 when it runs through the bottom. */
  endLen: number; pocketW: number; pocketThrough: boolean
  /** Round groove across the top, centred on the top surface and on the middle of the length. 0 = none. */
  grooveR: number
}

export interface IsoPrismResult {
  prism: Prism
  params: PrismParams
  /** Share of the drawn edge length reproduced by the model, and of the model's visible edges found in the drawing. */
  inputCoverage: number
  modelCoverage: number
  evidence: string[]
  assumptions: string[]
}

const C = Math.sqrt(3) / 2
/**
 * How far a drawn edge may be from the model's edge, in mm. It is turned into pixels with the drawing's own scale, so
 * a 600 px sketch and a 4000 px phone photo of the same drawing are judged the same (a fixed pixel tolerance rejected
 * the large photo). 1.4 mm is about 6 px on the sample drawings.
 */
const TOL_MM = 1.4

/** The prism family: trapezoid front profile with optional underside notch, top slot, end pockets and a vertical hole. */
export function buildPrism(X: number, Y: number, Z: number, p: PrismParams, hole: number): Prism | null {
  const ok = p.topW > 0 && p.topW < X && p.shoulder > 0 && p.shoulder < Z
  if (!ok) return null
  const a = (X - p.topW) / 2
  const profile: [number, number][] = [[0, 0], [0, p.shoulder], [a, Z], [X - a, Z], [X, p.shoulder], [X, 0]]
  if (p.notchW > 0) {
    if (p.notchW >= X || p.notchH <= 0 || p.notchH >= p.shoulder) return null
    profile.push([(X + p.notchW) / 2, 0], [(X + p.notchW) / 2, p.notchH], [(X - p.notchW) / 2, p.notchH], [(X - p.notchW) / 2, 0])
  }
  const pockets: Prism['pockets'] = []
  if (p.slotW > 0) {
    if (p.slotW >= p.topW || p.slotD <= 0 || Z - p.slotD <= p.shoulder * 0.5) return null
    pockets.push({ x0: (X - p.slotW) / 2, x1: (X + p.slotW) / 2, y0: 0, y1: Y, floor: Z - p.slotD })
  }
  const cuts: NonNullable<Prism['cuts']> = []
  if (p.grooveR > 0) {
    // The groove must leave a wall on each side of the flat top, and may not meet a slot as well.
    if (p.slotW > 0 || 2 * p.grooveR >= p.topW || p.grooveR >= Z - p.shoulder * 0.5) return null
    cuts.push({ x: X / 2, z: Z, r: p.grooveR })
  }
  if (p.endLen > 0) {
    if (p.pocketW <= 0 || p.pocketW >= Y || p.endLen >= X / 2 - Math.max(p.slotW, 2 * p.grooveR) / 2) return null
    const y0 = (Y - p.pocketW) / 2, y1 = (Y + p.pocketW) / 2, floor = p.pocketThrough ? 0 : p.shoulder
    pockets.push({ x0: 0, x1: p.endLen, y0, y1, floor }, { x0: X - p.endLen, x1: X, y0, y1, floor })
  }
  return { profile, depth: Y, pockets, holes: hole > 0 ? [{ x: X / 2, y: Y / 2, d: hole }] : [], ...(cuts.length ? { cuts } : {}) }
}

/** Model's visible edges in image pixels for a candidate. `origin` is where the solid's (0,0,0) falls on the image. */
function modelSegments(prism: Prism, origin: [number, number], scale: number, step: number): { segs: Segment2[]; rim?: [number, number] } {
  const v = prismIsoView(prism, step)
  return {
    segs: v.edges.filter(e => e.kind === 'visible').map(e => ({ a: [origin[0] + scale * e.a[0], origin[1] + scale * e.a[1]] as const, b: [origin[0] + scale * e.b[0], origin[1] + scale * e.b[1]] as const })),
    rim: v.rims[0] ? [origin[0] + scale * v.rims[0].cx, origin[1] + scale * v.rims[0].cy] : undefined,
  }
}

/**
 * Fits the prism family to an isometric drawing. The overall sizes come from the linked dimension lines; every other
 * parameter is one of the printed values (or absent), chosen by how well the model's isometric projection reproduces
 * the drawn edges. Pixel coordinates are only used for that comparison, never trusted as exact. Returns null when no
 * candidate reproduces the drawing, so a wrong shape is refused rather than drawn.
 */
export function inferIsoPrism(analysis: Analysis, w: number, h: number, scale: number, links: DimensionLinks, circle: IsoCircleCandidate | null): IsoPrismResult | null {
  // Each printed size belongs to the axis its dimension line runs along (x length, y depth, z height). A size can
  // only be a parameter along its own axis, which is what tells 45 (length) from 46 (depth) when they look alike.
  const axisOf = new Map<number, Set<Axis>>()
  for (const label of analysis.labels) {
    const parsed = parseDimensionText(label.text), line = label.dimensionIndex === undefined ? undefined : analysis.entities[label.dimensionIndex]
    if (!parsed || parsed.kind !== 'linear' || !line || line.type !== 'line') continue
    const axis = classifyEdge([line.start.x * w, line.start.y * h], [line.end.x * w, line.end.y * h], 8)?.axis
    if (axis) (axisOf.get(parsed.value) ?? axisOf.set(parsed.value, new Set()).get(parsed.value)!).add(axis)
  }
  const along = (axis: Axis) => [...axisOf].filter(([, axes]) => axes.has(axis)).map(([v]) => v).sort((a, b) => b - a)
  const overall = (axis: 'x' | 'y' | 'z') => Math.max(0, ...links.links.filter(l => l.axis === axis).map(l => l.value))
  const X = overall('x'), Y = overall('y'), Z = overall('z')
  if (!(X > 0 && Y > 0 && Z > 0)) return null

  const skip = new Set(circle?.entityIndices ?? [])
  const input: Segment2[] = analysis.entities.flatMap((e, i) => e.type === 'line' && isGeometry(e.style) && e.style !== 'hidden' && !skip.has(i)
    ? [{ a: [e.start.x * w, e.start.y * h] as const, b: [e.end.x * w, e.end.y * h] as const }] : [])
  if (input.length < 9) return null
  const xs = input.flatMap(s => [s.a[0], s.b[0]]), ys = input.flatMap(s => [s.a[1], s.b[1]])
  // x = y = 0 projects to the leftmost point; the lowest point is x = 0, y = Y, z = 0, which is Y / 2 below the origin.
  const origin: [number, number] = [Math.min(...xs) - 0 * C, Math.max(...ys) - scale * Y / 2]
  const hole = circle ? Math.round(circle.diameter) : 0
  const tolPx = TOL_MM * scale

  const score = (p: PrismParams, step: number) => {
    const prism = buildPrism(X, Y, Z, p, hole)
    if (!prism) return null
    const m = modelSegments(prism, origin, scale, step)
    const r = compareProjectedSegments(input, m.segs, tolPx, Math.max(1, tolPx / 3))
    return { prism, r, rim: m.rim, value: r.inputCoverage + r.modelCoverage }
  }
  const small = (axis: Axis, limit: number) => along(axis).filter(v => v < limit)
  const zero = (list: number[]) => [0, ...list]
  const radii = analysis.labels.flatMap(l => { const m = /^\s*R\s*(\d+(?:[.,]\d+)?)\s*$/i.exec(l.text); return m ? [Number(m[1]!.replace(',', '.'))] : [] }).filter(v => v > 0)
  let best: PrismParams = { topW: small('x', X)[0] ?? 0, shoulder: small('z', Z)[0] ?? 0, notchW: 0, notchH: 0, slotW: 0, slotD: 0, endLen: 0, pocketW: 0, pocketThrough: false, grooveR: 0 }
  let bestScore = score(best, 2.5)?.value ?? -1
  const groups: ((p: PrismParams) => PrismParams[])[] = [
    p => small('x', X).flatMap(topW => small('z', Z).map(shoulder => ({ ...p, topW, shoulder }))),
    p => zero(small('x', X)).flatMap(notchW => (notchW ? small('z', Z) : [0]).map(notchH => ({ ...p, notchW, notchH }))),
    p => zero(small('x', X)).flatMap(slotW => (slotW ? small('z', Z) : [0]).map(slotD => ({ ...p, slotW, slotD }))),
    p => zero(radii).map(grooveR => ({ ...p, grooveR })),
    p => zero(small('x', X)).flatMap(endLen => (endLen ? small('y', Y) : [0]).flatMap(pocketW => (endLen ? [false, true] : [false]).map(pocketThrough => ({ ...p, endLen, pocketW, pocketThrough })))),
  ]
  for (let round = 0; round < 2; round++) {
    let improved = false
    for (const group of groups) for (const candidate of group(best)) {
      const s = score(candidate, 2.5)
      if (s && s.value > bestScore + 1e-9) { best = candidate; bestScore = s.value; improved = true }
    }
    if (!improved) break
  }
  const final = score(best, 0.5)
  if (!final || final.r.inputCoverage < 0.97 || final.r.modelCoverage < 0.97) return null
  const evidence = [`Khớp họ lăng trụ với hình trục đo: ${(final.r.inputCoverage * 100).toFixed(0)}% nét ảnh được mô hình tái hiện, ${(final.r.modelCoverage * 100).toFixed(0)}% nét thấy của mô hình có trong ảnh (dung sai ${TOL_MM} mm).`]
  const assumptions = ['Vật thể đối xứng qua mặt phẳng giữa theo chiều dài và chiều sâu (người dùng xác nhận); phần bị che được suy ra theo nửa còn lại.']
  if (best.grooveR > 0) assumptions.push(`Rãnh R${best.grooveR} có trục dọc chiều sâu, tâm nằm trên mặt trên và ở giữa chiều dài: cung trên ảnh bắt đầu thẳng đứng ở hai mép rãnh, và mô hình dựng như vậy khớp nét ảnh trong dung sai ${TOL_MM} mm.`)
  if (best.endLen > 0 && best.pocketThrough) assumptions.push('Ô ở đầu vật thể suốt từ mặt trên xuống đáy (ảnh thấy cạnh đáy của thành ô, không thấy sàn); ô bên phải lấy theo bên trái.')
  if (final.prism.holes[0]) {
    if (circle && final.rim) {
      const miss = Math.hypot(final.rim[0] - circle.center[0], final.rim[1] - circle.center[1])
      if (miss > 2 * tolPx) return null
      evidence.push(`Miệng lỗ Ø${hole} của mô hình lệch ${miss.toFixed(1)} px so với cung nhận dạng được trên ảnh.`)
    }
    assumptions.push(`Lỗ Ø${hole} nằm ở tâm mặt đáy rãnh và được coi là xuyên suốt chiều cao: ảnh chỉ thấy miệng lỗ, không thấy đáy.`)
  }
  return { prism: final.prism, params: best, inputCoverage: final.r.inputCoverage, modelCoverage: final.r.modelCoverage, evidence, assumptions }
}
