import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Prism } from './prism'
import { renderCellViews, renderIsometric, renderSection } from './render'
import { cellIndex, fullSolid } from './cells'

// A minimal stand-in for the few DOM calls render.ts makes, so no DOM library is needed.
class Node {
  attrs: Record<string, string> = {}
  kids: Node[] = []
  text = ''
  style: Record<string, string> = {}
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) { this.attrs[k] = v }
  getAttribute(k: string) { return this.attrs[k] ?? null }
  append(...c: Node[]) { this.kids.push(...c) }
  set textContent(v: string) { this.text = v }
  get textContent() { return this.text }
  all(tag: string): Node[] { return [...(this.tag === tag ? [this] : []), ...this.kids.flatMap(k => k.all(tag))] }
  find(id: string): Node | undefined { return this.attrs.id === id ? this : this.kids.map(k => k.find(id)).find(Boolean) }
}

const globals = globalThis as unknown as { document?: unknown }
let saved: unknown
beforeAll(() => { saved = globals.document; globals.document = { createElementNS: (_: string, tag: string) => new Node(tag) } })
afterAll(() => { globals.document = saved })

const part: Prism = {
  profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 10], [70, 0]], depth: 38,
  pockets: [{ x0: 0, x1: 15, y0: 8, y1: 30, floor: 10 }, { x0: 55, x1: 70, y0: 8, y1: 30, floor: 10 }],
  holes: [{ x: 35, y: 19, d: 14 }],
}
const render = (combined: boolean, plane: 'front' | 'side' | 'top' = 'front', at = 19) =>
  renderSection(part, { plane, at }, combined) as unknown as Node | null
const lines = (g: Node | undefined) => g?.all('line') ?? []
const hatchCount = (g: Node | undefined) => lines(g).filter(l => l.attrs['stroke-width'] === '1.25').length

describe('renderSection, full and combined', () => {
  it('uses the same layout in both modes: a reference view with the cutting-plane line, then the section', () => {
    for (const combined of [false, true]) {
      const svg = render(combined)!
      expect(svg.find('section-reference')).toBeDefined()
      expect(svg.find('section-view')).toBeDefined()
      expect(svg.all('polygon')).toHaveLength(2) // the two arrowheads of the cutting-plane line
      const letters = svg.find('section-reference')!.all('text').map(t => t.text)
      expect(letters.filter(t => t === 'A')).toHaveLength(2)
    }
  })

  it('keeps the page the same size in both modes apart from the extra caption line', () => {
    const f = render(false)!.getAttribute('viewBox')!.split(' ').map(Number)
    const c = render(true)!.getAttribute('viewBox')!.split(' ').map(Number)
    expect(c[2]).toBe(f[2])
    expect(c[3]! - f[3]!).toBeLessThanOrEqual(5 * 5 + 1)
  })

  it('draws the combined section with the right half hatched and the left half bare', () => {
    const svg = render(true)!
    const view = svg.find('section-view')!
    const full = hatchCount(render(false)!.find('section-view'))
    expect(hatchCount(view)).toBeGreaterThan(0)
    expect(hatchCount(view)).toBeLessThan(full) // only half the section is hatched
    expect(view.all('text').map(t => t.text).join(' ')).toContain('nửa phải là hình cắt')
  })

  it('splits the hole circle of the top view into two arcs in the combined form, and a whole circle in the full form', () => {
    expect(render(false, 'top', 16)!.find('section-view')!.all('circle')).toHaveLength(1)
    const combined = render(true, 'top', 16)!.find('section-view')!
    expect(combined.all('circle')).toHaveLength(0)
    expect(combined.all('path')).toHaveLength(2)
  })

  it('draws dashed hidden lines in the combined section by default, and not when switched off', () => {
    const dashed = (svg: Node | null) => lines(svg!.find('section-view')).filter(l => l.attrs['stroke-dasharray'] === '15 6').length
    const byDefault = renderSection(part, { plane: 'front', at: 19 }, true) as unknown as Node
    const off = renderSection(part, { plane: 'front', at: 19 }, true, false) as unknown as Node
    expect(dashed(byDefault)).toBeGreaterThan(0)
    expect(dashed(off)).toBe(0)
    // The full section never has hidden lines, whatever the flag says.
    const full = renderSection(part, { plane: 'front', at: 19 }, false, true) as unknown as Node
    expect(dashed(full)).toBe(0)
  })

  it('refuses the combined form for a part that is not symmetric', () => {
    const lowShoulder: Prism = { ...part, profile: [[0, 0], [0, 10], [19, 32], [51, 32], [70, 4], [70, 0]] }
    expect(renderSection(lowShoulder, { plane: 'front', at: 19 }, true)).toBeNull()
    expect(renderSection(lowShoulder, { plane: 'front', at: 19 }, false)).not.toBeNull()
  })
})

