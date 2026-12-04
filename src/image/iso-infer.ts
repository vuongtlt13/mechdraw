import type { z } from 'zod'
import type { analysisSchema } from './schema'
import { autoLinkLabels, parseDimensionText } from './calibrate'
import { classifyEdge, liftVertices, type P2 } from '../geometry/iso'
import { cellCounts, cellIndex, extent, fullSolid, isoVisibleSegments, type CellSolid } from '../geometry/cells'
import { isGeometry } from './infer'
import { printedValues } from './nominal'
import { detectTopCircle } from './iso-circle'
import { linkIsoDimensions } from './iso-dimension-links'
import { inferIsoPrism } from './iso-prism'
import type { Prism } from '../geometry/prism'

type Analysis = z.infer<typeof analysisSchema>

export interface IsoInferred {
  solid: CellSolid | null
  /** Set instead of `solid` when the drawing was recognised as the trapezoid-prism family (slanted faces, round hole). */
  prism: Prism | null
  /** Pixels per millimetre read from the printed dimensions. */
  scale: number | null
  evidence: string[]
  assumptions: string[]
  warnings: string[]
  /** Length (mm) of drawn edges the solid does not show, and of the solid's edges the drawing lacks. */
  missing: number
  extra: number
}

/**
 * A doubt about one printed number (its pixel length looks off, or its extension lines are ambiguous). It is held back
 * until the model is fitted: if the model uses that number and reproduces the drawing, the doubt is dropped and the
 * fit is the evidence; otherwise it is reported as a warning.
 */
interface SoftWarning { text: string; message: string; detail: string }

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }
const r1 = (n: number) => Math.round(n * 10) / 10
const ANGLE_TOL = 6 // degrees: hand-drawn isometric axes are often 2–4° off

/** Scale from the dimension lines that follow an isometric axis: px per mm, with the median to resist a bad link. */
function readScale(analysis: Analysis, w: number, h: number, warnings: string[], evidence: string[], soft: SoftWarning[]): number | null {
  const rows: { text: string; scale: number; pixels: number; value: number }[] = []
  for (const label of analysis.labels) {
    const parsed = parseDimensionText(label.text)
    if (!parsed) { if (label.text.trim() && !/^\s*R\s*\d/i.test(label.text)) warnings.push(`Số đo "${label.text}" không phải kích thước dài nên chưa dùng (bán kính, ghi chú…).`); continue }
    if (parsed.kind === 'diameter') continue
    const line = label.dimensionIndex === undefined ? undefined : analysis.entities[label.dimensionIndex]
    if (!line || line.type !== 'line') { warnings.push(`Số đo "${label.text}" chưa gắn với đường kích thước; bỏ qua.`); continue }
    const a: P2 = [line.start.x * w, line.start.y * h], b: P2 = [line.end.x * w, line.end.y * h]
    if (!classifyEdge(a, b, ANGLE_TOL)) { warnings.push(`Đường kích thước "${label.text}" không song song trục nào của hình trục đo; bỏ qua.`); continue }
    // A dimension line may extend past its arrowheads, especially on small dimensions.
    // Only use it when exactly two arrow tips unambiguously identify the measured span.
    const tips = [
      ...(line.arrows === 'start' || line.arrows === 'both' ? [0] : []),
      ...(line.arrows === 'end' || line.arrows === 'both' ? [1] : []),
      ...(line.midArrows?.map(arrow => arrow.at) ?? (line.arrowAt !== undefined ? [line.arrowAt] : [])),
    ].sort((x, y) => x - y)
    if (tips.length !== 2 || tips[1]! - tips[0]! < 0.001) {
      warnings.push(`Số đo "${label.text}" cần đúng hai mũi tên phân biệt để tính tỷ lệ; bỏ qua.`)
      continue
    }
    const pixels = Math.hypot(b[0] - a[0], b[1] - a[1]) * (tips[1]! - tips[0]!)
    rows.push({ text: label.text, scale: pixels / parsed.value, pixels, value: parsed.value })
  }
  if (!rows.length) return null
  const m = median(rows.map(r => r.scale))
  for (const r of rows) {
    const deltaPx = Math.abs(r.pixels - r.value * m)
    if (Math.abs(r.scale / m - 1) <= 0.1) continue
    // A few pixels at the arrowheads represent a large percentage for small dimensions. Do not modify the
    // user's data or pretend to have corrected the geometry: use the printed value as the tentative nominal size.
    // 1 mm of reading error, in pixels of this drawing: a fixed 4 px would mean something different on a phone photo.
    if (rows.length >= 3 && deltaPx <= m) evidence.push(`Số đo ${r.text}: nét đọc lệch ${deltaPx.toFixed(1)} px so với tỷ lệ chung; tạm ưu tiên số ghi ${r.value} mm, không yêu cầu chỉnh nét.`)
    else soft.push({ text: r.text, message: `Số đo "${r.text}" lệch ${((r.scale / m - 1) * 100).toFixed(0)}% so với tỷ lệ chung (${deltaPx.toFixed(1)} px); liên kết hoặc nét có thể sai.`, detail: `${deltaPx.toFixed(1)} px so với tỷ lệ chung` })
  }
  return m
}

