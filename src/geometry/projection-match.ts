export type Point2 = readonly [number, number]
export interface Segment2 { a: Point2; b: Point2 }
export interface CoverageResult {
  inputCoverage: number
  modelCoverage: number
  missingInput: number[]
  extraModel: number[]
}

function length(s: Segment2): number { return Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) }
function distance(p: Point2, s: Segment2): number {
  const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], d = dx * dx + dy * dy
  const t = d === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / d))
  return Math.hypot(p[0] - s.a[0] - t * dx, p[1] - s.a[1] - t * dy)
}

/** Length-weighted coverage; zero-length segments provide no evidence. */
function coverage(input: readonly Segment2[], reference: readonly Segment2[], tolerance: number, step: number) {
  let total = 0, covered = 0
  const missed: number[] = []
  input.forEach((s, index) => {
    const len = length(s)
    if (len <= 1e-9) return
    const n = Math.max(1, Math.ceil(len / step)), weight = len / n
    let hits = 0
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      const p: Point2 = [s.a[0] + t * (s.b[0] - s.a[0]), s.a[1] + t * (s.b[1] - s.a[1])]
      if (reference.some(r => distance(p, r) <= tolerance)) hits++
    }
    total += len; covered += hits * weight
    if (hits < n * 0.5) missed.push(index)
  })
  return { ratio: total ? covered / total : 0, missed }
}

/** Compare both ways: a missing stroke and an invented stroke are different failures. Units must match. */
export function compareProjectedSegments(input: readonly Segment2[], model: readonly Segment2[], tolerance: number, step: number): CoverageResult {
  if (!Number.isFinite(tolerance) || tolerance < 0 || !Number.isFinite(step) || step <= 0) throw new RangeError('Sai dung sai hoặc bước lấy mẫu.')
  const a = coverage(input, model, tolerance, step), b = coverage(model, input, tolerance, step)
  return { inputCoverage: a.ratio, modelCoverage: b.ratio, missingInput: a.missed, extraModel: b.missed }
}
