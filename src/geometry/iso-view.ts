import { contains, type Prism } from './prism'
import { candidateEdges, traceEdges, type Edge2D } from './views'

const C = Math.sqrt(3) / 2

/** Page position (mm, y down) of a solid point in the isometric view. */
export const isoPoint = (x: number, y: number, z: number): [number, number] => [(x + y) * C, (y - x) / 2 - z]

/**
 * Visible and hidden edges of the prism seen in the standard isometric view, plus each vertical hole's rim as an
 * ellipse (centre and semi-axes in the same page mm). The rim sits at the height where the hole opens upward.
 */
export function prismIsoView(s: Prism, step = 0.5): { edges: Edge2D[]; rims: { cx: number; cy: number; rx: number; ry: number }[] } {
  const X = Math.max(...s.profile.map(p => p[0])), Z = Math.max(...s.profile.map(p => p[1]))
  // 'top' adds no hole edges to the candidates; the rims are drawn separately below.
  const edges = traceEdges((x, y, z) => contains(s, x, y, z), [X, s.depth, Z], candidateEdges(s, 'iso'), 'iso', { step, hidden: step === 0.5 })
  const rims = s.holes.map(h => {
    let top = 0
    for (let z = Z; z >= 0; z -= 0.25) if (contains(s, h.x + h.d / 2 + 0.3, h.y, z) || contains(s, h.x - h.d / 2 - 0.3, h.y, z)) { top = z; break }
    const [cx, cy] = isoPoint(h.x, h.y, top)
    return { cx, cy, rx: Math.sqrt(1.5) * h.d / 2, ry: Math.sqrt(0.5) * h.d / 2 }
  })
  return { edges, rims }
}
