'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { User, Message } from '@/lib/types'
import MessageBubble from '@/components/MessageBubble'
import ChatNowSuggestions from '@/components/ChatNowSuggestions'
import OnlineIndicator from '@/components/OnlineIndicator'
import EphemeralBubble from '@/components/EphemeralBubble'
import ModelStatusBadge from '@/components/ModelStatusBadge'
import { SLASH_COMMANDS, type SlashCommand } from '@/components/SlashMenu'
import { parseSlash } from '@/lib/slash/parse'
import { routeSlash, type EphemeralBubble as EBubble } from '@/lib/slash/router'
import type { ChatTurn } from '@/lib/agent'

interface ChatPageProps {
  params: { userId: string }
}

function getInitials(username: string): string {
  return username
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

function formatDateLabel(dateString: string): string {
  const date = new Date(dateString)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return 'Today'
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return date.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })
}

function groupMessagesByDate(messages: Message[]): Map<string, Message[]> {
  const map = new Map<string, Message[]>()
  for (const msg of messages) {
    const key = new Date(msg.created_at).toDateString()
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(msg)
  }
  return map
}

const AVATAR_COLORS = ['bg-blue-500', 'bg-violet-500', 'bg-emerald-500', 'bg-rose-500']
function avatarColor(username: string): string {
  return AVATAR_COLORS[username.charCodeAt(0) % AVATAR_COLORS.length]
}

