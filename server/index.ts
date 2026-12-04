import { createServer } from 'node:http'
import Anthropic from '@anthropic-ai/sdk'
import { analysisSchema } from '../src/image/schema'
import { ISO_TASK_PROMPT, SYSTEM_PROMPT, TASK_PROMPT, userPrompt } from '../src/image/prompt'

const limit = 7_000_000
const defaultModel = process.env.ANTHROPIC_DEFAULT_OPUS_MODEL || 'claude-opus-5-5'

// Claude Code providers often configure their base URL with /v1, while the SDK appends it.
function makeClient() {
  const configuredBase = process.env.ANTHROPIC_BASE_URL?.replace(/\/+$/, '')
  return new Anthropic({ baseURL: configuredBase?.endsWith('/v1') ? configuredBase.slice(0, -3) : configuredBase })
}

let modelCache: { ids: string[]; at: number } | undefined
/** Model IDs the provider says it serves. Cached briefly; also the allowlist for requests. */
async function availableModels(): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 5 * 60_000) return modelCache.ids
  const ids: string[] = []
  for await (const model of makeClient().models.list({ limit: 1000 })) {
    ids.push(model.id)
    if (ids.length >= 500) break
  }
  modelCache = { ids, at: Date.now() }
  return ids
}

const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  const fail = (code: number, message: string) => { res.statusCode = code; res.end(JSON.stringify({ error: message })) }
  // Local development only: prevent a remote website from triggering billed requests.
  const allowedOrigin = req.headers.origin === 'http://127.0.0.1:5173' || req.headers.origin === 'http://localhost:5173'
  if (req.method === 'GET' && req.url === '/api/models') {
    // Browsers omit Origin on same-origin GETs, so also accept the dev server's own host.
    if (req.headers.origin !== undefined && !allowedOrigin) return fail(403, 'Nguồn yêu cầu không hợp lệ.')
    try {
      const models = await availableModels()
      res.end(JSON.stringify({ default: models.includes(defaultModel) ? defaultModel : null, defaultName: defaultModel, models }))
    } catch (error) {
      console.error('Model list failed:', error instanceof Error ? error.name : 'unknown')
      res.end(JSON.stringify({ default: null, defaultName: defaultModel, models: [], warning: 'Không lấy được danh sách model; dùng model mặc định.' }))
    }
    return
  }
  if (req.method !== 'POST' || req.url !== '/api/analyze') return fail(404, 'Không tìm thấy đường dẫn.')
  if (!allowedOrigin) return fail(403, 'Nguồn yêu cầu không hợp lệ.')
  if (!req.headers['content-type']?.startsWith('application/json')) return fail(415, 'Cần dữ liệu JSON.')
  let body = ''
  try {
    for await (const chunk of req) {
      body += chunk.toString()
      if (body.length > limit) return fail(413, 'Ảnh quá lớn (tối đa khoảng 5 MB).')
    }
    const payload: unknown = JSON.parse(body)
    if (!payload || typeof payload !== 'object' || !('image' in payload) || typeof payload.image !== 'string') return fail(400, 'Thiếu ảnh.')
    const prompt = 'prompt' in payload ? payload.prompt : ''
    if (typeof prompt !== 'string' || prompt.length > 2000) return fail(400, 'Mô tả phải là văn bản không quá 2000 ký tự.')
    if ('symmetric' in payload && typeof payload.symmetric !== 'boolean') return fail(400, 'Tùy chọn đối xứng không hợp lệ.')
    const symmetric = 'symmetric' in payload && payload.symmetric === true
    if ('kind' in payload && payload.kind !== 'ortho' && payload.kind !== 'iso') return fail(400, 'Loại bài không hợp lệ.')
    const iso = 'kind' in payload && payload.kind === 'iso'
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(payload.image)
    if (!match || !match[1] || !match[2]) return fail(400, 'Chỉ hỗ trợ PNG, JPEG, WebP hoặc GIF.')
    const media = match[1] as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
    const requestedModel = 'model' in payload && payload.model !== '' ? payload.model : undefined
    let model = defaultModel
    if (requestedModel !== undefined) {
      if (typeof requestedModel !== 'string' || requestedModel.length > 200) return fail(400, 'Tên model không hợp lệ.')
      let allowed: string[] = []
      try { allowed = await availableModels() } catch { /* fall through to the default-only rule below */ }
      if (requestedModel !== defaultModel && !allowed.includes(requestedModel)) return fail(400, 'Model này không có trong danh sách của provider.')
      model = requestedModel
    }
    const client = makeClient()
    const response = await client.messages.stream({
      model, max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: media, data: match[2] } },
        ...userPrompt(prompt, symmetric).map(text => ({ type: 'text' as const, text })),
        { type: 'text', text: TASK_PROMPT },
        ...(iso ? [{ type: 'text' as const, text: ISO_TASK_PROMPT }] : []),
      ] }],
    }).finalMessage()
    if (response.stop_reason !== 'end_turn') return fail(502, 'Không nhận được kết quả đầy đủ từ dịch vụ phân tích.')
    const text = response.content.filter(block => block.type === 'text').map(block => block.text).join('').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    const result = analysisSchema.safeParse(JSON.parse(text))
    if (!result.success || !result.data.views?.length) return fail(502, 'Không nhận diện được vùng hình chiếu hợp lệ; hãy thử lại hoặc bổ sung mô tả.')
    res.end(JSON.stringify(result.data))
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return fail(503, 'Chưa xác thực API. Kiểm tra cấu hình máy chủ.')
    if (error instanceof Anthropic.RateLimitError) return fail(429, 'Dịch vụ đang giới hạn yêu cầu; thử lại sau.')
    if (error instanceof SyntaxError) return fail(400, 'Dữ liệu JSON không hợp lệ.')
    console.error('Analysis failed:', error instanceof Error ? error.name : 'unknown')
    return fail(502, 'Không thể phân tích ảnh. Kiểm tra kết nối và cấu hình API.')
  }
})
server.listen(43127, '127.0.0.1', () => console.log('API: http://127.0.0.1:43127'))
