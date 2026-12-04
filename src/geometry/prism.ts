/** A prism: front profile (x, z) extruded along y, minus rectangular pockets and vertical round holes. All in mm. */
export interface Prism {
  /** Closed polygon in the front view, x to the right, z up. */
  profile: [number, number][]
  depth: number
  /** Box cuts open to the top: x/y extents, material removed for z >= floor. */
  pockets: { x0: number; x1: number; y0: number; y1: number; floor: number }[]
  /** Vertical holes: centre (x, y), diameter, through the whole height. */
  holes: { x: number; y: number; d: number }[]
  /**
   * Cylindrical cuts with the axis along y through the whole depth (a round groove across the part), centre (x, z)
   * and radius r. Material inside the circle is removed.
   */
  cuts?: { x: number; z: number; r: number }[]
}

export function inPolygon(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!, [xj, zj] = poly[j]!
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

export function contains(s: Prism, x: number, y: number, z: number): boolean {
  if (y < 0 || y > s.depth || !inPolygon(x, z, s.profile)) return false
  if (s.pockets.some(p => x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1 && z >= p.floor)) return false
  if (s.cuts?.some(c => Math.hypot(x - c.x, z - c.z) < c.r)) return false
  return !s.holes.some(h => Math.hypot(x - h.x, y - h.y) < h.d / 2)
}

export type Plane = 'front' | 'top' | 'side'

/** Boolean occupancy of the solid projected onto a plane, sampled every `step` mm. */
export function silhouette(s: Prism, plane: Plane, step = 0.5) {
  const xs = s.profile.map(p => p[0]), zs = s.profile.map(p => p[1])
  const X = Math.max(...xs), Z = Math.max(...zs), Y = s.depth
  const [a, b] = plane === 'front' ? [X, Z] : plane === 'top' ? [X, Y] : [Y, Z]
  const cols = Math.round(a / step), rows = Math.round(b / step)
  const grid: boolean[][] = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false))
  const nx = Math.round(X / step), ny = Math.round(Y / step), nz = Math.round(Z / step)
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    if (!contains(s, (i + 0.5) * step, (j + 0.5) * step, (k + 0.5) * step)) continue
    const [c, r] = plane === 'front' ? [i, k] : plane === 'top' ? [i, j] : [j, k]
    grid[r]![c] = true
  }
  return { grid, step }
}
