import type { Prism } from './prism'
import { viewCircles, viewEdges, type Circle2D, type Edge2D } from './views'
import { cutLine, halfSection, planeSize, sectionDrawing, type SectionSpec } from './section'
import { cellDimensions, sectionDimensions, viewDimensions, type Dimension } from './dimensions'
import { cellViewEdges } from './cells'
import type { CellSolid } from './cells'
import { isoProject, type P2 } from './iso'
import { isoVisibleSegments, mergeCollinear } from './cells'
import { prismIsoView } from './iso-view'

const NS = 'http://www.w3.org/2000/svg'
const SCALE = 5 // px per mm
const GAP = 14 // mm between views
const MARGIN = 10 // mm

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>) {
  const node = document.createElementNS(NS, name)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}

/** Line styles in mm of paper width; visible is the thick line, the others about a third of it. */
const STYLE: Record<Edge2D['kind'], { w: number; dash?: string }> = {
  visible: { w: 0.7 },
  hidden: { w: 0.25, dash: '3 1.2' },
  center: { w: 0.25, dash: '10 1.5 1.5 1.5' },
  hatch: { w: 0.25 },
}

const LABEL = 'A'

/**
 * Draws dimensions with thin lines, filled arrowheads and extension lines, with the number placed as the course
 * expects: above a horizontal dimension line, and to the left of a vertical one reading from the bottom.
 * Every dimension line lies outside the view's bounding box, so none crosses the drawing.
 * `p` maps a view's (u, v) in mm to page coordinates; `box` is that bounding box in the view's (u, v).
 * `vDown` says v grows downward (the top view); otherwise v is height and grows upward.
 */