export default function ChatPage({ params }: ChatPageProps) {
  const { userId } = params
  const router = useRouter()
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [contact, setContact] = useState<User | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [inputText, setInputText] = useState('')
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [sending, setSending] = useState(false)
  const [ephemerals, setEphemerals] = useState<EBubble[]>([])
  const [slashBusy, setSlashBusy] = useState(false)
  const [slashIndex, setSlashIndex] = useState(0)

  // Auto-scroll on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const markMessagesRead = useCallback(async (msgs: Message[], senderId: string, receiverId: string) => {
    const unreadIds = msgs
      .filter((m) => m.sender_id === senderId && m.receiver_id === receiverId && !m.is_read)
      .map((m) => m.id)
    if (unreadIds.length > 0) {
      await supabase.from('messages').update({ is_read: true, is_delivered: true }).in('id', unreadIds)
    }
  }, [])

  useEffect(() => {
    const stored = sessionStorage.getItem('chatnow_user')
    if (!stored) { router.push('/login'); return }
    const user = JSON.parse(stored) as User
    setCurrentUser(user)

    async function init() {
      // Fetch contact info
      const { data: contactData } = await supabase
        .from('users')
        .select('*')
        .eq('id', userId)
        .single()
      if (contactData) setContact(contactData)

      // Fetch message history
      const { data: msgData } = await supabase
        .from('messages')
        .select('*')
        .or(
          `and(sender_id.eq.${user.id},receiver_id.eq.${userId}),and(sender_id.eq.${userId},receiver_id.eq.${user.id})`
        )
        .order('created_at', { ascending: true })
      const msgs = msgData ?? []
      setMessages(msgs)

      // Show suggestions whenever there's any chat history (was: only after
      // receiving a message). Keeps the pill bar visible so the user can see
      // the agent working.
      if (msgs.length > 0) setShowSuggestions(true)

      // Mark all incoming messages as read
      await markMessagesRead(msgs, userId, user.id)
    }

    init()

    // Realtime: new incoming messages
    const chatChannel = supabase
      .channel(`chat-${[user.id, userId].sort().join('-')}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `receiver_id=eq.${user.id}`,
        },
        async (payload) => {
          const newMsg = payload.new as Message
          if (newMsg.sender_id !== userId) return
          setMessages((prev) => [...prev, newMsg])
          setShowSuggestions(true)
          // Mark as read immediately — chat is open
          await supabase
            .from('messages')
            .update({ is_read: true, is_delivered: true })
            .eq('id', newMsg.id)
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          const updated = payload.new as Message
          setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
        }
      )
      .subscribe()

    // Realtime: contact online status
    const contactChannel = supabase
      .channel(`contact-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${userId}`,
        },
        (payload) => setContact(payload.new as User)
      )
      .subscribe()

    return () => {
      supabase.removeChannel(chatChannel)
      supabase.removeChannel(contactChannel)
    }
  }, [userId, router, markMessagesRead])

  async function sendMessage() {
    if (!inputText.trim() || !currentUser || sending || slashBusy) return
    let content = inputText.trim()

    // If the user typed a slash-prefix that uniquely matches one command (e.g.
    // /su -> /summarize), auto-complete it before routing. Mirrors the menu's
    // behaviour when the user clicks Send instead of pressing Enter.
    const isSlashPrefix = content.startsWith('/') && !content.includes(' ')
    if (isSlashPrefix) {
      const typed = content.slice(1).toLowerCase()
      const matches = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(typed))
      if (matches.length === 1) {
        const c = matches[0]
        const needsArg = c.cmd === 'translate' || c.cmd === 'tone'
        if (needsArg) {
          // Fill the input and wait for the user to add the argument.
          setInputText(`/${c.cmd} `)
          return
        }
        content = `/${c.cmd}`
      }
    }

    // Slash commands: handled locally, never inserted into Supabase.
    const slash = parseSlash(content)
    console.log('[sendMessage] input parsed', { content, slash })
    if (slash) {
      setInputText('')
      setSlashBusy(true)
      try {
        const turns: ChatTurn[] = messages.map((m) => ({
          speaker: m.sender_id === currentUser.id ? currentUser.username : contact!.username,
          text: m.content,
        }))
        console.log('[sendMessage] routing slash', { cmd: slash.cmd, turns: turns.length })
        const bubble = await routeSlash(slash, { messages: turns })
        console.log('[sendMessage] slash result', bubble)
        if (slash.cmd === 'tone' && bubble.kind === 'text') {
          // /tone replaces the draft in the input instead of rendering a bubble.
          setInputText(bubble.body)
        } else {
          setEphemerals((prev) => [...prev, bubble])
        }
      } finally {
        setSlashBusy(false)
      }
      return
    }

    setSending(true)
    setInputText('')

    // Optimistic insert
    const optimisticId = crypto.randomUUID()
    const optimistic: Message = {
      id: optimisticId,
      sender_id: currentUser.id,
      receiver_id: userId,
      content,
      is_delivered: false,
      is_read: false,
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optimistic])

    const { data, error } = await supabase
      .from('messages')
      .insert({ sender_id: currentUser.id, receiver_id: userId, content })
      .select()
      .single()

    if (!error && data) {
      setMessages((prev) => prev.map((m) => (m.id === optimisticId ? data : m)))
    }
    setSending(false)
  }

  // Filter slash commands by what the user has typed after `/`.
  const slashTyping = inputText.trimStart().startsWith('/') && !inputText.includes(' ')
  const slashFiltered = slashTyping
    ? SLASH_COMMANDS.filter((c) =>
        c.cmd.startsWith(inputText.trimStart().slice(1).toLowerCase()),
      )
    : []

  function pickSlashCommand(c: SlashCommand) {
    // For commands that take args, leave a trailing space; otherwise submit immediately.
    const needsArg = c.cmd === 'translate' || c.cmd === 'tone'
    setInputText(needsArg ? `/${c.cmd} ` : `/${c.cmd}`)
    if (!needsArg) {
      // small defer so React commits the input value first
      setTimeout(() => sendMessage(), 0)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (slashTyping && slashFiltered.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSlashIndex((i) => (i + 1) % slashFiltered.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSlashIndex((i) => (i - 1 + slashFiltered.length) % slashFiltered.length)
        return
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault()
        pickSlashCommand(slashFiltered[slashIndex] ?? slashFiltered[0])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setInputText('')
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    setInputText(e.target.value)
    setSlashIndex(0)
  }

  if (!currentUser || !contact) {
    return (
      <div className="flex h-full items-center justify-center bg-chatBg">
        <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    )
  }

  const grouped = groupMessagesByDate(messages)

  return (
    <div className="flex flex-col h-full bg-chatBg">
      {/* Chat header */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 flex items-center gap-3 flex-shrink-0 shadow-sm">
        {/* Back button (mobile) */}
        <Link href="/chat" className="md:hidden p-1 -ml-1 text-gray-500 hover:text-gray-800 cursor-pointer">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 5l-7 7 7 7" />
          </svg>
        </Link>

        <div className="relative flex-shrink-0">
          <div className={`w-10 h-10 rounded-full ${avatarColor(contact.username)} flex items-center justify-center text-white font-bold text-sm`}>
            {getInitials(contact.username)}
          </div>
          <OnlineIndicator isOnline={contact.is_online} />
        </div>

        <div>
          <p className="font-semibold text-gray-900">{contact.username}</p>
          <p className="text-xs text-gray-400">
            {contact.is_online
              ? 'Online'
              : `Last seen ${new Date(contact.last_seen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`}
          </p>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <ModelStatusBadge />
          <Link href="/settings/models" className="text-xs text-gray-400 hover:text-gray-700">
            Settings
          </Link>
        </div>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 scrollbar-thin">
        {messages.length === 0 && (
          <div className="text-center text-gray-400 text-sm mt-8">
            No messages yet. Say hello!
          </div>
        )}
        {Array.from(grouped.entries()).map(([dateKey, msgs]) => (
          <div key={dateKey}>
            {/* Date separator */}
            <div className="flex items-center gap-3 my-4">
              <div className="flex-1 h-px bg-gray-200" />
              <span className="text-xs text-gray-400 bg-chatBg px-2 font-medium">
                {formatDateLabel(msgs[0].created_at)}
              </span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>

            {msgs.map((msg) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                isSent={msg.sender_id === currentUser.id}
              />
            ))}
          </div>
        ))}
        {ephemerals.map((b) => (
          <EphemeralBubble key={b.id} b={b} />
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="bg-white border-t border-gray-100 px-4 py-3 flex-shrink-0">
        {showSuggestions && (
          <ChatNowSuggestions
            messages={messages.map((m) => ({
              speaker: m.sender_id === currentUser.id ? currentUser.username : contact.username,
              text: m.content,
            }))}
            replyAs={currentUser.username}
            onSelect={(text) => setInputText(text)}
          />
        )}
        {slashBusy && (
          <div className="text-xs text-gray-500 mb-2">
            Running slash command locally…
          </div>
        )}
        {slashTyping && slashFiltered.length > 0 && (
          <div role="listbox" aria-label="Slash commands"
               className="mb-2 rounded-lg border bg-white shadow-md overflow-hidden text-sm">
            {slashFiltered.map((c, i) => (
              <button
                type="button"
                role="option"
                aria-selected={i === slashIndex}
                key={c.cmd}
                onMouseEnter={() => setSlashIndex(i)}
                onClick={() => pickSlashCommand(c)}
                className={`w-full text-left px-3 py-2 flex items-baseline gap-3 hover:bg-blue-50 ${
                  i === slashIndex ? 'bg-blue-50' : ''
                }`}
              >
                <span className="font-mono text-primary font-medium whitespace-nowrap">
                  {c.hint}
                </span>
                <span className="text-gray-500 text-xs truncate">{c.description}</span>
              </button>
            ))}
            <div className="px-3 py-1.5 text-[10px] text-gray-400 border-t bg-gray-50">
              ↑↓ navigate · Tab/Enter pick · Esc cancel
            </div>
          </div>
        )}
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="Type a message..."
            className="flex-1 bg-gray-100 rounded-full px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30 transition-all"
          />
          <button
            onClick={sendMessage}
            disabled={!inputText.trim() || sending}
            aria-label="Send message"
            className="w-10 h-10 bg-primary rounded-full flex items-center justify-center text-white disabled:opacity-40 hover:bg-blue-600 active:scale-95 transition-all duration-150 cursor-pointer flex-shrink-0"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