/** Sorted lattice coordinates from raw readings: values within `tol` mm are one coordinate; spans snap to printed sizes. */
function lattice(values: number[], printed: readonly number[], tol: number, name: string, changes: string[]): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  const groups: number[][] = []
  for (const v of sorted) { const g = groups[groups.length - 1]; if (g && v - g[g.length - 1]! <= tol) g.push(v); else groups.push([v]) }
  const raw = groups.map(g => g.reduce((a, b) => a + b, 0) / g.length)
  const out = [0]
  for (let i = 1; i < raw.length; i++) {
    // A coordinate is either a printed size measured from the origin (an overall size) or the previous coordinate
    // plus a printed size (a step); take the closest one within tolerance, otherwise keep the reading to 0.1 mm.
    const reading = raw[i]! - raw[0]!, prev = out[i - 1]!
    let best: number | undefined, bd = Infinity
    for (const p of printed) for (const cand of [p, prev + p]) { const d = Math.abs(cand - reading); if (d <= tol && d < bd) { bd = d; best = cand } }
    // No printed size matches: drawings in this course use whole millimetres, so a reading within 0.4 mm of one is
    // taken as that whole number; anything else (e.g. 12.5) is kept to 0.1 mm. Both are listed as assumptions.
    const whole = Math.round(reading)
    const value = best ?? (Math.abs(whole - reading) <= 0.4 ? whole : r1(reading))
    if (Math.abs(value - reading) >= 0.05) changes.push(`${name} ${r1(reading)} → ${value}${best === undefined ? ' (làm tròn, không có số ghi)' : ''}`)
    out.push(value)
  }
  return out
}

/** Block of cells [i0..i1] x [j0..j1] x [k0..k1] set to `value`. */
function setBlock(s: CellSolid, b: readonly number[], value: boolean): CellSolid {
  const occ = [...s.occ]
  for (let i = b[0]!; i <= b[1]!; i++) for (let j = b[2]!; j <= b[3]!; j++) for (let k = b[4]!; k <= b[5]!; k++) occ[cellIndex(s, i, j, k)] = value
  return { ...s, occ }
}

/**
 * Recognises a part made only of axis-parallel boxes from its isometric drawing. The drawn lines are first brought
 * onto the three standard 30°/30°/90° axes (that is the normalisation), their corners are given 3D positions,
 * and the cells of the bounding box that must be empty are found by matching the visible edges of the candidate
 * solid with the drawn ones. A curve, a slanted face or any line off the axes is refused, not guessed.
 */