function drawDimensions(g: SVGElement, dims: Dimension[], p: (u: number, v: number) => [number, number], box: { width: number; height: number }, vDown: boolean) {
  const thin = 0.25 * SCALE, TEXT = 3.2, ARROW_L = 2.6, ARROW_W = 0.9, GAP_EXT = 1.2, OVER = 1.6
  const ink = '#111'
  const unit = (a: [number, number], b: [number, number]): [number, number] => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
  const line = (a: [number, number], b: [number, number]) => g.append(el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: ink, 'stroke-width': thin }))
  const arrow = (tip: [number, number], dir: [number, number], len = ARROW_L) => {
    const back: [number, number] = [tip[0] - dir[0] * len * SCALE, tip[1] - dir[1] * len * SCALE], nx = -dir[1], ny = dir[0], w = ARROW_W * (len / ARROW_L) * SCALE
    g.append(el('polygon', { points: `${tip[0]},${tip[1]} ${back[0] + nx * w},${back[1] + ny * w} ${back[0] - nx * w},${back[1] - ny * w}`, fill: ink }))
  }
  const label = (x: number, y: number, t: string, rotate: boolean, anchor = 'middle') => {
    // A white halo keeps a centre line or hatch line that passes behind the number from running through its digits.
    const n = el('text', { x, y, 'text-anchor': anchor, 'font-size': TEXT * SCALE, 'font-family': 'Arial, sans-serif', fill: ink, stroke: '#fff', 'stroke-width': 0.9 * SCALE, 'stroke-linejoin': 'round', 'paint-order': 'stroke' })
    if (rotate) n.setAttribute('transform', `rotate(-90 ${x} ${y})`)
    n.textContent = t; g.append(n)
  }
  for (const d of dims) {
    if (d.kind === 'radius' && d.circle) {
      // A radius leader runs from the centre to the arc at 45° and ends in an arrow on the arc; the R and number
      // sit beside it, in the empty space of the groove.
      const c = d.circle, r = c.d / 2, k = Math.SQRT1_2
      const centre = p(c.cx, c.cy), tip = p(c.cx + k * r, c.cy - k * r)
      line(centre, tip); arrow(tip, unit(centre, tip))
      label((centre[0] + tip[0]) / 2 + 1.4 * SCALE, (centre[1] + tip[1]) / 2 - 0.6 * SCALE, d.text, false, 'start')
      continue
    }
    if (d.kind === 'diameter' && d.circle) {
      // A leader leaves the circle at 45° up and to the right, ending in a short shelf that carries the text.
      const c = d.circle, r = c.d / 2, k = Math.SQRT1_2
      const tip = p(c.cx + k * r, c.cy - k * r)
      const elbow = p(c.cx + k * (r + 10), c.cy - k * (r + 10))
      line(elbow, tip); arrow(tip, unit(elbow, tip))
      // The shelf runs from the elbow back toward the hole's axis, over plain material, clear of the pockets.
      const shelf: [number, number] = [elbow[0] - 12 * SCALE, elbow[1]]
      line(elbow, shelf)
      label((elbow[0] + shelf[0]) / 2, elbow[1] - 1 * SCALE, d.text, false)
      continue
    }
    const horizontal = d.axis === 'h'
    // The dimension line sits `offset` mm beyond the bounding box on its side.
    const beyondHigh = box.height + d.offset, beyondLow = -d.offset
    // 'top' is the top of the PAGE: the low-v side when v grows downward, the high-v side when it grows upward.
    const lineAt = d.lineAt ?? (d.side === 'left' ? -d.offset : d.side === 'right' ? box.width + d.offset : d.side === 'top' ? (vDown ? beyondLow : beyondHigh) : (vDown ? beyondHigh : beyondLow))
    const a = horizontal ? p(d.from, lineAt) : p(lineAt, d.from), b = horizontal ? p(d.to, lineAt) : p(lineAt, d.to)
    const startTo = d.startTo ?? d.start
    const fa = horizontal ? p(d.from, d.start) : p(d.start, d.from), fb = horizontal ? p(d.to, startTo) : p(startTo, d.to)
    for (const [feat, dim] of [[fa, a], [fb, b]] as const) {
      const u = unit(feat, dim)
      line([feat[0] + u[0] * GAP_EXT * SCALE, feat[1] + u[1] * GAP_EXT * SCALE], [dim[0] + u[0] * OVER * SCALE, dim[1] + u[1] * OVER * SCALE])
    }
    line(a, b)
    const u = unit(a, b)
    // A short dimension gets smaller arrowheads so the two never meet, and its number clears the extension lines.
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]) / SCALE
    const arrowLen = Math.max(1.3, Math.min(ARROW_L, span / 2.6))
    arrow(a, [-u[0], -u[1]], arrowLen); arrow(b, u, arrowLen)
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const textWidth = [...d.text].reduce((w, ch) => w + (ch === '.' ? 0.28 : 0.56) * TEXT, 0)
    // The number sits above (or beside) the line; when it is wider than the gap between the extension lines it is
    // lifted past their ends instead of touching them.
    const lift = textWidth > span - 1 ? OVER + 0.8 : 1.1
    if (horizontal) label(mid[0], mid[1] - lift * SCALE, d.text, false)
    else label(mid[0] - lift * SCALE, mid[1] + (textWidth > span - 1 ? 0 : 0), d.text, true)
  }
}

/**
 * A section view next to the view that carries its cutting-plane line.
 * The cutting line is a thin chain line with thick ends, arrows pointing the way the viewer looks, and a
 * letter at each end; the section is titled with the same letters.
 */
