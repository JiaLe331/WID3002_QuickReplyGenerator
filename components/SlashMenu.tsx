'use client'

export interface SlashCommand {
  cmd: string
  hint: string
  description: string
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { cmd: 'summarize', hint: '/summarize', description: 'Summarize the conversation' },
  { cmd: 'translate', hint: '/translate <lang>', description: 'Translate the last received message (en, ms, zh, …)' },
  { cmd: 'tone', hint: '/tone <style> <text>', description: 'Rewrite text in a tone (casual, formal, playful, apologetic)' },
  { cmd: 'calendar', hint: '/calendar', description: 'Show your upcoming events' },
]
