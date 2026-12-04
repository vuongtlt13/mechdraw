import type { z } from 'zod'
import type { analysisSchema } from './schema'
import type { Prism } from '../geometry/prism'
import { calibrate } from './calibrate'
import { nominalize, printedValues } from './nominal'

type Analysis = z.infer<typeof analysisSchema>

export interface Inferred {
  solid: Prism | null
  /** Plain-language reasons the shape was or was not recognised. */
  evidence: string[]
  assumptions: string[]
  warnings: string[]
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol

/**
 * Lines that belong to the object. An AI that cannot tell a thin solid line from a hidden one labels it
 * "unknown"; those are still object edges, only dimension and centre lines are not.
 */
export const isGeometry = (style: string) => style === 'visible' || style === 'hidden' || style === 'unknown'

/**
 * Recognises a prism with a polygonal front profile, rectangular pockets open to the top
 * and vertical round holes, from a front view stacked above a top view. Other shapes are
 * refused rather than guessed.
 */
export function inferPrism(analysis: Analysis, width: number, height: number): Inferred {
  const evidence: string[] = [], warnings: string[] = []
  const cal = calibrate(analysis, width, height)
  const assumptions = [...cal.assumptions]
  const fail = (why: string): Inferred => ({ solid: null, evidence, assumptions, warnings: [...cal.warnings, why] })
  const s = cal.scale
  const [front, top] = cal.views
  if (!s || front?.name !== 'front' || top?.name !== 'top') return fail('Chưa xác định được hình chiếu đứng và hình chiếu bằng.')

  // Front view coordinates: x right, z up from the bottom edge. Top view: x right, y down from its top edge.
  const fx0 = front.bboxPx.left, fz0 = front.bboxPx.bottom, tx0 = top.bboxPx.left, ty0 = top.bboxPx.top
  const tol = 1.5 // mm
  type Seg = { a: [number, number]; b: [number, number]; style: string }
  const inBox = (e: Analysis['entities'][number], box: typeof front.bboxPx) => {
    const m = 0.02 * height
    return [e.start, e.end].every(p => p.x * width >= box.left - m && p.x * width <= box.right + m && p.y * height >= box.top - m && p.y * height <= box.bottom + m)
  }
  const segs = (box: typeof front.bboxPx, conv: (x: number, y: number) => [number, number]): Seg[] =>
    analysis.entities.filter(e => e.type === 'line' && isGeometry(e.style) && inBox(e, box))
      .map(e => ({ a: conv(e.start.x * width, e.start.y * height), b: conv(e.end.x * width, e.end.y * height), style: e.style }))
  const F = segs(front.bboxPx, (x, y) => [(x - fx0) / s, (fz0 - y) / s])
  const T = segs(top.bboxPx, (x, y) => [(x - tx0) / s, (y - ty0) / s])

  const X = front.widthMm ?? 0, Z = front.heightMm ?? 0, Y = top.heightMm ?? 0
  if (!near(X, top.widthMm ?? -1, 3)) return fail('Hai hình chiếu không cùng bề rộng; chưa dựng được.')
  evidence.push(`Hình bao: dài ${X.toFixed(1)} × sâu ${Y.toFixed(1)} × cao ${Z.toFixed(1)} mm.`)

  // Outline: walk the non-vertical/horizontal outer edges along the top and sides of the front view.
  const horiz = (g: Seg) => near(g.a[1], g.b[1], tol), vert = (g: Seg) => near(g.a[0], g.b[0], tol)
  const left = F.filter(g => vert(g) && near(g.a[0], 0, tol) && Math.abs(g.a[1] - g.b[1]) > tol)
  const right = F.filter(g => vert(g) && near(g.a[0], X, tol) && Math.abs(g.a[1] - g.b[1]) > tol)
  const slopes = F.filter(g => !horiz(g) && !vert(g) && Math.abs(g.a[0] - g.b[0]) > tol)
  const topEdge = F.filter(g => horiz(g) && near(g.a[1], Z, tol))
  if (!left.length || !right.length || slopes.length !== 2 || !topEdge.length) return fail('Đường bao hình đứng không phải dạng hình thang có hai cạnh xiên; chưa nhận dạng được.')
  const shoulderL = Math.max(...left.flatMap(g => [g.a[1], g.b[1]])), shoulderR = Math.max(...right.flatMap(g => [g.a[1], g.b[1]]))
  const sl = [...slopes].sort((p, q) => Math.min(p.a[0], p.b[0]) - Math.min(q.a[0], q.b[0]))
  const xl = Math.max(...sl[0]!.a.concat(sl[0]!.b).filter((_, i) => i % 2 === 0)), xr = Math.min(...sl[1]!.a.concat(sl[1]!.b).filter((_, i) => i % 2 === 0))
  const profile: [number, number][] = [[0, 0], [0, shoulderL], [xl, Z], [xr, Z], [X, shoulderR], [X, 0]]
  evidence.push(`Hình đứng là hình thang: vai trái cao ${shoulderL.toFixed(1)}, vai phải cao ${shoulderR.toFixed(1)}, mặt trên từ x = ${xl.toFixed(1)} đến ${xr.toFixed(1)} mm.`)

  // Pockets: rectangles in the top view touching the left/right end, with a matching step in the front view.
  const pockets: Prism['pockets'] = []
  for (const side of ['left', 'right'] as const) {
    const edge = side === 'left' ? 0 : X
    const vs = T.filter(g => vert(g) && g.style !== 'hidden' && Math.abs(g.a[1] - g.b[1]) > tol && !near(g.a[0], edge, tol) && !near(g.a[0], side === 'left' ? X : 0, tol))
    const cand = vs.filter(g => (side === 'left' ? g.a[0] < X / 3 : g.a[0] > (2 * X) / 3) && Math.min(g.a[1], g.b[1]) > tol && Math.max(g.a[1], g.b[1]) < Y - tol)
    for (const v of cand) {
      const y0 = Math.min(v.a[1], v.b[1]), y1 = Math.max(v.a[1], v.b[1])
      const x1 = v.a[0]
      // Front-view floor: a horizontal edge from the end face to x1, below the shoulder.
      const floor = F.find(g => horiz(g) && g.a[1] > tol && g.a[1] < Z - tol && near(Math.min(g.a[0], g.b[0]), side === 'left' ? 0 : x1, tol * 2) && near(Math.max(g.a[0], g.b[0]), side === 'left' ? x1 : X, tol * 2))
      if (!floor) continue
      pockets.push(side === 'left' ? { x0: 0, x1, y0, y1, floor: floor.a[1] } : { x0: x1, x1: X, y0, y1, floor: floor.a[1] })
      evidence.push(`Rãnh ${side === 'left' ? 'trái' : 'phải'}: ${(side === 'left' ? x1 : X - x1).toFixed(1)} mm theo dài × ${(y1 - y0).toFixed(1)} mm theo sâu, đáy ở độ cao ${floor.a[1].toFixed(1)} mm, hở lên trên và ra mặt đầu.`)
    }
  }
  if (pockets.length === 0) warnings.push('Không tìm thấy rãnh nào khớp giữa hai hình; chỉ dựng hình thang đùn.')

  // Holes: circles in the top view, with two vertical lines spanning the full height in the front view.
  const holes: Prism['holes'] = []
  analysis.entities.forEach(e => {
    if (e.type !== 'ellipse') return
    const cx = (e.start.x + e.end.x) / 2 * width, cy = (e.start.y + e.end.y) / 2 * height
    const d = (Math.abs(e.end.x - e.start.x) * width + Math.abs(e.end.y - e.start.y) * height) / 2 / s
    const hx = (cx - tx0) / s, hy = (cy - ty0) / s
    const through = F.filter(g => vert(g) && (near(g.a[0], hx - d / 2, tol) || near(g.a[0], hx + d / 2, tol)) && Math.abs(Math.abs(g.a[1] - g.b[1]) - Z) <= tol)
    if (through.length >= 2) {
      holes.push({ x: hx, y: hy, d })
      evidence.push(`Lỗ Ø${d.toFixed(1)} tại (x ${hx.toFixed(1)}, y ${hy.toFixed(1)}): hai nét của lỗ ở hình đứng chạy suốt chiều cao ${Z.toFixed(1)} mm, nên là lỗ xuyên.`)
    } else warnings.push(`Hình tròn Ø${d.toFixed(1)} không có hai nét dọc suốt chiều cao ở hình đứng; chưa kết luận lỗ xuyên nên bỏ qua.`)
  })
  assumptions.push('Vật thể là lăng trụ: tiết diện hình đứng được kéo dài suốt chiều sâu.')
  const solid = symmetrize({ profile, depth: Y, pockets, holes }, X, Y, tol)
  if (solid.changed) assumptions.push(`Vật thể đối xứng qua mặt phẳng giữa x = ${(X / 2).toFixed(1)} mm: các số đo trái/phải chênh nhau tối đa ${solid.maxDelta.toFixed(1)} mm (trong sai số ảnh ${tol} mm) nên được lấy bằng nhau.`)
  else if (solid.reason) evidence.push(solid.reason)
  // A symmetric part is rebuilt from the printed dimensions, so the views carry the numbers on the original drawing.
  let finalSolid = solid.prism
  if (solid.changed) {
    const nominal = nominalize(solid.prism, printedValues(analysis), tol)
    finalSolid = nominal.prism
    if (nominal.changes.length) assumptions.push(`Kích thước được lấy đúng theo số ghi trên bản vẽ gốc (sai lệch đọc ảnh tối đa ${tol} mm): ${nominal.changes.join('; ')}.`)
  }
  return { solid: finalSolid, evidence, assumptions, warnings: [...cal.warnings, ...warnings] }
}

/**
 * Drawing coordinates carry about a millimetre of noise, so two features that should mirror each other
 * come out slightly different. Mirror them only if every pair agrees within `tol`; otherwise keep the
 * measured shape, because a real asymmetry must not be erased.
 */
function symmetrize(s: Prism, X: number, Y: number, tol: number): { prism: Prism; changed: boolean; maxDelta: number; reason?: string } {
  const keep = (reason?: string) => ({ prism: s, changed: false, maxDelta: 0, reason })
  const p = s.profile
  if (p.length !== 6) return keep()
  const [, [, zl], [xl], [xr], [, zr]] = p as [[number, number], [number, number], [number, number], [number, number], [number, number], [number, number]]
  const z = (zl + zr) / 2, a = (xl + (X - xr)) / 2, top = p[2]![1]
  const deltas = [Math.abs(zl - zr), Math.abs(xl - (X - xr))]
  const pockets = s.pockets
  let mirrored = pockets
  if (pockets.length === 2) {
    const [l, r] = pockets[0]!.x0 === 0 ? [pockets[0]!, pockets[1]!] : [pockets[1]!, pockets[0]!]
    const len = (l.x1 - l.x0 + (r.x1 - r.x0)) / 2, y0 = (l.y0 + r.y0) / 2, y1 = (l.y1 + r.y1) / 2, floor = (l.floor + r.floor) / 2
    deltas.push(Math.abs(l.x1 - l.x0 - (r.x1 - r.x0)), Math.abs(l.y0 - r.y0), Math.abs(l.y1 - r.y1), Math.abs(l.floor - r.floor))
    mirrored = [{ x0: 0, x1: len, y0, y1, floor }, { x0: X - len, x1: X, y0, y1, floor }]
  } else if (pockets.length !== 0) return keep('Chỉ có một rãnh nên không áp dụng đối xứng.')
  const holes = s.holes.map(h => {
    deltas.push(Math.abs(h.x - X / 2), Math.abs(h.y - Y / 2))
    return { ...h, x: X / 2, y: Y / 2 }
  })
  const maxDelta = Math.max(...deltas)
  if (maxDelta > tol) return keep(`Không đối xứng (chênh tới ${maxDelta.toFixed(1)} mm, vượt sai số ${tol} mm) nên giữ đúng số đo trên ảnh.`)
  if (maxDelta === 0) return keep()
  return { prism: { profile: [[0, 0], [0, z], [a, top], [X - a, top], [X, z], [X, 0]], depth: s.depth, pockets: mirrored, holes }, changed: true, maxDelta }
}
