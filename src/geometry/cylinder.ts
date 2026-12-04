import type { Circle2D, Edge2D, Plane } from './views'

/** A finite circular cylinder, aligned with one of the solid's axes. All coordinates are in mm. */
export interface Cylinder {
  axis: 'x' | 'y' | 'z'
  /** Centre of the first circular end. */
  origin: readonly [number, number, number]
  radius: number
  /** Distance along the positive cylinder axis. */
  length: number
}

export interface CylinderProjection {
  /** Outline of the isolated cylinder, not yet classified against other material. */
  edges: Edge2D[]
  circles: Circle2D[]
  /** Axis line, separated so callers can apply drawing conventions and clipping. */
  center: Edge2D[]
}

/**
 * Orthographic projection of an isolated finite cylinder. This is purely geometric: it does not assert that a
 * cylinder is a hole or a boss, nor decide visibility when it intersects another solid. Those require the full solid.
 * Coordinates follow views.ts: front=(x,z), top=(x,y), side=(y,z).
 */
export function projectCylinder(c: Cylinder, plane: Plane): CylinderProjection {
  if (!Number.isFinite(c.radius) || c.radius <= 0 || !Number.isFinite(c.length) || c.length <= 0 || c.origin.some(v => !Number.isFinite(v))) {
    throw new RangeError('Hình trụ cần bán kính, chiều dài dương và tọa độ hữu hạn.')
  }
  const axes = plane === 'front' ? [0, 2] as const : plane === 'top' ? [0, 1] as const : [1, 2] as const
  const axis = c.axis === 'x' ? 0 : c.axis === 'y' ? 1 : 2
  const u = c.origin[axes[0]], v = c.origin[axes[1]], r = c.radius
  const line = (a: [number, number], b: [number, number], kind: 'visible' | 'center'): Edge2D => ({ a, b, kind })
  if (!axes.includes(axis as never)) {
    return { edges: [], circles: [{ cx: u, cy: v, d: 2 * r }], center: [line([u - r, v], [u + r, v], 'center'), line([u, v - r], [u, v + r], 'center')] }
  }
  const horizontal = axes[0] === axis
  const p = (along: number, across: number): [number, number] => horizontal ? [u + along, v + across] : [u + across, v + along]
  return {
    edges: [line(p(0, -r), p(c.length, -r), 'visible'), line(p(0, r), p(c.length, r), 'visible'), line(p(0, -r), p(0, r), 'visible'), line(p(c.length, -r), p(c.length, r), 'visible')],
    circles: [], center: [line(p(0, 0), p(c.length, 0), 'center')],
  }
}
