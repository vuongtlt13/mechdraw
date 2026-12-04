import type { z } from 'zod'
import type { analysisSchema } from './schema'
import type { Prism } from '../geometry/prism'
import { parseDimensionText } from './calibrate'

type Analysis = z.infer<typeof analysisSchema>

/** Every value printed on the source drawing, whether or not it is linked to a line. */
export function printedValues(analysis: Analysis): number[] {
  return [...new Set(analysis.labels.flatMap(label => { const p = parseDimensionText(label.text); return p ? [p.value] : [] }))]
}

const r1 = (n: number) => Math.round(n * 10) / 10

/**
 * Replaces each measured size by the printed dimension it matches (within `tol` mm), so the solid and every view
 * drawn from it carries the numbers on the original drawing instead of readings that are off by a fraction of a
 * millimetre. A size with no printed counterpart is only rounded to 0.1 mm.
 *
 * Only for the symmetric trapezoid prism: both halves are rebuilt from one set of numbers. Anything else is
 * returned unchanged.
 */
export function nominalize(s: Prism, printed: readonly number[], tol: number): { prism: Prism; changes: string[] } {
  const p = s.profile
  if (p.length !== 6 || (s.pockets.length !== 0 && s.pockets.length !== 2)) return { prism: s, changes: [] }
  const changes: string[] = []
  const snap = (v: number, name: string) => {
    let best: number | undefined, bd = Infinity
    for (const q of printed) { const d = Math.abs(q - v); if (d <= tol && d < bd) { bd = d; best = q } }
    const out = best ?? r1(v)
    if (Math.abs(out - v) >= 0.05) changes.push(`${name} ${r1(v)} → ${out}`)
    return out
  }
  const X = snap(Math.max(...p.map(q => q[0])), 'dài')
  const Y = snap(s.depth, 'sâu')
  const Z = snap(p[2]![1], 'cao')
  const zs = snap((p[1]![1] + p[4]![1]) / 2, 'cao vai')
  const oldTop = p[3]![0] - p[2]![0]
  const topW = snap(oldTop, 'rộng mặt trên')
  const a = (X - topW) / 2
  const pockets: Prism['pockets'] = []
  if (s.pockets.length === 2) {
    const [l, r] = s.pockets[0]!.x0 <= 0.01 ? [s.pockets[0]!, s.pockets[1]!] : [s.pockets[1]!, s.pockets[0]!]
    const len = snap((l.x1 - l.x0 + (r.x1 - r.x0)) / 2, 'dài rãnh')
    const width = snap((l.y1 - l.y0 + (r.y1 - r.y0)) / 2, 'rộng rãnh')
    const floor = snap((l.floor + r.floor) / 2, 'cao đáy rãnh')
    const y0 = Y / 2 - width / 2, y1 = Y / 2 + width / 2
    pockets.push({ x0: 0, x1: len, y0, y1, floor }, { x0: X - len, x1: X, y0, y1, floor })
  }
  const holes = s.holes.map(h => ({ x: X / 2, y: Y / 2, d: snap(h.d, 'đường kính lỗ') }))
  return { prism: { profile: [[0, 0], [0, zs], [a, Z], [X - a, Z], [X, zs], [X, 0]], depth: Y, pockets, holes }, changes }
}