export function renderSection(s: Prism, spec: SectionSpec, combined = false, showHidden = true, withDimensions = false): SVGSVGElement | null {
  // In the combined form the right-hand view is half outside view and half section, split on the axis of symmetry.
  const half = combined ? halfSection(s, spec, { hidden: showHidden }) : null
  if (combined && !half) return null
  const full = half ? null : sectionDrawing(s, spec)
  const draw = {
    hatch: half ? half.hatch : full!.hatch,
    edges: half ? [...half.exterior, ...half.section, half.axisLine] : full!.edges,
    circles: half ? [] : full!.circles,
    arcs: half ? half.arcs : [],
  }
  const cut = cutLine(s, spec)
  const X = Math.max(...s.profile.map(p => p[0])), Z = Math.max(...s.profile.map(p => p[1])), Y = s.depth
  const refSize = cut.reference === 'front' ? { w: X, h: Z } : { w: X, h: Y }
  const secSize = planeSize(s, spec.plane)
  const PAD = 16, ARROW = 9
  // Room for the section's dimension lines: to its left and below it.
  const dimRoom = withDimensions ? { l: 22, r: 10, t: 20, b: 20 } : { l: 0, r: 0, t: 0, b: 0 }
  const refBox = { ox: PAD, oy: PAD + dimRoom.t, w: refSize.w, h: refSize.h }
  const secBox = { ox: PAD + refSize.w + GAP + 8 + dimRoom.l, oy: PAD + dimRoom.t, w: secSize.width, h: secSize.height }
  const totalW = secBox.ox + secSize.width + PAD + dimRoom.r, totalH = PAD * 2 + dimRoom.t + dimRoom.b + Math.max(refSize.h, secSize.height) + (combined ? 17 : 12)
  const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${totalW * SCALE} ${totalH * SCALE}`, role: 'img', 'aria-label': combined ? `Hình cắt kết hợp ${LABEL}–${LABEL}` : `Hình cắt ${LABEL}–${LABEL}` })
  svg.append(el('rect', { width: totalW * SCALE, height: totalH * SCALE, fill: '#fff' }))

  const page = (box: { ox: number; oy: number; h: number }, down: boolean) => (u: number, v: number): [number, number] =>
    [(box.ox + u) * SCALE, (down ? box.oy + v : box.oy + box.h - v) * SCALE]
  const stroke = (g: SVGElement, a: [number, number], b: [number, number], kind: Edge2D['kind']) => {
    const st = STYLE[kind]
    const line = el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#111', 'stroke-width': st.w * SCALE })
    if (st.dash) line.setAttribute('stroke-dasharray', st.dash.split(' ').map(n => Number(n) * SCALE).join(' '))
    g.append(line)
  }
  const text = (g: SVGElement, x: number, y: number, t: string, size = 3.2, anchor = 'middle') => {
    const n = el('text', { x, y, 'text-anchor': anchor, 'font-size': size * SCALE, 'font-family': 'Arial, sans-serif', fill: '#111' }); n.textContent = t; g.append(n)
  }

  // Reference view with the cutting-plane line.
  const refPlane = cut.reference
  const refG = el('g', { id: 'section-reference' })
  const rp = page(refBox, refPlane === 'top')
  for (const kind of ['center', 'hidden', 'visible'] as const) for (const e of viewEdges(s, refPlane).filter(x => x.kind === kind)) stroke(refG, rp(...e.a), rp(...e.b), kind)
  for (const c of viewCircles(s, refPlane)) refG.append(el('circle', { cx: rp(c.cx, c.cy)[0], cy: rp(c.cx, c.cy)[1], r: (c.d / 2) * SCALE, fill: 'none', stroke: '#111', 'stroke-width': STYLE.visible.w * SCALE }))
  const over = 4 // the line extends past the part
  const dx = cut.b[0] - cut.a[0], dy = cut.b[1] - cut.a[1], len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len
  const ext = (p: [number, number], sign: number): [number, number] => [p[0] + sign * ux * over, p[1] + sign * uy * over]
  const p0 = ext(cut.a, -1), p1 = ext(cut.b, 1)
  const thin = el('line', { x1: rp(...p0)[0], y1: rp(...p0)[1], x2: rp(...p1)[0], y2: rp(...p1)[1], stroke: '#111', 'stroke-width': 0.25 * SCALE, 'stroke-dasharray': [10, 1.5, 1.5, 1.5].map(n => n * SCALE).join(' ') })
  refG.append(thin)
  const endLen = 6
  const sight: [number, number] = [cut.dir[0], cut.dir[1]]
  const sightPage: [number, number] = [sight[0], refPlane === 'top' ? sight[1] : -sight[1]] // page y runs downward
  for (const [from, sign] of [[p0, 1], [p1, -1]] as const) {
    const q: [number, number] = [from[0] + sign * ux * endLen, from[1] + sign * uy * endLen]
    stroke(refG, rp(...from), rp(...q), 'visible')
    // Arrow at the outer end of the thick segment, pointing along the viewing direction.
    const base = rp(...from), tip: [number, number] = [base[0] + sightPage[0] * ARROW * SCALE, base[1] + sightPage[1] * ARROW * SCALE]
    stroke(refG, base, tip, 'visible')
    const nx = -sightPage[1], ny = sightPage[0], hw = 1.6 * SCALE, hl = 3.2 * SCALE
    const back: [number, number] = [tip[0] - sightPage[0] * hl, tip[1] - sightPage[1] * hl]
    refG.append(el('polygon', { points: `${tip[0]},${tip[1]} ${back[0] + nx * hw},${back[1] + ny * hw} ${back[0] - nx * hw},${back[1] - ny * hw}`, fill: '#111' }))
    text(refG, tip[0] + sightPage[0] * 3.6 * SCALE, tip[1] + sightPage[1] * 3.6 * SCALE + 1.1 * SCALE, LABEL, 4)
  }
  text(refG, (refBox.ox + refBox.w / 2) * SCALE, (refBox.oy + refBox.h + 9) * SCALE, refPlane === 'top' ? 'Hình chiếu bằng' : 'Hình chiếu đứng')
  svg.append(refG)

  // Section view.
  const secG = el('g', { id: 'section-view' })
  const sp = page(secBox, spec.plane === 'top')
  for (const e of draw.hatch) stroke(secG, sp(...e.a), sp(...e.b), 'hatch')
  for (const kind of ['center', 'hidden', 'visible'] as const) for (const e of draw.edges.filter(x => x.kind === kind)) stroke(secG, sp(...e.a), sp(...e.b), kind)
  for (const c of draw.circles) secG.append(el('circle', { cx: sp(c.cx, c.cy)[0], cy: sp(c.cx, c.cy)[1], r: (c.d / 2) * SCALE, fill: 'none', stroke: '#111', 'stroke-width': STYLE.visible.w * SCALE }))
  for (const arc of draw.arcs) {
    const d = arc.map((pt, k) => `${k ? 'L' : 'M'}${sp(...pt)[0].toFixed(2)} ${sp(...pt)[1].toFixed(2)}`).join(' ')
    secG.append(el('path', { d, fill: 'none', stroke: '#111', 'stroke-width': STYLE.visible.w * SCALE }))
  }
  if (withDimensions) {
    const dg = el('g', { id: 'section-dimensions' })
    drawDimensions(dg, sectionDimensions(s, spec.plane, spec.at), (u, v) => sp(u, v), { width: secBox.w, height: secBox.h }, spec.plane === 'top')
    secG.append(dg)
  }
  const axis = spec.plane === 'front' ? 'y' : spec.plane === 'side' ? 'x' : 'z'
  const titleGap = withDimensions ? 21 : 9
  text(secG, (secBox.ox + secBox.w / 2) * SCALE, (secBox.oy + secBox.h + titleGap) * SCALE, `${LABEL}–${LABEL}  (${axis} = ${spec.at.toFixed(1)} mm)`, 3.6)
  if (half) text(secG, (secBox.ox + secBox.w / 2) * SCALE, (secBox.oy + secBox.h + titleGap + 5) * SCALE, `${spec.plane === 'top' ? 'nửa dưới' : 'nửa phải'} là hình cắt, nửa còn lại là hình chiếu`, 3)
  svg.append(secG)
  return svg
}

/** What the three-view layout needs from a solid: its size and, per view, edges, circles and dimensions. */
interface ViewSource {
  X: number; Y: number; Z: number
  edges: (plane: 'front' | 'top' | 'side') => Edge2D[]
  circles: (plane: 'front' | 'top' | 'side') => Circle2D[]
  dimensions: (plane: 'front' | 'top' | 'side') => Dimension[]
}

/**
 * First-angle layout: front view top-left, top view below it, left view to the right of the front view.
 * Returns an SVG whose units are mm × SCALE.
 */
export function renderThreeViews(s: Prism, withDimensions = false): SVGSVGElement {
  return layoutThreeViews({
    X: Math.max(...s.profile.map(p => p[0])), Z: Math.max(...s.profile.map(p => p[1])), Y: s.depth,
    edges: plane => viewEdges(s, plane), circles: plane => viewCircles(s, plane), dimensions: plane => viewDimensions(s, plane),
  }, withDimensions)
}

/** The same layout for a part built from boxes (isometric problem). */
export function renderCellViews(s: CellSolid, withDimensions = false): SVGSVGElement {
  const X = s.xs[s.xs.length - 1]!, Y = s.ys[s.ys.length - 1]!, Z = s.zs[s.zs.length - 1]!
  const cache = new Map<string, Edge2D[]>()
  return layoutThreeViews({
    X, Y, Z,
    edges: plane => cache.get(plane) ?? cache.set(plane, cellViewEdges(s, plane)).get(plane)!,
    circles: () => [], dimensions: plane => cellDimensions(s, plane),
  }, withDimensions)
}

/** The part redrawn in the standard isometric view: axes at 30°, 30° and 90°, scale 1 on all three. */
export function renderIsometric(s: CellSolid): SVGSVGElement {
  const segs = mergeCollinear(isoVisibleSegments(s))
  const pts: P2[] = segs.flatMap(e => [isoProject(e.a), isoProject(e.b)])
  const minX = Math.min(...pts.map(p => p[0])), maxX = Math.max(...pts.map(p => p[0]))
  const minY = Math.min(...pts.map(p => p[1])), maxY = Math.max(...pts.map(p => p[1]))
  const pad = 8, w = maxX - minX + 2 * pad, h = maxY - minY + 2 * pad + 8
  const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${w * SCALE} ${h * SCALE}`, role: 'img', 'aria-label': 'Hình chiếu trục đo vuông góc đều dựng lại' })
  svg.append(el('rect', { width: w * SCALE, height: h * SCALE, fill: '#fff' }))
  for (const e of segs) {
    const a = isoProject(e.a, [pad - minX, pad - minY], 1), b = isoProject(e.b, [pad - minX, pad - minY], 1)
    svg.append(el('line', { x1: a[0] * SCALE, y1: a[1] * SCALE, x2: b[0] * SCALE, y2: b[1] * SCALE, stroke: '#111', 'stroke-width': STYLE.visible.w * SCALE, 'stroke-linecap': 'round' }))
  }
  const t = el('text', { x: (w / 2) * SCALE, y: (h - 3) * SCALE, 'text-anchor': 'middle', 'font-size': 3.2 * SCALE, 'font-family': 'Arial, sans-serif', fill: '#111' })
  t.textContent = 'Hình chiếu trục đo vuông góc đều (chuẩn hóa)'
  svg.append(t)
  return svg
}

