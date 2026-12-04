import { mountImageUI } from './image/ui'
import './style.css'

/*
 * Two pages in one document, switched by the URL hash so the browser's back button works and a link can open the
 * tool directly. The tool page is built the first time it is opened and kept afterwards, so going back to the home
 * page does not lose the drawing being worked on.
 */
const TOOL_HASH = '#giai-bai-tap'
const ISO_HASH = '#truc-do'

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <a class="brand" href="#" aria-label="MechDraw, về trang chủ"><span class="brand-mark" aria-hidden="true"></span>MechDraw</a>
      <span class="topbar-note">Học vẽ kỹ thuật</span>
    </header>

    <main id="page-home" class="page">
      <section class="hero">
        <p class="eyebrow">Công cụ cho môn vẽ kỹ thuật</p>
        <h1 id="home-title" tabindex="-1">Giải bài tập vẽ kỹ thuật từ ảnh đề bài</h1>
        <p class="lead">Tải ảnh bài tập lên, công cụ dựng lại vật thể bằng tính toán hình học rồi vẽ ra các hình chiếu, hình cắt và kích thước để bạn đối chiếu và vẽ lại ra giấy.</p>
      </section>
      <section class="cards" aria-label="Danh sách công cụ">
        <a class="card" href="${TOOL_HASH}">
          <span class="card-kicker">Công cụ 1</span>
          <h2>Hình chiếu vuông góc và hình cắt</h2>
          <p>Từ ảnh có hai hình chiếu (đứng và bằng) và các kích thước, vẽ hình chiếu cạnh, hình cắt toàn phần, hình cắt kết hợp và ghi kích thước.</p>
          <ul class="chips" aria-label="Chức năng">
            <li>Đứng + bằng → cạnh</li><li>Hình cắt</li><li>Kích thước mm</li><li>Xuất SVG</li>
          </ul>
          <span class="card-go">Mở công cụ <span aria-hidden="true">→</span></span>
        </a>
        <a class="card" href="${ISO_HASH}">
          <span class="card-kicker">Công cụ 2</span>
          <h2>Hình chiếu trục đo → ba hình chiếu</h2>
          <p>Từ ảnh một hình chiếu trục đo vuông góc đều có kích thước, AI đọc nét, bạn chỉnh lại, rồi chương trình chuẩn hóa về trục 30°/30°/90°, dựng vật thể và vẽ hình chiếu đứng, bằng, cạnh.</p>
          <ul class="chips" aria-label="Chức năng">
            <li>Trục đo → 3 hình chiếu</li><li>Chỉnh nét và số đo</li><li>Kích thước mm</li><li>Xuất SVG</li>
          </ul>
          <span class="card-go">Mở công cụ <span aria-hidden="true">→</span></span>
        </a>
      </section>
      <p class="home-note">Hiện nhận dạng được chi tiết dạng lăng trụ hình thang có rãnh và lỗ đứng. Hình khác sẽ được báo là chưa dựng được, không đoán.</p>
    </main>

    <main id="page-iso" class="page" hidden>
      <nav class="crumbs" aria-label="Điều hướng"><a href="#">← Trang chủ</a></nav>
      <h1 id="iso-title" tabindex="-1">Hình chiếu trục đo → ba hình chiếu</h1>
      <div id="iso-tool"></div>
    </main>

    <main id="page-tool" class="page" hidden>
      <nav class="crumbs" aria-label="Điều hướng"><a href="#">← Trang chủ</a></nav>
      <h1 id="tool-title" tabindex="-1">Hình chiếu vuông góc và hình cắt</h1>
      <div id="image-tool"></div>
    </main>
  </div>`

const home = app.querySelector<HTMLElement>('#page-home')!
const tool = app.querySelector<HTMLElement>('#page-tool')!
const iso = app.querySelector<HTMLElement>('#page-iso')!
let toolMounted = false, isoMounted = false

function route() {
  const onTool = location.hash === TOOL_HASH
  if (onTool && !toolMounted) {
    mountImageUI(app.querySelector<HTMLElement>('#image-tool')!)
    toolMounted = true
  }
  const onIso = location.hash === ISO_HASH
  if (onIso && !isoMounted) {
    mountImageUI(app.querySelector<HTMLElement>('#iso-tool')!, 'iso')
    isoMounted = true
  }
  home.hidden = onTool || onIso
  tool.hidden = !onTool
  iso.hidden = !onIso
  document.title = onTool ? 'Hình chiếu và hình cắt · MechDraw' : onIso ? 'Trục đo sang ba hình chiếu · MechDraw' : 'MechDraw'
  window.scrollTo(0, 0)
  // Move focus to the new page's heading so keyboard and screen-reader users start at the top of it.
  app.querySelector<HTMLElement>(onTool ? '#tool-title' : onIso ? '#iso-title' : '#home-title')!.focus({ preventScroll: true })
}

window.addEventListener('hashchange', route)
route()
