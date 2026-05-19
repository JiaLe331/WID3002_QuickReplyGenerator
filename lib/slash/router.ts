import type { Slash } from './parse'
import { runAgent, type ChatTurn } from '@/lib/agent'
import { listEvents } from '@/lib/calendar/store'

export interface EphemeralBubble {
  id: string
  kind: 'text' | 'calendar' | 'error'
  body: string
  createdAt: string
}

function bubble(
  kind: EphemeralBubble['kind'],
  body: string,
): EphemeralBubble {
  return {
    id: crypto.randomUUID(),
    kind,
    body,
    createdAt: new Date().toISOString(),
  }
}

export async function routeSlash(
  s: Slash,
  ctx: { messages: ChatTurn[] },
): Promise<EphemeralBubble> {
  console.log('[routeSlash] start', { cmd: s.cmd, msgs: ctx.messages.length })
  try {
    switch (s.cmd) {
      case 'summarize': {
        const out = await runAgent({ purpose: 'slash:summarize', messages: ctx.messages })
        return bubble('text', out.kind === 'text' ? out.text : '')
      }
      case 'translate': {
        const out = await runAgent({
          purpose: 'slash:translate',
          messages: ctx.messages,
          targetLang: s.arg,
        })
        return bubble('text', out.kind === 'text' ? out.text : '')
      }
      case 'tone': {
        const out = await runAgent({ purpose: 'slash:tone', draft: s.rest, style: s.arg })
        return bubble('text', out.kind === 'text' ? out.text : '')
      }
      case 'calendar': {
        const events = listEvents()
        const body = events.length
          ? events
              .map((e) => `• ${e.title} — ${new Date(e.start).toLocaleString()}`)
              .join('\n')
          : '(no events)'
        return bubble('calendar', body)
      }
      case 'unknown':
        return bubble('error', `Unknown command: /${s.arg}`)
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[routeSlash] threw', err)
    return bubble('error', `Slash command failed: ${msg}`)
  }
}
