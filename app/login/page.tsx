'use client'

export const dynamic = 'force-dynamic'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

interface PresetUser {
  id: string
  username: string
}

const PRESET_USERS: PresetUser[] = [
  { id: '00000000-0000-0000-0000-000000000001', username: 'Shi Han' },
  { id: '00000000-0000-0000-0000-000000000002', username: 'Hao Wen' },
  { id: '00000000-0000-0000-0000-000000000003', username: 'Zi Yang' },
  { id: '00000000-0000-0000-0000-000000000004', username: 'Jia Le' },
]

const AVATAR_COLORS = [
  'bg-blue-500',
  'bg-violet-500',
  'bg-emerald-500',
  'bg-rose-500',
]

function getInitials(username: string): string {
  return username
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

export default function LoginPage() {
  const router = useRouter()
  const [loadingId, setLoadingId] = useState<string | null>(null)

  async function handleLogin(user: PresetUser) {
    setLoadingId(user.id)
    await supabase
      .from('users')
      .update({ is_online: true, last_seen: new Date().toISOString() })
      .eq('id', user.id)
    sessionStorage.setItem('chatnow_user', JSON.stringify(user))
    router.push('/chat')
  }

  return (
    <div className="min-h-screen bg-chatBg flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-primary rounded-2xl mb-4 shadow-lg shadow-primary/30">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-gray-900">ChatNow</h1>
          <p className="text-gray-500 mt-1">Choose your account to continue</p>
        </div>

        {/* User cards */}
        <div className="grid grid-cols-2 gap-4">
          {PRESET_USERS.map((user, index) => (
            <button
              key={user.id}
              onClick={() => handleLogin(user)}
              disabled={loadingId !== null}
              className="bg-white rounded-2xl p-6 flex flex-col items-center gap-3 shadow-sm border border-gray-100 hover:shadow-md hover:border-primary/20 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <div className={`w-16 h-16 rounded-full ${AVATAR_COLORS[index]} flex items-center justify-center text-white text-xl font-bold`}>
                {loadingId === user.id ? (
                  <svg className="animate-spin w-6 h-6" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                ) : (
                  getInitials(user.username)
                )}
              </div>
              <span className="font-semibold text-gray-800 text-sm">{user.username}</span>
            </button>
          ))}
        </div>

        <p className="text-center text-xs text-gray-400 mt-8">
          ChatNow — NLP Quick Reply Demo
        </p>
      </div>
    </div>
  )
}
