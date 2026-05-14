'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { User } from '@/lib/types'
import Sidebar from '@/components/Sidebar'

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [currentUser, setCurrentUser] = useState<User | null>(null)

  useEffect(() => {
    const stored = sessionStorage.getItem('chatnow_user')
    if (!stored) {
      router.push('/login')
      return
    }
    const user = JSON.parse(stored) as User
    setCurrentUser(user)

    supabase
      .from('users')
      .update({ is_online: true, last_seen: new Date().toISOString() })
      .eq('id', user.id)

    const handleUnload = () => {
      // Best-effort: may not complete before page closes
      supabase
        .from('users')
        .update({ is_online: false, last_seen: new Date().toISOString() })
        .eq('id', user.id)
        .then(() => {})
    }

    window.addEventListener('beforeunload', handleUnload)
    return () => window.removeEventListener('beforeunload', handleUnload)
  }, [router])

  // Determine if a conversation is open (for mobile responsive toggling)
  const isConversationOpen = pathname !== '/chat'

  if (!currentUser) {
    return (
      <div className="flex h-screen items-center justify-center bg-chatBg">
        <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <div className="flex h-screen overflow-hidden bg-white">
      {/* Sidebar — hidden on mobile when conversation is open */}
      <div className={`flex-shrink-0 w-full md:w-80 border-r border-gray-100 ${isConversationOpen ? 'hidden md:flex' : 'flex'} flex-col`}>
        <Sidebar currentUser={currentUser} />
      </div>

      {/* Main chat area */}
      <main className={`flex-1 overflow-hidden ${isConversationOpen ? 'flex' : 'hidden md:flex'} flex-col`}>
        {children}
      </main>
    </div>
  )
}
