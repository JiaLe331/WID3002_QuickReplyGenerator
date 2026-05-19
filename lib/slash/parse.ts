export type Slash =
  | { cmd: 'summarize' }
  | { cmd: 'translate'; arg: string }
  | { cmd: 'tone'; arg: string; rest: string }
  | { cmd: 'calendar' }
  | { cmd: 'unknown'; arg: string }

export function parseSlash(text: string): Slash | null {
  const m = text.trim().match(/^\/(\w+)(?:\s+(.*))?$/)
  if (!m) return null
  const [, cmd, tail = ''] = m
  switch (cmd) {
    case 'summarize':
      return { cmd: 'summarize' }
    case 'translate':
      return { cmd: 'translate', arg: tail.trim() || 'en' }
    case 'tone': {
      const [style, ...rest] = tail.split(/\s+/)
      return { cmd: 'tone', arg: style || 'casual', rest: rest.join(' ') }
    }
    case 'calendar':
      return { cmd: 'calendar' }
    default:
      return { cmd: 'unknown', arg: cmd }
  }
}