export function inferIso(input: Analysis, w: number, h: number): IsoInferred {
  const evidence: string[] = [], warnings: string[] = [], assumptions: string[] = []
  const analysis = autoLinkLabels(input, w, h).analysis
  const result = (over: Partial<IsoInferred> = {}): IsoInferred => ({ solid: null, prism: null, scale: null, evidence, assumptions, warnings, missing: 0, extra: 0, ...over })
  const soft: SoftWarning[] = []
  const flush = () => { for (const item of soft) warnings.push(item.message); soft.length = 0 }
  const fail = (why: string, scale: number | null = null) => { flush(); warnings.push(why); return result({ scale }) }

  const scale = readScale(analysis, w, h, warnings, evidence, soft)
  if (!scale) return fail('Chưa đọc được tỷ lệ: cần ít nhất một số đo dài gắn với đường kích thước song song một trục.')
  assumptions.push('Đơn vị là mm; hình trục đo vuông góc đều, hệ số biến dạng 1 trên cả ba trục.')
  evidence.push(`Tỷ lệ ${scale.toFixed(2)} px/mm, trung vị của các số đo trên đường kích thước.`)
  const dimensionLinks = linkIsoDimensions(analysis, w, h)
  if (dimensionLinks.links.length) evidence.push(`Nhận diện ${dimensionLinks.links.length} số đo có hai đường gióng gắn với các đỉnh vật thể: ${dimensionLinks.links.map(link => `${link.value} mm (${link.axis})`).join(', ')}. Các số đo này được dùng làm thông số khi khớp mô hình.`)
  for (const item of dimensionLinks.unresolved) {
    const text = analysis.labels[item.labelIndex]?.text ?? '?'
    soft.push({ text, message: `Chưa xác định chắc đường gióng của số đo ${text}: ${item.reason}`, detail: 'đường gióng chưa rõ' })
  }

  const circle = detectTopCircle(analysis, w, h, scale)
  if (circle) {
    evidence.push(`Nhận dạng cung tròn trên mặt ngang: đường kính đo được ${circle.diameter.toFixed(1)} mm, từ ${circle.entityIndices.length} đoạn; sai lệch khớp ${circle.residual.toFixed(1)} px.`)
  }
  // First try the prism family: it handles slanted faces and the round hole, and is accepted only if its isometric
  // projection reproduces the drawn edges. Otherwise fall back to the box-only reconstruction below.
  const fitted = inferIsoPrism(analysis, w, h, scale, dimensionLinks, circle)
  if (fitted) {
    const p = fitted.params
    evidence.push(...fitted.evidence)
    evidence.push(`Thông số suy ra: mặt trên ${p.topW}, vai cao ${p.shoulder}${p.notchW ? `, bậc đáy ${p.notchW} × ${p.notchH}` : ''}${p.slotW ? `, rãnh trên ${p.slotW} sâu ${p.slotD}` : ''}${p.grooveR ? `, rãnh tròn R${p.grooveR}` : ''}${p.endLen ? `, ô đầu ${p.endLen} × ${p.pocketW}${p.pocketThrough ? ' suốt chiều cao' : ''}` : ''}.`)
    assumptions.push(...fitted.assumptions)
    // Every printed length should be a size of the fitted part. One that is, and that the drawing agrees with, settles
    // a doubt about its pixel length or its extension lines; one that is not is reported, since it may be misread.
    const sizes = [p.topW, p.shoulder, p.notchW, p.notchH, p.slotW, p.slotD, p.endLen, p.pocketW, fitted.prism.depth, ...fitted.prism.profile.flatMap(q => q), ...fitted.prism.holes.map(k => k.d)].filter(v => v > 0)
    const used = (v: number) => sizes.some(q => Math.abs(q - v) < 1e-6)
    const labelsLeft = new Set<string>()
    for (const label of analysis.labels) {
      const parsed = parseDimensionText(label.text)
      if (!parsed || parsed.kind !== 'linear') continue
      if (!used(parsed.value)) { warnings.push(`Số đo ${label.text} không là kích thước nào của mô hình đã dựng; có thể bị đọc sai hoặc gắn nhầm.`); labelsLeft.add(label.text) }
    }
    for (const label of analysis.labels) {
      const radius = /^\s*R\s*(\d+(?:[.,]\d+)?)\s*$/i.exec(label.text)
      if (radius && Number(radius[1]!.replace(',', '.')) !== p.grooveR) warnings.push(`Số đo ${label.text} (bán kính) không được mô hình dùng; có thể bị đọc sai hoặc gắn nhầm.`)
    }
    for (const item of soft) {
      const value = parseDimensionText(item.text)?.value
      if (value !== undefined && used(value) && !labelsLeft.has(item.text)) evidence.push(`Số đo ${item.text}: ${item.detail}, nhưng mô hình dùng đúng ${item.text} mm và khớp hình nên coi là đã xác nhận.`)
      else warnings.push(item.message)
    }
    soft.length = 0
    return result({ prism: fitted.prism, scale, missing: (1 - fitted.inputCoverage), extra: (1 - fitted.modelCoverage) })
  }
  // The family did not fit. Say so, and name what was tried, so the user knows which number or line to check.
  const radiusLabels = analysis.labels.filter(l => /^\s*R\s*\d/i.test(l.text)).map(l => l.text.trim())
  if (radiusLabels.length) warnings.push(`Đã thử khớp mô hình lăng trụ có rãnh tròn ${radiusLabels.join(', ')} nhưng không tái hiện được nét trên ảnh (cần ≥ 97%). Kiểm tra số bán kính, các số đo dài và các nét quanh cung.`)
  else if (circle) warnings.push(`Đã thử khớp mô hình lăng trụ có lỗ Ø${Math.round(circle.diameter)} nhưng không tái hiện được nét trên ảnh (cần ≥ 97%). Kiểm tra các số đo dài và các nét quanh lỗ.`)
  flush()
  if (circle) assumptions.push('Cung được hiểu là đường tròn nằm trên mặt ngang; chưa xác định đây là lỗ hay trụ đặc, chiều sâu và phần bị che.')
  // Arc chords are not straight edges and must not be counted as sloped faces or fed to the edge walker.
  const arcIndices = new Set(circle?.entityIndices ?? [])
  const geometry = analysis.entities.flatMap((e, index) => e.type === 'line' && isGeometry(e.style) && e.style !== 'hidden' && !arcIndices.has(index) ? [{ entity: e, index }] : [])
  if (analysis.entities.some(e => e.style === 'hidden')) warnings.push('Có nét khuất trong ảnh; hiện chưa dùng để suy luận, chỉ nét liền được đối chiếu.')
  if (analysis.entities.some(e => e.type === 'ellipse')) return fail('Ảnh có cung hoặc hình tròn (mặt cong, lỗ); giai đoạn này chỉ dựng khối hộp ghép nên chưa dựng được.', scale)
  const segments = geometry.map(({ entity: e }) => ({ a: [e.start.x * w, e.start.y * h] as P2, b: [e.end.x * w, e.end.y * h] as P2 }))
  if (segments.length < 9) return fail('Quá ít nét liền để dựng một khối.', scale)

  const snap = 0.008 * Math.max(w, h)
  const lifted = liftVertices(segments, snap, 3 * snap, ANGLE_TOL)
  if (circle) warnings.push('Đã tách các đoạn thuộc cung tròn để nhận dạng, nhưng bộ dựng chưa tích hợp mặt trụ; chưa thể tạo mô hình chỉ từ phần nét thẳng.')
  if (lifted.skipped.length) return fail(`Có ${lifted.skipped.length} đoạn nét không song song các trục (chỉ số JSON: ${lifted.skipped.map(i => geometry[i]!.index).join(', ')}). Chúng có thể là cạnh mặt nghiêng; bộ dựng chưa hỗ trợ mặt nghiêng. Không đổi kiểu nét đúng chỉ để bỏ qua cảnh báo.`, scale)
  if (circle) return fail('Chưa dựng được mặt trụ cùng phần vật thể xung quanh; không vẽ ba hình chiếu khi chưa kiểm tra được.', scale)
  if (lifted.conflicts.length) return fail(`${lifted.conflicts.length} nét làm vòng không khép kín (sai tới ${r1(Math.max(...lifted.conflicts.map(c => c.error)) / scale)} mm); có nét bị đọc lệch.`, scale)
  if (lifted.points.size < lifted.vertices.length) warnings.push(`${lifted.vertices.length - lifted.points.size} đỉnh không nối được với phần còn lại nên bị bỏ qua.`)
  evidence.push(`${lifted.points.size} đỉnh, ${segments.length} nét liền đã đưa về ba trục chuẩn 30°/30°/90°.`)

  // Positions in mm, with the smallest corner at the origin.
  const pts = new Map<number, [number, number, number]>()
  const mins = [0, 1, 2].map(a => Math.min(...[...lifted.points.values()].map(p => p[a]!)))
  for (const [i, p] of lifted.points) pts.set(i, [(p[0] - mins[0]!) / scale, (p[1] - mins[1]!) / scale, (p[2] - mins[2]!) / scale])

  const printed = printedValues(analysis), changes: string[] = []
  const tol = 1.5
  const axes = [0, 1, 2].map(a => lattice([...pts.values()].map(p => p[a]!), printed, tol, ['dài x', 'sâu y', 'cao z'][a]!, changes))
  if (changes.length) assumptions.push(`Kích thước lấy đúng theo số ghi trên bản vẽ (sai lệch đọc ảnh tối đa ${tol} mm): ${changes.join('; ')}.`)
  const cellCount = (axes[0]!.length - 1) * (axes[1]!.length - 1) * (axes[2]!.length - 1)
  if (cellCount < 1 || cellCount > 125) return fail(`Lưới có ${cellCount} ô, quá nhiều để dựng chắc chắn; bản vẽ có thể có nét thừa hoặc đọc lệch.`, scale)

  // Each drawn edge becomes the lattice segments it covers; a corner that is not on the lattice is a failure.
  const nearest = (a: number, v: number) => { let best = 0; for (let i = 1; i < axes[a]!.length; i++) if (Math.abs(axes[a]![i]! - v) < Math.abs(axes[a]![best]! - v)) best = i; return best }
  const drawn = new Set<string>()
  for (const [u, v] of lifted.edges) {
    const pu = pts.get(u), pv = pts.get(v)
    if (!pu || !pv) continue
    const iu = pu.map((c, a) => nearest(a, c)), iv = pv.map((c, a) => nearest(a, c))
    const off = [0, 1, 2].filter(a => iu[a] !== iv[a])
    if (off.length !== 1) continue
    const a = off[0]!
    for (let i = Math.min(iu[a]!, iv[a]!); i < Math.max(iu[a]!, iv[a]!); i++) {
      const at = [...iu]; at[a] = i
      drawn.add(`${'xyz'[a]}:${at.join(',')}`)
    }
  }
  const [xs, ys, zs] = axes as [number[], number[], number[]]
  const lengthOf = (key: string) => { const [n, idx] = key.split(':') as [string, string], a = 'xyz'.indexOf(n), i = Number(idx.split(',')[a]); return axes[a]![i + 1]! - axes[a]![i]! }
  const mismatch = (s: CellSolid) => {
    const model = new Set(isoVisibleSegments(s).map(e => e.key))
    let missing = 0, extra = 0
    for (const k of drawn) if (!model.has(k)) missing += lengthOf(k)
    for (const k of model) if (!drawn.has(k)) extra += lengthOf(k)
    return { missing, extra, total: missing + extra }
  }

  // Start from the full bounding box and remove or restore whole blocks of cells while the match improves.
  let best = fullSolid(xs, ys, zs), score = mismatch(best)
  const [nx, ny, nz] = cellCounts(best)
  const blocks: number[][] = []
  for (let i0 = 0; i0 < nx; i0++) for (let i1 = i0; i1 < nx; i1++) for (let j0 = 0; j0 < ny; j0++) for (let j1 = j0; j1 < ny; j1++) for (let k0 = 0; k0 < nz; k0++) for (let k1 = k0; k1 < nz; k1++) blocks.push([i0, i1, j0, j1, k0, k1])
  for (let round = 0; round < 12 && score.total > 1e-6; round++) {
    let pick: { s: CellSolid; sc: ReturnType<typeof mismatch> } | undefined
    for (const b of blocks) for (const value of [false, true]) {
      const candidate = setBlock(best, b, value)
      if (candidate.occ.every((v, i) => v === best.occ[i])) continue
      if (!candidate.occ.some(Boolean)) continue
      const sc = mismatch(candidate)
      if (sc.total < (pick?.sc.total ?? score.total) - 1e-6) pick = { s: candidate, sc }
    }
    if (!pick) break
    best = pick.s; score = pick.sc
  }

  const drawnLength = [...drawn].reduce((t, k) => t + lengthOf(k), 0)
  const removed = best.occ.filter(v => !v).length
  const { X, Y, Z } = extent(best)
  evidence.push(`Hình bao: dài ${r1(X)} × sâu ${r1(Y)} × cao ${r1(Z)} mm; lưới ${nx}×${ny}×${nz} ô, ${removed} ô bị khoét.`)
  if (score.total > 0.08 * drawnLength) {
    return fail(`Không dựng được khối khớp với nét đã vẽ: lệch ${r1(score.total)} mm trên ${r1(drawnLength)} mm nét (thiếu ${r1(score.missing)}, thừa ${r1(score.extra)}). Có thể bản vẽ có mặt nghiêng/cong hoặc nét bị đọc sai.`, scale)
  }
  assumptions.push('Phần vật liệu bị che hoàn toàn trong hình trục đo được coi là đặc (hình không cho biết gì về nó).')
  return result({ solid: best, scale, missing: score.missing, extra: score.extra })
}
