import { describe, it, expect } from 'vitest'
import { parseSlash } from '@/lib/slash/parse'

describe('parseSlash', () => {
  it('summarize', () => {
    expect(parseSlash('/summarize')).toEqual({ cmd: 'summarize' })
  })
  it('translate with arg', () => {
    expect(parseSlash('/translate en')).toEqual({ cmd: 'translate', arg: 'en' })
  })
  it('translate defaults to en', () => {
    expect(parseSlash('/translate')).toEqual({ cmd: 'translate', arg: 'en' })
  })
  it('tone with style + text', () => {
    expect(parseSlash('/tone formal hello there')).toEqual({
      cmd: 'tone',
      arg: 'formal',
      rest: 'hello there',
    })
  })
  it('calendar', () => {
    expect(parseSlash('/calendar')).toEqual({ cmd: 'calendar' })
  })
  it('non-slash → null', () => {
    expect(parseSlash('hi')).toBeNull()
  })
  it('unknown slash → unknown', () => {
    expect(parseSlash('/foo')).toEqual({ cmd: 'unknown', arg: 'foo' })
  })
})