function layoutThreeViews(src: ViewSource, withDimensions: boolean): SVGSVGElement {
  const { X, Y, Z } = src
  // Room for dimension lines, their numbers and the title: left, right, below and above each view.
  const room = withDimensions ? { l: 26, r: 14, t: 20, b: 24 } : { l: 0, r: 0, t: 0, b: 0 }
  const front = { ox: MARGIN + room.l, oy: MARGIN + room.t, w: X, h: Z }
  const top = { ox: MARGIN + room.l, oy: MARGIN + room.t + Z + GAP + room.b + room.t, w: X, h: Y }
  const side = { ox: MARGIN + room.l + X + GAP + room.r + room.l, oy: MARGIN + room.t, w: Y, h: Z }
  const totalW = side.ox + Y + MARGIN + room.r, totalH = top.oy + Y + MARGIN + room.b
  const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${totalW * SCALE} ${totalH * SCALE}`, role: 'img', 'aria-label': 'Ba hình chiếu: đứng, bằng và cạnh' })
  svg.style.background = '#fff'
  svg.append(Object.assign(el('rect', { width: totalW * SCALE, height: totalH * SCALE, fill: '#fff' })))

  const draw = (plane: 'front' | 'top' | 'side', box: typeof front, label: string) => {
    const g = el('g', { id: `view-${plane}` })
    // Height axes point up, so flip z; the top view's y already runs downward.
    const pt = (p: [number, number]): [number, number] => [
      (box.ox + p[0]) * SCALE,
      (plane === 'top' ? box.oy + p[1] : box.oy + box.h - p[1]) * SCALE,
    ]
    const order: Edge2D['kind'][] = ['center', 'hidden', 'visible'] // thick lines on top
    for (const kind of order) for (const e of src.edges(plane).filter(x => x.kind === kind)) {
      const [x1, y1] = pt(e.a), [x2, y2] = pt(e.b), st = STYLE[kind]
      const line = el('line', { x1, y1, x2, y2, stroke: '#111', 'stroke-width': st.w * SCALE })
      if (st.dash) line.setAttribute('stroke-dasharray', st.dash.split(' ').map(n => Number(n) * SCALE).join(' '))
      g.append(line)
    }
    for (const c of src.circles(plane)) {
      const [cx, cy] = pt([c.cx, c.cy])
      g.append(el('circle', { cx, cy, r: (c.d / 2) * SCALE, fill: 'none', stroke: '#111', 'stroke-width': STYLE.visible.w * SCALE }))
    }
    if (withDimensions) {
      const dg = el('g', { id: `dimensions-${plane}` })
      drawDimensions(dg, src.dimensions(plane), (u, v) => pt([u, v]), { width: box.w, height: box.h }, plane === 'top')
      g.append(dg)
    }
    // With dimensions, the title sits below the dimension lines instead of right under the view.
    const text = el('text', { x: (box.ox + box.w / 2) * SCALE, y: (box.oy + box.h + (withDimensions ? 21 : 7)) * SCALE, 'text-anchor': 'middle', 'font-size': 3.2 * SCALE, 'font-family': 'Arial, sans-serif', fill: '#111' })
    text.textContent = label
    g.append(text)
    svg.append(g)
  }
  draw('front', front, 'Hình chiếu đứng')
  draw('top', top, 'Hình chiếu bằng')
  draw('side', side, 'Hình chiếu cạnh (nhìn từ trái)')
  return svg
}

/** The prism redrawn in the standard isometric view: visible edges and the round hole's rim as an ellipse. */
export function renderPrismIsometric(s: Prism): SVGSVGElement {
  const v = prismIsoView(s)
  const edges = v.edges.filter(e => e.kind === 'visible')
  const xs = [...edges.flatMap(e => [e.a[0], e.b[0]]), ...v.rims.flatMap(r => [r.cx - r.rx, r.cx + r.rx])]
  const ys = [...edges.flatMap(e => [e.a[1], e.b[1]]), ...v.rims.flatMap(r => [r.cy - r.ry, r.cy + r.ry])]
  const minX = Math.min(...xs), minY = Math.min(...ys), pad = 8
  const w = Math.max(...xs) - minX + 2 * pad, h = Math.max(...ys) - minY + 2 * pad + 8
  const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${w * SCALE} ${h * SCALE}`, role: 'img', 'aria-label': 'Hình chiếu trục đo vuông góc đều dựng lại' })
  svg.append(el('rect', { width: w * SCALE, height: h * SCALE, fill: '#fff' }))
  const at = (p: [number, number]): [number, number] => [(p[0] - minX + pad) * SCALE, (p[1] - minY + pad) * SCALE]
  for (const e of edges) {
    const a = at(e.a), b = at(e.b)
    svg.append(el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#111', 'stroke-width': STYLE.visible.w * SCALE, 'stroke-linecap': 'round' }))
  }
  for (const r of v.rims) {
    const c = at([r.cx, r.cy])
    svg.append(el('ellipse', { cx: c[0], cy: c[1], rx: r.rx * SCALE, ry: r.ry * SCALE, fill: 'none', stroke: '#111', 'stroke-width': STYLE.visible.w * SCALE }))
  }
  const t = el('text', { x: (w / 2) * SCALE, y: (h - 3) * SCALE, 'text-anchor': 'middle', 'font-size': 3.2 * SCALE, 'font-family': 'Arial, sans-serif', fill: '#111' })
  t.textContent = 'Hình chiếu trục đo vuông góc đều (chuẩn hóa)'
  svg.append(t)
  return svg
}