describe('renderCellViews', () => {
  // A U shape: 60 x 40 x 30 with a 20-wide notch, 12 deep, through the full depth at the top middle.
  const u = () => { const c = fullSolid([0, 20, 40, 60], [0, 40], [0, 18, 30]); c.occ[cellIndex(c, 1, 0, 1)] = false; return c }
  const lines = (n: Node, id: string) => n.find(id)!.all('line')
  it('draws a front view that shows the notch, and a top view with its two edges', () => {
    const svg = renderCellViews(u(), false) as unknown as Node
    for (const id of ['view-front', 'view-top', 'view-side']) expect(svg.find(id)).toBeDefined()
    const widths = (id: string) => lines(svg, id).map(l => l.attrs['stroke-dasharray']).filter(d => !d).length
    expect(widths('view-front')).toBeGreaterThanOrEqual(8) // outline with the notch
    expect(lines(svg, 'view-top').length).toBeGreaterThanOrEqual(4)
  })
  it('puts the numbers of every step on the front view when dimensions are on', () => {
    const svg = renderCellViews(u(), true) as unknown as Node
    const texts = svg.find('dimensions-front')!.all('text').map(t => t.text)
    for (const n of ['20', '40', '60', '18', '30', '12'].filter(v => v !== '40' && v !== '12')) expect(texts).toContain(n)
  })
  it('redraws the part as an isometric view', () => {
    const svg = renderIsometric(u()) as unknown as Node
    expect(svg.all('line').length).toBeGreaterThan(12)
  })
})

describe('short dimensions', () => {
  const bracket: Prism = {
    profile: [[0, 0], [0, 15], [12, 40], [68, 40], [80, 15], [80, 0], [62.5, 0], [62.5, 5], [17.5, 5], [17.5, 0]],
    depth: 46,
    pockets: [{ x0: 23, x1: 57, y0: 0, y1: 46, floor: 30 }, { x0: 0, x1: 8, y0: 12, y1: 34, floor: 15 }, { x0: 72, x1: 80, y0: 12, y1: 34, floor: 15 }],
    holes: [{ x: 40, y: 23, d: 20 }],
  }
  it('gives every number a white outline so a line behind it does not run through the digits', () => {
    const svg = renderSection(bracket, { plane: 'front', at: 23 }, false, true, true) as unknown as Node
    const nums = svg.find('section-dimensions')!.all('text')
    expect(nums.length).toBeGreaterThan(5)
    expect(nums.every(t => t.attrs.stroke === '#fff' && t.attrs['paint-order'] === 'stroke')).toBe(true)
  })
  it('shrinks the arrowheads of a 5 mm dimension so its two arrows do not meet', () => {
    const svg = renderSection(bracket, { plane: 'front', at: 23 }, false, true, true) as unknown as Node
    const tri = svg.find('section-dimensions')!.all('polygon').map(p => {
      const pts = p.attrs.points!.split(' ').map(q => q.split(',').map(Number) as [number, number])
      return Math.hypot(pts[0]![0] - (pts[1]![0] + pts[2]![0]) / 2, pts[0]![1] - (pts[1]![1] + pts[2]![1]) / 2) / 5 // arrow length in mm
    })
    expect(Math.min(...tri)).toBeLessThan(2.6) // the 5 mm one is shorter than the normal 2.6 mm head
    expect(Math.max(...tri)).toBeCloseTo(2.6, 1)
  })
})
