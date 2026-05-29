'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { SlidersHorizontal, CalendarDays, BarChart3, LogOut } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { User, Message, Conversation } from '@/lib/types'
import OnlineIndicator from './OnlineIndicator'

interface SidebarProps {
  currentUser: User
}

const AVATAR_COLORS = [
  'bg-blue-500',
  'bg-violet-500',
  'bg-emerald-500',
  'bg-rose-500',
]

// Stable color per user based on username first char
function avatarColor(username: string): string {
  const index = username.charCodeAt(0) % AVATAR_COLORS.length
  return AVATAR_COLORS[index]
}

function getInitials(username: string): string {
  return username
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

function formatConversationTime(isoString: string): string {
  const date = new Date(isoString)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000)
  if (diffDays < 7) return date.toLocaleDateString('en-GB', { weekday: 'short' })
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' })
}

export default function Sidebar({ currentUser }: SidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await supabase
        .from('users')
        .update({ is_online: false, last_seen: new Date().toISOString() })
        .eq('id', currentUser.id)
    } catch (err) {
      console.warn('[signout] could not mark offline', err)
    }
    sessionStorage.removeItem('chatnow_user')
    router.push('/login')
  }

  useEffect(() => {
    async function loadConversations() {
      const { data: users } = await supabase
        .from('users')
        .select('*')
        .neq('id', currentUser.id)

      if (!users) return

      const convos = await Promise.all(
        users.map(async (contact: User) => {
          const { data: messages } = await supabase
            .from('messages')
            .select('*')
            .or(
              `and(sender_id.eq.${currentUser.id},receiver_id.eq.${contact.id}),and(sender_id.eq.${contact.id},receiver_id.eq.${currentUser.id})`
            )
            .order('created_at', { ascending: false })
            .limit(1)

          const { count } = await supabase
            .from('messages')
            .select('*', { count: 'exact', head: true })
            .eq('sender_id', contact.id)
            .eq('receiver_id', currentUser.id)
            .eq('is_read', false)

          return {
            contact,
            lastMessage: messages?.[0] ?? null,
            unreadCount: count ?? 0,
          } as Conversation
        })
      )

      convos.sort((a, b) => {
        const aTime = a.lastMessage?.created_at ?? a.contact.created_at
        const bTime = b.lastMessage?.created_at ?? b.contact.created_at
        return new Date(bTime).getTime() - new Date(aTime).getTime()
      })

      setConversations(convos)
    }

    loadConversations()

    // Subscribe to incoming messages
    const msgChannel = supabase
      .channel('sidebar-messages')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `receiver_id=eq.${currentUser.id}`,
        },
        (payload) => {
          const newMsg = payload.new as Message
          const isViewing = pathname === `/chat/${newMsg.sender_id}`
          setConversations((prev) =>
            prev
              .map((conv) => {
                if (conv.contact.id !== newMsg.sender_id) return conv
                return {
                  ...conv,
                  lastMessage: newMsg,
                  unreadCount: isViewing ? 0 : conv.unreadCount + 1,
                }
              })
              .sort((a, b) => {
                const aTime = a.lastMessage?.created_at ?? a.contact.created_at
                const bTime = b.lastMessage?.created_at ?? b.contact.created_at
                return new Date(bTime).getTime() - new Date(aTime).getTime()
              })
          )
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
          setConversations((prev) =>
            prev.map((conv) => {
              if (
                conv.lastMessage?.id === updated.id
              ) {
                return { ...conv, lastMessage: updated }
              }
              return conv
            })
          )
        }
      )
      .subscribe()

    // Subscribe to user presence changes
    const userChannel = supabase
      .channel('sidebar-users')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'users' },
        (payload) => {
          const updatedUser = payload.new as User
          setConversations((prev) =>
            prev.map((conv) =>
              conv.contact.id === updatedUser.id
                ? { ...conv, contact: updatedUser }
                : conv
            )
          )
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(msgChannel)
      supabase.removeChannel(userChannel)
    }
  }, [currentUser.id, pathname])

  const initials = getInitials(currentUser.username)

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Header */}
      <div className="px-4 py-4 border-b border-gray-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className={`w-8 h-8 rounded-full ${avatarColor(currentUser.username)} flex items-center justify-center text-white text-xs font-bold flex-shrink-0`}>
            {initials}
          </div>
          <span className="font-bold text-gray-900 text-lg">ChatNow</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 bg-onlineDot rounded-full" />
          <span className="text-xs text-gray-500">{currentUser.username}</span>
        </div>
      </div>

      {/* Conversation list */}
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {conversations.length === 0 ? (
          <div className="p-6 text-center text-gray-400 text-sm">No contacts yet</div>
        ) : (
          conversations.map((conv) => {
            const isActive = pathname === `/chat/${conv.contact.id}`
            return (
              <Link
                key={conv.contact.id}
                href={`/chat/${conv.contact.id}`}
                className={`flex items-center gap-3 px-4 py-3 hover:bg-gray-50 cursor-pointer transition-colors duration-150 ${
                  isActive ? 'bg-blue-50 border-r-2 border-primary' : ''
                }`}
              >
                {/* Avatar */}
                <div className="relative flex-shrink-0">
                  <div className={`w-12 h-12 rounded-full ${avatarColor(conv.contact.username)} flex items-center justify-center text-white font-bold`}>
                    {getInitials(conv.contact.username)}
                  </div>
                  <OnlineIndicator isOnline={conv.contact.is_online} />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-gray-900 text-sm truncate">
                      {conv.contact.username}
                    </span>
                    {conv.lastMessage && (
                      <span className="text-xs text-gray-400 flex-shrink-0 ml-1">
                        {formatConversationTime(conv.lastMessage.created_at)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between mt-0.5">
                    <p className="text-xs text-gray-500 truncate">
                      {conv.lastMessage
                        ? conv.lastMessage.sender_id === currentUser.id
                          ? `You: ${conv.lastMessage.content}`
                          : conv.lastMessage.content
                        : 'No messages yet'}
                    </p>
                    {conv.unreadCount > 0 && (
                      <span className="ml-1 flex-shrink-0 bg-primary text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center">
                        {conv.unreadCount > 9 ? '9+' : conv.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            )
          })
        )}
      </div>

      {/* Footer — settings nav + sign out */}
      <div className="flex items-center gap-1 border-t border-gray-100 p-2">
        {[
          { href: '/settings/models', icon: SlidersHorizontal, label: 'Models' },
          { href: '/settings/calendar', icon: CalendarDays, label: 'Calendar' },
          { href: '/settings/eval', icon: BarChart3, label: 'Eval' },
        ].map(({ href, icon: Icon, label }) => {
          const active = pathname.startsWith(href)
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-blue-50 text-primary'
                  : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          )
        })}
        <button
          onClick={handleSignOut}
          disabled={signingOut}
          className="flex flex-1 flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] font-medium text-gray-600 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-60"
          title="Sign out"
        >
          <LogOut className="h-4 w-4" />
          {signingOut ? '…' : 'Sign out'}
        </button>
      </div>
    </div>
  )
}
