import { describe, expect, it } from 'vitest'
import { ISO_TASK_PROMPT, SYSTEM_PROMPT, TASK_PROMPT, isoStandalonePrompt, standalonePrompt, symmetryInstruction, userPrompt } from './prompt'

describe('standalonePrompt', () => {
  it('contains exactly what the backend sends to Claude, so both AIs get the same instructions', () => {
    const text = standalonePrompt('ảnh có hai hình', true)
    expect(text).toContain(SYSTEM_PROMPT)
    expect(text).toContain(TASK_PROMPT)
    for (const part of userPrompt('ảnh có hai hình', true)) expect(text).toContain(part)
  })
  it('follows the symmetry and note options', () => {
    expect(standalonePrompt('', false)).not.toContain('symmetric left to right')
    expect(standalonePrompt('', true)).toContain('symmetric left to right')
    expect(standalonePrompt('', false)).toContain('(không có)')
  })
  it('tells the other AI to return JSON only and that the image is attached separately', () => {
    const text = standalonePrompt('', true)
    expect(text).toContain('đính kèm')
    expect(text).toContain('JSON only.')
  })
})

describe('symmetryInstruction', () => {
  it('is empty when the object is not declared symmetric', () => {
    expect(symmetryInstruction(false)).toBe('')
  })
  it('asks for mirrored measurements but still forbids inventing marks', () => {
    const text = symmetryInstruction(true)
    expect(text).toContain('symmetric left to right')
    expect(text).toContain('mirrored positions')
    expect(text).toContain('only marks actually visible')
    expect(text).toContain('add a warning')
  })
})

describe('isoStandalonePrompt', () => {
  it('is the orthographic prompt plus the isometric rules, with no symmetry option', () => {
    const text = isoStandalonePrompt('ghi chú')
    for (const part of [SYSTEM_PROMPT, TASK_PROMPT, ISO_TASK_PROMPT, 'ghi chú', 'JSON']) expect(text).toContain(part)
    expect(text).not.toContain('symmetric left to right')
  })
  it('asks for one axonometric view and for each edge as its own line', () => {
    expect(ISO_TASK_PROMPT).toContain('axonometric')
    expect(ISO_TASK_PROMPT).toContain('line riêng')
    expect(ISO_TASK_PROMPT).toContain('R15')
  })
})
