import { analysisSchema, projectSchema, type Project } from './schema'
import { alignLine, dimensionLabel, lineAppearance } from './drafting'
import { grayFromRGBA, snapToPixels } from './snap'
import { autoLinkLabels, calibrate } from './calibrate'
import { inferPrism } from './infer'
import { backProject } from './backproject'
import { renderSection, renderThreeViews } from '../geometry/render'
import { defaultSectionAt, halfAxis, sectionRange, type SectionPlane } from '../geometry/section'
import type { Prism } from '../geometry/prism'
import { isoStandalonePrompt, standalonePrompt } from './prompt'
import { inferIso } from './iso-infer'
import { renderCellViews, renderIsometric, renderPrismIsometric } from '../geometry/render'

export type ToolKind = 'ortho' | 'iso'

/**
 * Whether the page offers to read the image itself through the local API (`/api/analyze`, `/api/models`). Off: the
 * image is read outside the app (copy the prompt, give it to ChatGPT with the image, paste the JSON back). The
 * server and the code behind these controls are kept, so setting this to true brings them back.
 */
const AI_BUILTIN = false

export function mountImageUI(container: HTMLElement, kind: ToolKind = 'ortho') {
  const iso = kind === 'iso'
  container.innerHTML = `
  <section class="step" aria-labelledby="step-1">
    <h2 id="step-1"><span class="num" aria-hidden="true">1</span>Chọn ảnh đề bài</h2>
    <div class="pick-grid">
      <div class="pick">
        <label class="file-pick">Ảnh bản vẽ <input id="image-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>
        <p class="hint">PNG, JPEG, WebP hoặc GIF, tối đa 5 MB. ${iso ? 'Ảnh có một hình chiếu trục đo vuông góc đều và kích thước ghi bằng mm.' : 'Ảnh có hai hình chiếu và kích thước ghi bằng mm.'}</p>
        <div class="actions" ${AI_BUILTIN ? '' : 'hidden'}><button id="analyze" type="button">Phân tích ảnh bằng AI</button></div>
        <p class="hint" ${AI_BUILTIN ? '' : 'hidden'}>Bấm phân tích sẽ gửi ảnh tới AI và có thể phát sinh phí. Kết quả nhận diện có thể sai, hãy đối chiếu với ảnh gốc.</p>
        ${AI_BUILTIN ? '' : '<p class="hint">Đọc ảnh bằng ChatGPT: mở phần "Đọc ảnh bằng ChatGPT" bên dưới, sao chép prompt, dán cùng ảnh vào ChatGPT rồi dán JSON trả về. Kết quả có thể sai, hãy đối chiếu với ảnh gốc.</p>'}
        <div class="actions file-actions"><label class="file-pick">Mở JSON đã lưu <input id="load-project" type="file" accept="application/json,.json"></label><button id="save-project" type="button" class="secondary">Lưu JSON</button></div>
      </div>
      <figure class="preview"><img id="source-image" alt="Ảnh bản vẽ gốc"><figcaption>Ảnh gốc</figcaption></figure>
    </div>
    <details class="options"><summary>${AI_BUILTIN ? 'Tùy chọn AI' : 'Tùy chọn cho prompt'}</summary>
      <div class="model-picker" ${AI_BUILTIN ? '' : 'hidden'}><label for="model-filter">Model AI</label> <input id="model-filter" type="search" placeholder="Lọc model…" autocomplete="off" aria-label="Lọc danh sách model"> <select id="model-select" aria-label="Chọn model AI"><option value="">Đang tải danh sách…</option></select> <span id="model-note" role="status"></span></div>
      <p><button id="symmetric-toggle" type="button" aria-pressed="true">Vật thể đối xứng trái–phải: Có</button> <span class="hint">Khi bật, AI được báo hai bên trái/phải như nhau để bớt lệch số đo. Tắt nếu bản vẽ không đối xứng.</span></p>
      <label for="image-prompt">Mô tả thêm (không bắt buộc)</label><textarea id="image-prompt" rows="3" maxlength="2000" placeholder="${iso ? 'Ví dụ: Ảnh là hình chiếu trục đo, có cung tròn R15 ở mặt trên.' : 'Ví dụ: Ảnh có hai hình chiếu, hãy tách từng hình và xác định tên.'}"></textarea>
    </details>
    <details class="other-ai" ${AI_BUILTIN ? '' : 'open'}><summary>${AI_BUILTIN ? 'Dùng AI khác (ChatGPT…)' : 'Đọc ảnh bằng ChatGPT'}</summary>
      <p class="hint">Sao chép prompt, dán vào ChatGPT cùng ảnh bản vẽ. Prompt gồm cả mô tả thêm${iso ? '' : ' và tùy chọn đối xứng'} ở phần Tùy chọn. Sau đó dán JSON ChatGPT trả về vào ô bên dưới để nạp vào trang.</p>
      <div class="actions"><button id="copy-prompt" type="button" class="secondary">Sao chép prompt</button><span id="copy-note" role="status"></span></div>
      <textarea id="prompt-preview" rows="5" readonly spellcheck="false" aria-label="Prompt để sao chép"></textarea>
      <label for="paste-json">JSON ChatGPT trả về</label><textarea id="paste-json" rows="5" spellcheck="false" placeholder="Dán JSON ở đây"></textarea>
      <div class="actions"><button id="load-pasted" type="button">Nạp JSON đã dán</button></div>
    </details>
  <details class="advanced"><summary>Kiểm tra và chỉnh nhận diện</summary>
    <p class="hint">Xem bản vẽ AI nhận diện, sửa chỗ sai (kiểu nét, mũi tên, số đo) trước khi giải bài ở bước 2.</p>
    <div class="actions">${iso ? '' : '<button id="calibrate" type="button">Đổi sang mm</button>'}<button id="snap-lines" type="button" class="secondary">Căn nét theo ảnh</button><button id="undo-snap" type="button" class="secondary" disabled>Hoàn tác căn nét</button><button id="save-svg" type="button" class="secondary">Xuất SVG bản nhận diện</button></div>
    <section id="calibration" class="calibration" hidden aria-live="polite"></section>
    <h3>Bản vẽ nhận diện</h3>
    <div class="image-results"><div><svg id="drawing" xmlns="http://www.w3.org/2000/svg" aria-label="Nét vẽ được nhận diện"></svg></div></div>
    <p><label><input id="align-lines" type="checkbox" checked> Căn nét gần ngang/dọc (sai lệch tối đa 2°; chỉ thay đổi hiển thị)</label></p>
    <div class="style-editor"><h3>Kiểu nét</h3>
      <p class="hint">Nét AI chưa phân loại được hiện <strong class="unknown-swatch">màu cam</strong>. Bật chỉnh kiểu nét, chạm vào một nét rồi chọn kiểu; bản vẽ đổi ngay.</p>
      <div class="actions" role="group" aria-label="Chỉnh kiểu nét"><button id="edit-styles" type="button" class="secondary" aria-pressed="false">Chỉnh kiểu nét: Tắt</button>
        <button id="style-visible" type="button" class="secondary" disabled>Nét liền</button><button id="style-hidden" type="button" class="secondary" disabled>Nét khuất</button><button id="style-center" type="button" class="secondary" disabled>Đường tâm</button></div>
      <div class="actions" role="group" aria-label="Đặt cùng lúc"><button id="unknown-to-visible" type="button" class="secondary" disabled>Mọi nét chưa rõ → nét liền</button><button id="unknown-to-hidden" type="button" class="secondary" disabled>Mọi nét chưa rõ → nét khuất</button><span id="unknown-count" role="status"></span></div>
    </div>
    <div class="style-editor"><h3>Mũi tên và số đo</h3>
      <p class="hint">Bật chỉnh mũi tên để thao tác trên đường kích thước; áp dụng JSON đang sửa trước khi chỉnh.</p>
      <div class="actions"><button id="edit-arrows" type="button" class="secondary" aria-pressed="false">Chỉnh mũi tên: Tắt</button></div>
      <div class="actions" role="group" aria-label="Công cụ mũi tên"><button id="tool-select" type="button" aria-pressed="true">Chọn đường</button><button id="tool-endpoints" type="button" class="secondary" aria-pressed="false">Đổi mũi tên hai đầu</button><button id="tool-mid" type="button" class="secondary" aria-pressed="false">Thêm / xóa mũi tên giữa</button><button id="reverse-arrows" type="button" class="secondary" aria-pressed="false" disabled>Hướng mũi tên: Bình thường</button></div>
      <p class="hint">Chọn công cụ rồi chạm vào đường. Với mũi tên giữa, chạm vị trí mới để thêm hoặc gần mũi tên có sẵn để xóa.</p>
      <div class="actions"><label for="dimension-label">Gắn số đo cho đường đã chọn</label> <select id="dimension-label" disabled><option value="">Không liên kết</option></select> <button id="flip-label" type="button" class="secondary" aria-pressed="false" disabled>Phía chữ: Mặc định</button> <button id="mirror-label" type="button" class="secondary" aria-pressed="false" disabled>Lật gương chữ: Tắt</button></div>
      <p class="hint">Đây là căn chữ xấp xỉ; chưa kiểm tra tuân thủ TCVN/ISO.</p>
    </div>
    <h3>Các hình chiếu nhận diện</h3><p class="hint">Vùng cắt và tên do AI dự đoán; hãy đối chiếu ảnh gốc.</p><div id="detected-views" class="detected-views"></div>
    <h3>Dữ liệu JSON</h3><p class="hint">Có thể sửa JSON rồi bấm Áp dụng. Tọa độ tương đối trên ảnh từ 0 đến 1, không phải kích thước thực.</p><textarea id="image-json" rows="10" spellcheck="false" aria-label="Dữ liệu nhận diện JSON"></textarea><div class="actions"><button id="apply-json" type="button">Áp dụng JSON</button></div><ul id="image-warnings"></ul>
  </details>
  </section>

  <section class="step" aria-labelledby="step-2">
    <h2 id="step-2"><span class="num" aria-hidden="true">2</span>Giải bài</h2>
    <div class="actions"><button id="build-solid" type="button">${iso ? 'Chuẩn hóa trục đo, dựng vật thể và vẽ ba hình chiếu' : 'Dựng vật thể, vẽ hình chiếu và hình cắt'}</button></div>
    <p id="image-status" class="status-line" role="status">Chưa chọn ảnh.</p>
    <section id="solid-result" class="result" hidden aria-live="polite"></section>
  </section>`
  const $ = <T extends Element>(selector: string) => container.querySelector<T>(selector)!
  if (iso) $('#symmetric-toggle').closest('p')!.hidden = true
  const status = $('#image-status')
  const textarea = $<HTMLTextAreaElement>('#image-json')
  let image = ''
  let project: Project | undefined
  let generation = 0
  let selectedDimension: number | undefined
  let selectedLine: number | undefined
  let styleOwner: Project | undefined
  let selectedMidArrow: number | undefined
  let arrowTool: 'select' | 'endpoints' | 'mid' = 'select'
  function setToggle(id: string, value: boolean, on: string, off: string) {
    const button = $<HTMLButtonElement>(id)
    button.setAttribute('aria-pressed', String(value)); button.textContent = value ? on : off; button.classList.toggle('secondary', !value)
  }
  const pressed = (id: string) => $<HTMLButtonElement>(id).getAttribute('aria-pressed') === 'true'
  const render = () => {
    if (!project) return
    $<HTMLImageElement>('#source-image').src = project.image
    textarea.value = JSON.stringify(project.analysis, null, 2)
    const svg = $<SVGSVGElement>('#drawing')
    svg.replaceChildren()
    if (project !== styleOwner) { selectedLine = undefined; styleOwner = project }
    const unknownCount = project.analysis.entities.filter(e => e.style === 'unknown').length
    $('#unknown-count').textContent = unknownCount ? `${unknownCount} nét chưa rõ` : 'Không có nét chưa rõ'
    $<HTMLButtonElement>('#unknown-to-visible').disabled = $<HTMLButtonElement>('#unknown-to-hidden').disabled = unknownCount === 0
    const picked = selectedLine === undefined ? undefined : project.analysis.entities[selectedLine]
    for (const name of ['visible', 'hidden', 'center'] as const) {
      const b = $<HTMLButtonElement>(`#style-${name}`)
      b.disabled = !picked
      b.setAttribute('aria-pressed', String(picked?.style === name)); b.classList.toggle('secondary', picked?.style !== name)
    }
    const img = new Image()
    img.onload = () => {
      if (!project || img.src !== project.image) return
      svg.setAttribute('viewBox', `0 0 ${img.naturalWidth} ${img.naturalHeight}`)
      svg.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`
      const w = img.naturalWidth, h = img.naturalHeight
      const detected = $<HTMLElement>('#detected-views')
      detected.replaceChildren()
      const names = { front: 'Hình chiếu đứng', top: 'Hình chiếu bằng', side: 'Hình chiếu cạnh', axonometric: 'Hình chiếu trục đo', unknown: 'Chưa xác định' }
      for (const [i, view] of (project.analysis.views ?? []).entries()) {
        const card = document.createElement('article'); card.className = 'view-crop'
        const title = document.createElement('h4'); title.textContent = `${i + 1}. ${names[view.type]}`
        const canvas = document.createElement('canvas')
        const b = view.bbox; const x = b.left * w, y = b.top * h, cw = (b.right - b.left) * w, ch = (b.bottom - b.top) * h
        canvas.width = Math.max(1, Math.ceil(cw)); canvas.height = Math.max(1, Math.ceil(ch))
        canvas.getContext('2d')?.drawImage(img, x, y, cw, ch, 0, 0, canvas.width, canvas.height)
        const note = document.createElement('p'); note.textContent = view.note
        card.append(title, canvas, note); detected.append(card)
      }
      if (!project.analysis.views?.length) detected.textContent = 'File này chưa có dữ liệu phân vùng; cần phân tích ảnh lại để nhận diện từng hình.'
      const ns = 'http://www.w3.org/2000/svg'
      const defs = document.createElementNS(ns, 'defs')
      const marker = document.createElementNS(ns, 'marker')
      marker.setAttribute('id', 'dimension-arrow'); marker.setAttribute('viewBox', '-10 0 10 6'); marker.setAttribute('refX', '0'); marker.setAttribute('refY', '3'); marker.setAttribute('markerWidth', '10'); marker.setAttribute('markerHeight', '6'); marker.setAttribute('orient', 'auto-start-reverse'); marker.setAttribute('markerUnits', 'strokeWidth')
      const triangle = document.createElementNS(ns, 'path'); triangle.setAttribute('d', 'M 0 3 L -10 0 L -10 6 Z'); triangle.setAttribute('fill', '#111'); marker.append(triangle); defs.append(marker)
      const reverse = marker.cloneNode(true) as SVGMarkerElement; reverse.setAttribute('id', 'dimension-arrow-reverse'); reverse.setAttribute('viewBox', '0 0 10 6'); reverse.querySelector('path')!.setAttribute('d', 'M 0 3 L 10 0 L 10 6 Z'); defs.append(reverse); svg.append(defs)
      for (const [index, original] of project.analysis.entities.entries()) {
        const entity = $<HTMLInputElement>('#align-lines').checked ? alignLine(original, w, h) : original
        const el = document.createElementNS('http://www.w3.org/2000/svg', entity.type === 'line' ? 'line' : 'ellipse')
        if (entity.type === 'line') {
          el.setAttribute('x1', String(entity.start.x * w)); el.setAttribute('y1', String(entity.start.y * h))
          el.setAttribute('x2', String(entity.end.x * w)); el.setAttribute('y2', String(entity.end.y * h))
        } else {
          el.setAttribute('cx', String((entity.start.x + entity.end.x) * w / 2)); el.setAttribute('cy', String((entity.start.y + entity.end.y) * h / 2))
          el.setAttribute('rx', String(Math.abs(entity.end.x - entity.start.x) * w / 2)); el.setAttribute('ry', String(Math.abs(entity.end.y - entity.start.y) * h / 2))
        }
        const appearance = lineAppearance(entity.style, Math.max(w, h))
        el.setAttribute('fill', 'none'); el.setAttribute('stroke', '#111'); el.setAttribute('stroke-width', String(appearance.width))
        el.setAttribute('stroke-linecap', 'butt')
        if (appearance.dash) el.setAttribute('stroke-dasharray', appearance.dash)
        if (entity.type === 'line' && entity.style === 'dimension') {
          const markerId = entity.reverseArrows ? 'dimension-arrow-reverse' : 'dimension-arrow'
          if (entity.arrows === 'start' || entity.arrows === 'both') el.setAttribute('marker-start', `url(#${markerId})`)
          if (entity.arrows === 'end' || entity.arrows === 'both') el.setAttribute('marker-end', `url(#${markerId})`)
          const midArrows = entity.midArrows ?? (entity.arrowAt !== undefined ? [{ at: entity.arrowAt, reverse: entity.reverseArrows ?? false }] : [])
          for (const mid of midArrows) {
            const arrow = document.createElementNS(ns, 'line')
            const t = mid.at, epsilon = 0.00001
            arrow.setAttribute('x1', String((entity.start.x + (entity.end.x - entity.start.x) * (t - epsilon)) * w)); arrow.setAttribute('y1', String((entity.start.y + (entity.end.y - entity.start.y) * (t - epsilon)) * h))
            arrow.setAttribute('x2', String((entity.start.x + (entity.end.x - entity.start.x) * t) * w)); arrow.setAttribute('y2', String((entity.start.y + (entity.end.y - entity.start.y) * t) * h))
            arrow.setAttribute('stroke', '#111'); arrow.setAttribute('stroke-width', String(appearance.width)); arrow.setAttribute('marker-end', `url(#${mid.reverse ? 'dimension-arrow-reverse' : 'dimension-arrow'})`); svg.append(arrow)
          }
          if (pressed('#edit-arrows')) {
            const hit = el.cloneNode(false) as SVGElement
            hit.removeAttribute('marker-start'); hit.removeAttribute('marker-end'); hit.setAttribute('stroke', 'transparent'); hit.setAttribute('stroke-width', String(Math.max(w, h) / 35)); hit.setAttribute('pointer-events', 'stroke'); hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button'); hit.setAttribute('aria-label', `Đường kích thước ${index + 1}, mũi tên ${entity.arrows ?? 'none'}`); hit.style.cursor = 'pointer'
            const change = (event?: MouseEvent) => {
              if (!project) return
              const current = project.analysis.entities[index]
              if (!current) return
              selectedDimension = index
              const labelSelect = $<HTMLSelectElement>('#dimension-label')
              labelSelect.disabled = false
              labelSelect.replaceChildren(new Option('Không liên kết', ''), ...project.analysis.labels.map((label, i) => new Option(label.text, String(i))))
              const linked = project.analysis.labels.findIndex(label => label.dimensionIndex === index)
              labelSelect.value = linked < 0 ? '' : String(linked)
              const flipLabel = $<HTMLButtonElement>('#flip-label')
              flipLabel.disabled = linked < 0
              setToggle('#flip-label', linked >= 0 ? project.analysis.labels[linked]?.flipSide ?? false : false, 'Phía chữ: Đã đảo', 'Phía chữ: Mặc định')
              $<HTMLButtonElement>('#mirror-label').disabled = linked < 0
              setToggle('#mirror-label', linked >= 0 ? project.analysis.labels[linked]?.mirrorText ?? false : false, 'Lật gương chữ: Bật', 'Lật gương chữ: Tắt')
              const reverseInput = $<HTMLButtonElement>('#reverse-arrows')
              reverseInput.disabled = false
              if (event && (event.shiftKey || arrowTool === 'mid')) {
                const matrix = svg.getScreenCTM()
                if (!matrix) return
                const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
                const x1 = entity.start.x * w, y1 = entity.start.y * h, dx = (entity.end.x - entity.start.x) * w, dy = (entity.end.y - entity.start.y) * h
                if (dx * dx + dy * dy === 0) return
                const at = Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / (dx * dx + dy * dy)))
                const arrows = current.midArrows ?? (current.arrowAt !== undefined ? [{ at: current.arrowAt, reverse: current.reverseArrows ?? false }] : [])
                delete current.arrowAt
                const threshold = 8 / Math.hypot(dx * matrix.a + dy * matrix.c, dx * matrix.b + dy * matrix.d)
                const nearest = arrows.findIndex(a => Math.abs(a.at - at) < threshold)
                if (nearest >= 0) { arrows.splice(nearest, 1); selectedMidArrow = undefined }
                else if (arrows.length < 20) { arrows.push({ at, reverse: pressed('#reverse-arrows') }); selectedMidArrow = arrows.length - 1 }
                current.midArrows = arrows
              } else {
                selectedMidArrow = undefined
                setToggle('#reverse-arrows', current.reverseArrows ?? false, 'Hướng mũi tên: Đã đảo', 'Hướng mũi tên: Bình thường')
                if (arrowTool === 'endpoints') {
                  const order = ['none', 'both', 'start', 'end'] as const
                  current.arrows = order[(order.indexOf(current.arrows ?? 'none') + 1) % order.length]!
                }
              }
              render(); status.textContent = `Đã chỉnh đường ${index + 1}. Hãy lưu JSON nếu muốn giữ lại.`
            }
            hit.addEventListener('click', change)
            hit.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); change() } })
            svg.append(el, hit); continue
          }
        }
        if (entity.style !== 'dimension') {
          // Orange = style not recognised, blue = selected. Both are screen aids and are removed on export.
          if (entity.style === 'unknown') { el.setAttribute('stroke', '#d9731a'); el.setAttribute('data-edit', '') }
          if (index === selectedLine) { el.setAttribute('stroke', '#1f6feb'); el.setAttribute('data-edit', '') }
          if (pressed('#edit-styles')) {
            const hit = el.cloneNode(false) as SVGElement
            hit.removeAttribute('stroke-dasharray'); hit.setAttribute('stroke', 'transparent'); hit.setAttribute('stroke-width', String(Math.max(w, h) / 45)); hit.setAttribute('pointer-events', 'stroke'); hit.setAttribute('data-edit', '')
            hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button'); hit.setAttribute('aria-label', `Nét ${index + 1}, kiểu ${entity.style}`); hit.style.cursor = 'pointer'
            const choose = () => { selectedLine = index; render(); status.textContent = `Đã chọn nét ${index + 1} (kiểu hiện tại: ${entity.style}). Chọn kiểu mới ở phần Kiểu nét.` }
            hit.addEventListener('click', choose)
            hit.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose() } })
            svg.append(el, hit); continue
          }
        }
        svg.append(el)
      }
      for (const label of project.analysis.labels) {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'text')
        const source = label.dimensionIndex === undefined ? undefined : project.analysis.entities[label.dimensionIndex]
        const line = source && ($<HTMLInputElement>('#align-lines').checked ? alignLine(source, w, h) : source)
        const placement = line && dimensionLabel(line, w, h, w / 35, label.flipSide)
        const x = placement?.x ?? label.position.x * w, y = placement?.y ?? label.position.y * h
        el.setAttribute('x', String(x)); el.setAttribute('y', String(y)); el.setAttribute('font-size', String(w / 35)); el.setAttribute('font-family', 'Arial, sans-serif'); el.setAttribute('fill', '#111')
        if (placement) {
          el.setAttribute('text-anchor', 'middle')
          el.setAttribute('transform', `translate(${x} ${y}) rotate(${placement.angle}) scale(${label.mirrorText ? -1 : 1} 1) translate(${-x} ${-y})`)
        }
        el.textContent = label.text; svg.append(el)
      }
    }
    img.src = project.image
    $('#image-warnings').replaceChildren(...project.analysis.warnings.map(w => { const li = document.createElement('li'); li.textContent = w; return li }))
  }
  for (const tool of ['select', 'endpoints', 'mid'] as const) {
    $<HTMLButtonElement>(`#tool-${tool}`).addEventListener('click', () => {
      arrowTool = tool
      for (const name of ['select', 'endpoints', 'mid'] as const) {
        const button = $<HTMLButtonElement>(`#tool-${name}`)
        button.setAttribute('aria-pressed', String(name === tool)); button.classList.toggle('secondary', name !== tool)
      }
      setToggle('#edit-arrows', true, 'Chỉnh mũi tên: Bật', 'Chỉnh mũi tên: Tắt')
      render()
    })
  }
  $<HTMLSelectElement>('#dimension-label').addEventListener('change', event => {
    if (!project || selectedDimension === undefined) return
    const value = (event.currentTarget as HTMLSelectElement).value
    for (const label of project.analysis.labels) if (label.dimensionIndex === selectedDimension) delete label.dimensionIndex
    const selectedLabel = value === '' ? undefined : project.analysis.labels[Number(value)]
    if (selectedLabel) selectedLabel.dimensionIndex = selectedDimension
    const flip = $<HTMLButtonElement>('#flip-label'); flip.disabled = !selectedLabel
    setToggle('#flip-label', selectedLabel?.flipSide ?? false, 'Phía chữ: Đã đảo', 'Phía chữ: Mặc định')
    $<HTMLButtonElement>('#mirror-label').disabled = !selectedLabel
    setToggle('#mirror-label', selectedLabel?.mirrorText ?? false, 'Lật gương chữ: Bật', 'Lật gương chữ: Tắt')
    render(); status.textContent = 'Đã căn số đo theo đường được chọn. Hãy lưu JSON.'
  })
  $<HTMLButtonElement>('#mirror-label').addEventListener('click', () => {
    const label = project?.analysis.labels.find(item => item.dimensionIndex === selectedDimension)
    if (!label) return
    label.mirrorText = !(label.mirrorText ?? false)
    setToggle('#mirror-label', label.mirrorText, 'Lật gương chữ: Bật', 'Lật gương chữ: Tắt')
    render(); status.textContent = 'Đã đổi lật gương chữ. Hãy lưu JSON.'
  })
  $<HTMLButtonElement>('#flip-label').addEventListener('click', () => {
    const label = project?.analysis.labels.find(item => item.dimensionIndex === selectedDimension)
    if (!label) return
    label.flipSide = !pressed('#flip-label')
    setToggle('#flip-label', label.flipSide, 'Phía chữ: Đã đảo', 'Phía chữ: Mặc định')
    render(); status.textContent = 'Đã đảo phía chữ kích thước. Hãy lưu JSON.'
  })
  $<HTMLButtonElement>('#reverse-arrows').addEventListener('click', () => {
    const entity = selectedDimension === undefined ? undefined : project?.analysis.entities[selectedDimension]
    if (!entity || entity.type !== 'line' || entity.style !== 'dimension') return
    const checked = !pressed('#reverse-arrows')
    setToggle('#reverse-arrows', checked, 'Hướng mũi tên: Đã đảo', 'Hướng mũi tên: Bình thường')
    if (selectedMidArrow !== undefined && entity.midArrows?.[selectedMidArrow]) entity.midArrows[selectedMidArrow]!.reverse = checked
    else entity.reverseArrows = checked
    render()
    status.textContent = `Đã đổi hướng mũi tên đường ${selectedDimension! + 1}. Hãy lưu JSON nếu muốn giữ lại.`
  })
  $<HTMLInputElement>('#align-lines').addEventListener('change', render)
  // --- model picker ---
  let modelList: string[] = [], defaultModel = ''
  const modelSelect = $<HTMLSelectElement>('#model-select'), modelFilter = $<HTMLInputElement>('#model-filter'), modelNote = $('#model-note')
  let savedModel = ''
  try { savedModel = localStorage.getItem('mechdraw-model') ?? '' } catch { /* storage unavailable */ }
  const renderModels = () => {
    const keep = modelSelect.value || savedModel
    const needle = modelFilter.value.trim().toLowerCase()
    const shown = modelList.filter(id => !needle || id.toLowerCase().includes(needle))
    const options = [new Option(defaultModel ? `Mặc định (${defaultModel})` : 'Mặc định của máy chủ', '')]
    for (const id of shown) options.push(new Option(id, id))
    modelSelect.replaceChildren(...options)
    modelSelect.value = shown.includes(keep) ? keep : ''
    modelNote.textContent = needle && !shown.length ? 'Không có model khớp.' : modelList.length ? `${modelList.length} model từ provider.` : ''
  }
  if (AI_BUILTIN) fetch('/api/models').then(r => r.json() as Promise<{ models: string[]; defaultName: string; warning?: string }>).then(data => {
    modelList = data.models; defaultModel = data.defaultName
    renderModels()
    if (data.warning) modelNote.textContent = data.warning
  }).catch(() => { modelSelect.replaceChildren(new Option('Mặc định của máy chủ', '')); modelNote.textContent = 'Không tải được danh sách model.' })
  modelFilter.addEventListener('input', renderModels)
  modelSelect.addEventListener('change', () => {
    savedModel = modelSelect.value
    try { localStorage.setItem('mechdraw-model', savedModel) } catch { /* ignore */ }
  })
  $<HTMLButtonElement>('#calibrate')?.addEventListener('click', () => {
    if (!project) { status.textContent = 'Cần phân tích ảnh hoặc mở JSON trước.'; return }
    const current = project, id = generation
    const img = new Image()
    img.onload = () => {
      if (id !== generation || project !== current) return
      const { analysis, linked, unlinked } = autoLinkLabels(current.analysis, img.naturalWidth, img.naturalHeight)
      const result = calibrate(analysis, img.naturalWidth, img.naturalHeight)
      project = { ...current, analysis }
      render()
      const box = $<HTMLElement>('#calibration'); box.hidden = false; box.replaceChildren()
      const heading = document.createElement('h3'); heading.textContent = 'Kích thước thật (mm)'; box.append(heading)
      if (result.scale === null) {
        const p = document.createElement('p'); p.textContent = 'Chưa tính được tỷ lệ.'; box.append(p)
      } else {
        const p = document.createElement('p'); p.textContent = `Tỷ lệ chung: ${result.scale.toFixed(2)} px/mm, tính từ trung vị của ${result.dimensions.length} số đo.`; box.append(p)
        const table = document.createElement('table'), head = table.createTHead().insertRow()
        for (const t of ['Số đo', 'Loại', 'Đo trên ảnh (px)', 'Tỷ lệ (px/mm)', 'Lệch']) head.append(Object.assign(document.createElement('th'), { textContent: t }))
        const body = table.createTBody()
        for (const d of result.dimensions) {
          const row = body.insertRow(); if (d.flagged) row.className = 'flagged'
          for (const t of [d.text, d.kind === 'diameter' ? 'Đường kính' : 'Dài', d.measuredPx.toFixed(1), d.scale.toFixed(2), `${d.deviation >= 0 ? '+' : ''}${(d.deviation * 100).toFixed(0)}%${d.flagged ? ' ⚠' : ''}`]) row.insertCell().textContent = t
        }
        const wrap = document.createElement('div'); wrap.className = 'table-scroll'; wrap.append(table); box.append(wrap)
        const names = { front: 'Hình chiếu đứng', top: 'Hình chiếu bằng', unknown: 'Hình chưa xác định' }
        const list = document.createElement('ul')
        for (const v of result.views) list.append(Object.assign(document.createElement('li'), { textContent: `${names[v.name]}: ${v.widthMm?.toFixed(1)} × ${v.heightMm?.toFixed(1)} mm (rộng × cao theo ảnh)` }))
        box.append(list)
      }
      for (const [title, items] of [['Đã xác nhận', result.confirmed], ['Giả định', result.assumptions], ['Cảnh báo', result.warnings]] as const) {
        if (!items.length) continue
        const h = document.createElement('h4'); h.textContent = title; const ul = document.createElement('ul')
        for (const t of items) ul.append(Object.assign(document.createElement('li'), { textContent: t })); box.append(h, ul)
      }
      status.textContent = `Đã tự gắn ${linked} số đo với đường kích thước${unlinked.length ? `; ${unlinked.length} số chưa gắn được` : ''}. Hãy kiểm tra bảng bên dưới rồi lưu JSON.`
    }
    img.onerror = () => { status.textContent = 'Không đọc được ảnh.' }
    img.src = current.image
  })
  // --- line style editor: changes the drawing at once and refreshes the built solid if there is one ---
  const afterStyleChange = (message: string) => {
    render(); status.textContent = message
    if (!$<HTMLElement>('#solid-result').hidden) $<HTMLButtonElement>('#build-solid').click()
  }
  $<HTMLButtonElement>('#edit-styles').addEventListener('click', () => {
    const on = !pressed('#edit-styles')
    setToggle('#edit-styles', on, 'Chỉnh kiểu nét: Bật', 'Chỉnh kiểu nét: Tắt')
    if (!on) selectedLine = undefined
    render()
  })
  for (const name of ['visible', 'hidden', 'center'] as const) {
    $<HTMLButtonElement>(`#style-${name}`).addEventListener('click', () => {
      const entity = selectedLine === undefined ? undefined : project?.analysis.entities[selectedLine]
      if (!entity) return
      entity.style = name
      afterStyleChange(`Nét ${selectedLine! + 1} đã đặt thành ${{ visible: 'nét liền', hidden: 'nét khuất', center: 'đường tâm' }[name]}. Hãy lưu JSON nếu muốn giữ lại.`)
    })
  }
  for (const name of ['visible', 'hidden'] as const) {
    $<HTMLButtonElement>(`#unknown-to-${name}`).addEventListener('click', () => {
      if (!project) return
      let n = 0
      for (const e of project.analysis.entities) if (e.style === 'unknown') { e.style = name; n++ }
      afterStyleChange(`Đã đặt ${n} nét chưa rõ thành ${name === 'visible' ? 'nét liền' : 'nét khuất'}. Hãy lưu JSON nếu muốn giữ lại.`)
    })
  }
  let dimensionsOn = true
  let sectionSolid: Prism | undefined
  let sectionPlane: SectionPlane = 'front'
  let sectionAt: Partial<Record<SectionPlane, number>> = {}
  function addSectionControls(box: HTMLElement, solid: Prism) {
    sectionSolid = solid
    sectionAt = {}
    const names: Record<SectionPlane, { button: string; axis: string; hint: string }> = {
      front: { button: 'Hình cắt đứng', axis: 'y (chiều sâu)', hint: 'Mặt phẳng song song hình chiếu đứng, cắt đôi theo chiều sâu; bỏ phần gần người nhìn.' },
      side: { button: 'Hình cắt cạnh', axis: 'x (chiều dài)', hint: 'Mặt phẳng song song hình chiếu cạnh, cắt đôi theo chiều dài, đi qua trục lỗ.' },
      top: { button: 'Hình cắt bằng', axis: 'z (chiều cao)', hint: 'Mặt phẳng nằm ngang, cắt đôi theo chiều cao; bỏ phần phía trên.' },
    }
    const wrap = document.createElement('div'); wrap.className = 'section-tool'
    const title = document.createElement('h4'); title.textContent = 'Hình cắt'
    let combined = false
    const modes = document.createElement('div'); modes.className = 'actions'; modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', 'Kiểu hình cắt')
    const fullBtn = document.createElement('button'); fullBtn.type = 'button'; fullBtn.textContent = 'Hình cắt toàn phần'
    const combBtn = document.createElement('button'); combBtn.type = 'button'; combBtn.textContent = 'Hình cắt kết hợp (nửa hình, nửa cắt)'
    modes.append(fullBtn, combBtn)
    const modeNote = document.createElement('p'); modeNote.className = 'hint'; modeNote.setAttribute('role', 'status')
    let showHidden = true // on by default: the user wants the hidden lines of the outside half shown
    let showDims = dimensionsOn // follows the three-view toggle until changed here
    const hiddenBtn = document.createElement('button'); hiddenBtn.type = 'button'; hiddenBtn.textContent = 'Nét khuất ở nửa hình chiếu: Hiện'
    hiddenBtn.title = 'Tắt nếu muốn theo quy ước thường gặp: hình cắt kết hợp bỏ nét khuất vì nửa hình cắt đã cho thấy bên trong.'
    hiddenBtn.addEventListener('click', () => { showHidden = !showHidden; refresh() })
    const dimBtn = document.createElement('button'); dimBtn.type = 'button'; dimBtn.textContent = 'Kích thước: Hiện'
    dimBtn.addEventListener('click', () => { showDims = !showDims; refresh() })
    const group = document.createElement('div'); group.className = 'actions'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Chọn hình cắt')
    const buttons = new Map<SectionPlane, HTMLButtonElement>()
    for (const plane of ['front', 'side', 'top'] as const) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = names[plane].button; b.setAttribute('aria-pressed', String(plane === sectionPlane)); b.className = plane === sectionPlane ? '' : 'secondary'
      b.addEventListener('click', () => { sectionPlane = plane; refresh() }); buttons.set(plane, b); group.append(b)
    }
    const row = document.createElement('div'); row.className = 'actions'
    const label = document.createElement('label'); label.htmlFor = 'section-at'
    const slider = document.createElement('input'); slider.type = 'range'; slider.id = 'section-at'; slider.step = '0.5'
    const value = document.createElement('output'); value.htmlFor = 'section-at'
    const mid = document.createElement('button'); mid.type = 'button'; mid.className = 'secondary'; mid.textContent = 'Cắt đôi (giữa)'
    const hint = document.createElement('p'); hint.className = 'hint'
    const holder = document.createElement('div'); holder.id = 'section-figure'
    const save = document.createElement('button'); save.type = 'button'; save.className = 'secondary'; save.textContent = 'Xuất SVG hình cắt'
    let current: SVGSVGElement | undefined
    function refresh() {
      if (!sectionSolid) return
      const [lo, hi] = sectionRange(sectionSolid, sectionPlane)
      const at = Math.min(hi, Math.max(lo, sectionAt[sectionPlane] ?? defaultSectionAt(sectionSolid, sectionPlane)))
      sectionAt[sectionPlane] = at
      slider.min = String(lo); slider.max = String(hi); slider.value = String(at)
      label.textContent = `Vị trí mặt phẳng cắt theo ${names[sectionPlane].axis}: `
      value.textContent = `${at.toFixed(1)} mm`; hint.textContent = names[sectionPlane].hint
      for (const [plane, b] of buttons) { b.setAttribute('aria-pressed', String(plane === sectionPlane)); b.className = plane === sectionPlane ? '' : 'secondary' }
      // The combined view needs mirror symmetry about this view's axis; the part is tested, not assumed.
      const symmetric = halfAxis(sectionSolid, sectionPlane) !== null
      combBtn.disabled = !symmetric
      if (!symmetric && combined) combined = false
      fullBtn.className = combined ? 'secondary' : ''; combBtn.className = combined ? '' : 'secondary'
      fullBtn.setAttribute('aria-pressed', String(!combined)); combBtn.setAttribute('aria-pressed', String(combined))
      modeNote.textContent = symmetric
        ? (combined ? 'Hình bên phải chia đôi tại trục đối xứng bằng nét gạch–chấm: một nửa là hình chiếu ngoài, nửa kia là hình cắt theo mặt phẳng ở thanh trượt.' : '')
        : 'Hình cắt kết hợp chỉ dùng cho vật đối xứng; vật này không đối xứng qua trục của hình này nên không dùng được.'
      hiddenBtn.hidden = !combined
      hiddenBtn.className = showHidden ? '' : 'secondary'
      hiddenBtn.setAttribute('aria-pressed', String(showHidden))
      hiddenBtn.textContent = showHidden ? 'Nét khuất ở nửa hình chiếu: Hiện' : 'Nét khuất ở nửa hình chiếu: Ẩn'
      dimBtn.className = showDims ? '' : 'secondary'
      dimBtn.setAttribute('aria-pressed', String(showDims))
      dimBtn.textContent = showDims ? 'Kích thước: Hiện' : 'Kích thước: Ẩn'
      const drawn = renderSection(sectionSolid, { plane: sectionPlane, at }, combined, showHidden, showDims)
      if (!drawn) { holder.textContent = 'Không vẽ được hình cắt kết hợp.'; current = undefined; return }
      current = drawn; current.style.maxWidth = '100%'; current.style.height = 'auto'; current.style.border = '1px solid #d9e5e1'
      holder.replaceChildren(current)
    }
    fullBtn.addEventListener('click', () => { combined = false; refresh() })
    combBtn.addEventListener('click', () => { combined = true; refresh() })
    slider.addEventListener('input', () => { sectionAt[sectionPlane] = Number(slider.value); refresh() })
    mid.addEventListener('click', () => { if (sectionSolid) { sectionAt[sectionPlane] = defaultSectionAt(sectionSolid, sectionPlane); refresh() } })
    save.addEventListener('click', () => {
      if (!current) return
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(current)], { type: 'image/svg+xml' }))
      const a = document.createElement('a'); a.href = url; a.download = `mechdraw-hinh-cat${combined ? '-ket-hop' : ''}-${sectionPlane}.svg`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
    row.append(label, slider, value, mid)
    wrap.append(title, modes, modeNote, hiddenBtn, dimBtn, group, row, hint, holder, save)
    box.append(wrap)
    refresh()
  }
  let lastViewsSvg: SVGSVGElement | undefined
  // Isometric problem: bring the drawing onto the standard axes, rebuild the solid, draw its three views.
  function buildIso(box: HTMLElement, analysis: Project['analysis'], w: number, h: number) {
    const add = (tag: string, text: string) => { const n = document.createElement(tag); n.textContent = text; box.append(n); return n }
    const list = (title: string, items: string[]) => { if (!items.length) return; add('h4', title); const ul = document.createElement('ul'); for (const t of items) ul.append(Object.assign(document.createElement('li'), { textContent: t })); box.append(ul) }
    const result = inferIso(analysis, w, h)
    add('h3', 'Vật thể dựng từ hình chiếu trục đo')
    lastViewsSvg = undefined
    if (!result.solid && !result.prism) {
      list('Đã đọc được', result.evidence); list('Lý do / cảnh báo', result.warnings)
      add('p', 'Chưa dựng được vật thể. Nếu nhận diện sai, sửa ở phần "Kiểm tra và chỉnh nhận diện" rồi thử lại; hình có mặt nghiêng hoặc mặt cong hiện chưa được hỗ trợ.')
      status.textContent = 'Không dựng được vật thể từ dữ liệu hiện có.'; return
    }
    list('Suy luận từ hình chiếu trục đo', result.evidence)
    add('h4', 'Kiểm tra bằng chiếu ngược')
    add('p', result.prism
      ? `Chiếu vật thể về trục đo: mô hình tái hiện ${((1 - result.missing) * 100).toFixed(0)}% nét ảnh; ${((1 - result.extra) * 100).toFixed(0)}% nét thấy của mô hình có trong ảnh ✓. Chỉ kiểm tra được nét nhìn thấy, phần bị che là giả định bên dưới.`
      : `Chiếu vật thể về trục đo: thiếu ${result.missing.toFixed(1)} mm nét so với ảnh, thừa ${result.extra.toFixed(1)} mm${result.missing + result.extra < 0.5 ? ' ✓' : ' ⚠'}.`)
    list('Giả định', result.assumptions); list('Cảnh báo', result.warnings)
    add('h4', 'Hình chiếu trục đo đã chuẩn hóa (trục 30°/30°/90°)')
    const isoSvg = result.prism ? renderPrismIsometric(result.prism) : renderIsometric(result.solid!); isoSvg.style.maxWidth = '100%'; isoSvg.style.height = 'auto'; isoSvg.style.border = '1px solid #d9e5e1'; box.append(isoSvg)
    add('h4', 'Ba hình chiếu vuông góc')
    const viewsBox = document.createElement('div'), dimToggle = document.createElement('button'); dimToggle.type = 'button'
    viewsBox.id = 'three-views' // same frame as the first tool: keeps a readable width and scrolls sideways inside it on a phone
    const drawViews = () => {
      dimToggle.textContent = dimensionsOn ? 'Kích thước: Hiện' : 'Kích thước: Ẩn'; dimToggle.className = dimensionsOn ? '' : 'secondary'; dimToggle.setAttribute('aria-pressed', String(dimensionsOn))
      const svg = result.prism ? renderThreeViews(result.prism, dimensionsOn) : renderCellViews(result.solid!, dimensionsOn); svg.style.maxWidth = '100%'; svg.style.height = 'auto'; svg.style.border = '1px solid #d9e5e1'
      lastViewsSvg = svg; viewsBox.replaceChildren(svg)
    }
    dimToggle.addEventListener('click', () => { dimensionsOn = !dimensionsOn; drawViews() })
    drawViews(); box.append(dimToggle, viewsBox)
    const download = (label: string, name: string, get: () => SVGSVGElement | undefined) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'secondary'; b.textContent = label
      b.addEventListener('click', () => {
        const svg = get(); if (!svg) return
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }))
        const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
      })
      box.append(b)
    }
    if (result.prism) addSectionControls(box, result.prism)
    download('Xuất SVG ba hình chiếu', 'mechdraw-ba-hinh-chieu.svg', () => lastViewsSvg)
    download('Xuất SVG hình chiếu trục đo', 'mechdraw-truc-do.svg', () => isoSvg)
    status.textContent = 'Đã chuẩn hóa trục đo, dựng vật thể và vẽ ba hình chiếu. Đọc kết quả chiếu ngược và các giả định bên dưới.'
  }
  $<HTMLButtonElement>('#build-solid').addEventListener('click', () => {
    if (!project) { status.textContent = 'Cần phân tích ảnh hoặc mở JSON trước.'; return }
    const current = project, id = generation
    const img = new Image()
    img.onload = () => {
      if (id !== generation || project !== current) return
      const w = img.naturalWidth, h = img.naturalHeight
      const { analysis } = autoLinkLabels(current.analysis, w, h)
      project = { ...current, analysis }; render()
      const box = $<HTMLElement>('#solid-result'); box.hidden = false; box.replaceChildren()
      if (iso) { buildIso(box, analysis, w, h); return }
      const result = inferPrism(analysis, w, h)
      const add = (tag: string, text: string) => { const n = document.createElement(tag); n.textContent = text; box.append(n); return n }
      const list = (title: string, items: string[]) => { if (!items.length) return; add('h4', title); const ul = document.createElement('ul'); for (const t of items) ul.append(Object.assign(document.createElement('li'), { textContent: t })); box.append(ul) }
      add('h3', 'Vật thể dựng từ hai hình chiếu')
      lastViewsSvg = undefined
      if (!result.solid) {
        add('p', 'Chưa dựng được vật thể.'); list('Lý do / cảnh báo', result.warnings); status.textContent = 'Không dựng được vật thể từ dữ liệu hiện có.'; return
      }
      list('Suy luận từ hai hình chiếu', result.evidence)
      const checks = backProject(result.solid, analysis, w, h)
      add('h4', 'Kiểm tra bằng chiếu ngược')
      for (const c of checks) {
        const name = c.view === 'front' ? 'Hình chiếu đứng' : 'Hình chiếu bằng'
        const ok = c.inputCovered >= 0.95 && c.modelCovered >= 0.95
        add('p', `${name}: mô hình tái hiện ${(c.inputCovered * 100).toFixed(0)}% nét của ảnh; ${(c.modelCovered * 100).toFixed(0)}% nét của mô hình có trong ảnh${ok ? ' ✓' : ' ⚠'}.`)
        if (c.missing.length) list(`${name}: nét trong ảnh mà mô hình không có (mm)`, c.missing)
        if (c.extra.length) list(`${name}: nét mô hình có mà ảnh không có (mm)`, c.extra)
      }
      list('Giả định', result.assumptions); list('Cảnh báo', result.warnings)
      add('h4', 'Ba hình chiếu (hình cạnh do chương trình tính từ vật thể)')
      const viewsBox = document.createElement('div'); viewsBox.id = 'three-views'
      const dimToggle = document.createElement('button'); dimToggle.type = 'button'; dimToggle.id = 'dimensions-toggle'
      const drawViews = () => {
        dimToggle.textContent = dimensionsOn ? 'Kích thước: Hiện' : 'Kích thước: Ẩn'; dimToggle.className = dimensionsOn ? '' : 'secondary'; dimToggle.setAttribute('aria-pressed', String(dimensionsOn))
        const svg = renderThreeViews(result.solid!, dimensionsOn); svg.style.maxWidth = '100%'; svg.style.height = 'auto'; svg.style.border = '1px solid #d9e5e1'
        lastViewsSvg = svg; viewsBox.replaceChildren(svg)
      }
      dimToggle.addEventListener('click', () => { dimensionsOn = !dimensionsOn; drawViews() })
      drawViews(); box.append(dimToggle, viewsBox)
      addSectionControls(box, result.solid)
      const save = document.createElement('button'); save.type = 'button'; save.className = 'secondary'; save.textContent = 'Xuất SVG ba hình chiếu'
      save.addEventListener('click', () => {
        if (!lastViewsSvg) return
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(lastViewsSvg)], { type: 'image/svg+xml' }))
        const a = document.createElement('a'); a.href = url; a.download = 'mechdraw-ba-hinh-chieu.svg'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
      })
      box.append(save)
      status.textContent = 'Đã dựng vật thể và vẽ hình chiếu cạnh. Hãy đọc kết quả chiếu ngược và các giả định bên dưới.'
    }
    img.onerror = () => { status.textContent = 'Không đọc được ảnh.' }
    img.src = current.image
  })
  $<HTMLButtonElement>('#symmetric-toggle').addEventListener('click', () => {
    setToggle('#symmetric-toggle', !pressed('#symmetric-toggle'), 'Vật thể đối xứng trái–phải: Có', 'Vật thể đối xứng trái–phải: Không')
  })
  // --- use another AI: copy the prompt, paste its JSON back ---
  const currentPrompt = () => iso ? isoStandalonePrompt($<HTMLTextAreaElement>('#image-prompt').value) : standalonePrompt($<HTMLTextAreaElement>('#image-prompt').value, pressed('#symmetric-toggle'))
  const refreshPrompt = () => { $<HTMLTextAreaElement>('#prompt-preview').value = currentPrompt() }
  refreshPrompt()
  $<HTMLTextAreaElement>('#image-prompt').addEventListener('input', refreshPrompt)
  $<HTMLButtonElement>('#symmetric-toggle').addEventListener('click', refreshPrompt)
  $<HTMLButtonElement>('#copy-prompt').addEventListener('click', async () => {
    const note = $('#copy-note'), text = currentPrompt()
    try { await navigator.clipboard.writeText(text); note.textContent = 'Đã sao chép. Nhớ đính kèm ảnh bản vẽ khi dán vào ChatGPT.' }
    catch { const box = $<HTMLTextAreaElement>('#prompt-preview'); box.focus(); box.select(); note.textContent = 'Không tự sao chép được; prompt đã được chọn, hãy nhấn Ctrl/Cmd + C.' }
  })
  $<HTMLButtonElement>('#load-pasted').addEventListener('click', () => {
    if (!image) { status.textContent = 'Chọn ảnh bản vẽ trước (cùng ảnh đã gửi cho ChatGPT), rồi nạp JSON.'; return }
    const raw = $<HTMLTextAreaElement>('#paste-json').value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    if (!raw) { status.textContent = 'Chưa có JSON để nạp.'; return }
    try {
      const analysis = analysisSchema.parse(JSON.parse(raw))
      generation++; beforeSnap = undefined; selectedDimension = undefined
      $<HTMLButtonElement>('#undo-snap').disabled = true
      project = { version: 1, image, analysis }; render()
      status.textContent = `Đã nạp JSON: ${analysis.entities.length} nét, ${analysis.labels.length} số đo${analysis.views?.length ? `, ${analysis.views.length} hình chiếu` : ', chưa có vùng hình chiếu'}. Hãy đối chiếu với ảnh gốc.`
    } catch (error) {
      const detail = error instanceof SyntaxError ? 'Không phải JSON hợp lệ.' : 'JSON không đúng cấu trúc cần thiết.'
      status.textContent = `${detail} Chưa nạp gì; dữ liệu hiện tại được giữ nguyên.`
    }
  })
  let beforeSnap: Project['analysis'] | undefined
  $<HTMLButtonElement>('#snap-lines').addEventListener('click', () => {
    if (!project) { status.textContent = 'Cần phân tích ảnh hoặc mở JSON trước.'; return }
    const current = project, id = generation
    const img = new Image()
    img.onload = () => {
      if (id !== generation || project !== current) return
      const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) { status.textContent = 'Trình duyệt không đọc được pixel ảnh.'; return }
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0)
      const gray = grayFromRGBA(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
      const { analysis, report } = snapToPixels(current.analysis, gray)
      beforeSnap = structuredClone(current.analysis)
      project = { ...current, analysis }
      $<HTMLButtonElement>('#undo-snap').disabled = false
      render()
      status.textContent = `Căn nét: dời ${report.snapped} nét ngang/dọc (TB ${report.meanShift.toFixed(1)}px, lớn nhất ${report.maxShift.toFixed(1)}px); ${report.notFound} nét không thấy trong ảnh nên giữ nguyên; ${report.skipped} nét chéo/elip chưa được căn. Hãy đối chiếu rồi lưu JSON.`
    }
    img.onerror = () => { status.textContent = 'Không đọc được ảnh để căn nét.' }
    img.src = current.image
  })
  $<HTMLButtonElement>('#undo-snap').addEventListener('click', () => {
    if (!project || !beforeSnap) return
    project = { ...project, analysis: beforeSnap }; beforeSnap = undefined
    $<HTMLButtonElement>('#undo-snap').disabled = true
    render(); status.textContent = 'Đã hoàn tác căn nét.'
  })
  $<HTMLButtonElement>('#edit-arrows').addEventListener('click', () => {
    setToggle('#edit-arrows', !pressed('#edit-arrows'), 'Chỉnh mũi tên: Bật', 'Chỉnh mũi tên: Tắt')
    render()
  })
  $<HTMLInputElement>('#image-file').addEventListener('change', async event => {
    const file = (event.currentTarget as HTMLInputElement).files?.[0]
    generation++
    image = ''; project = undefined; selectedDimension = undefined; beforeSnap = undefined
    $<HTMLButtonElement>('#undo-snap').disabled = true
    $<HTMLButtonElement>('#reverse-arrows').disabled = true; $<HTMLSelectElement>('#dimension-label').disabled = true
    $<HTMLImageElement>('#source-image').removeAttribute('src'); $('#drawing').replaceChildren(); $('#detected-views').replaceChildren(); textarea.value = ''; $('#image-warnings').replaceChildren()
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 5_000_000) { status.textContent = 'Chọn ảnh PNG, JPEG, WebP hoặc GIF tối đa 5 MB.'; return }
    const id = generation
    const reader = new FileReader()
    reader.onload = () => { if (id !== generation) return; image = String(reader.result); $<HTMLImageElement>('#source-image').src = image; status.textContent = AI_BUILTIN ? 'Ảnh đã chọn. Bấm Phân tích ảnh để gửi ảnh tới Claude.' : 'Ảnh đã chọn. Sao chép prompt, dán cùng ảnh vào ChatGPT rồi dán JSON trả về ở phần "Đọc ảnh bằng ChatGPT".' }
    reader.readAsDataURL(file)
  })
  $<HTMLButtonElement>('#analyze').addEventListener('click', async event => {
    if (!image) { status.textContent = 'Chọn ảnh trước.'; return }
    const button = event.currentTarget as HTMLButtonElement
    const id = generation, selected = image
    button.disabled = true; status.textContent = 'Đang phân tích ảnh, có thể mất vài phút…'
    try {
      const response = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: selected, prompt: $<HTMLTextAreaElement>('#image-prompt').value, model: modelSelect.value, symmetric: !iso && pressed('#symmetric-toggle'), kind }) })
      const result: unknown = await response.json()
      if (!response.ok) throw new Error((result as { error?: string }).error || 'Không thể phân tích ảnh.')
      const analysis = analysisSchema.parse(result)
      if (id !== generation) return
      project = { version: 1, image: selected, analysis }; render()
      status.textContent = 'Đã nhận kết quả. Hãy đối chiếu và sửa JSON trước khi sử dụng.'
    } catch (error) { if (id === generation) status.textContent = error instanceof Error ? error.message : 'Không thể phân tích ảnh.' }
    finally { button.disabled = false }
  })
  $('#apply-json').addEventListener('click', () => {
    if (!project) { status.textContent = 'Cần phân tích ảnh hoặc mở JSON trước.'; return }
    try { project = { ...project, analysis: analysisSchema.parse(JSON.parse(textarea.value)) }; render(); status.textContent = 'Đã áp dụng dữ liệu.' }
    catch { status.textContent = 'JSON không hợp lệ hoặc sai cấu trúc; chưa áp dụng thay đổi.' }
  })
  $('#save-svg').addEventListener('click', () => {
    const svg = $<SVGSVGElement>('#drawing')
    if (!project || !svg.hasAttribute('viewBox') || !svg.childElementCount) { status.textContent = 'Chưa có bản vẽ để xuất.'; return }
    const copy = svg.cloneNode(true) as SVGSVGElement
    copy.querySelectorAll('[role="button"]').forEach(el => el.remove())
    copy.querySelectorAll('[data-edit]').forEach(el => { el.setAttribute('stroke', '#111'); el.removeAttribute('data-edit') })
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }))
    const link = document.createElement('a'); link.href = url; link.download = 'mechdraw-drawing.svg'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
  $('#save-project').addEventListener('click', () => {
    if (!project) { status.textContent = 'Chưa có dữ liệu để lưu.'; return }
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a'); link.href = url; link.download = 'mechdraw-project.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
  $<HTMLInputElement>('#load-project').addEventListener('change', async event => {
    const file = (event.currentTarget as HTMLInputElement).files?.[0]
    if (!file) return
    if (file.size > 8_000_000) { status.textContent = 'File JSON quá lớn.'; return }
    try { const loaded = projectSchema.parse(JSON.parse(await file.text())); generation++; project = loaded; image = loaded.image; selectedDimension = undefined; beforeSnap = undefined; $<HTMLButtonElement>('#undo-snap').disabled = true; $<HTMLButtonElement>('#reverse-arrows').disabled = true; render(); status.textContent = 'Đã mở file dự án.' }
    catch { status.textContent = 'File dự án không hợp lệ; dữ liệu hiện tại được giữ nguyên.' }
  })
}
