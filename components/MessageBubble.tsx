'use client'

import { Message } from '@/lib/types'

interface MessageBubbleProps {
  message: Message
  isSent: boolean
}

function formatTime(isoString: string): string {
  return new Date(isoString).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function SingleCheckIcon({ color }: { color: string }) {
  return (
    <svg width="14" height="10" viewBox="0 0 14 10" fill="none">
      <path d="M1.5 5L5 8.5L12.5 1.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function DoubleCheckIcon({ color }: { color: string }) {
  return (
    <svg width="18" height="10" viewBox="0 0 18 10" fill="none">
      <path d="M1.5 5L5 8.5L12.5 1.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.5 5L9 8.5L16.5 1.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function TickIcon({ message, isSent }: { message: Message; isSent: boolean }) {
  if (!isSent) return null
  if (message.is_read) return <DoubleCheckIcon color="#60AEFF" />
  if (message.is_delivered) return <DoubleCheckIcon color="#9CA3AF" />
  return <SingleCheckIcon color="#9CA3AF" />
}

export default function MessageBubble({ message, isSent }: MessageBubbleProps) {
  return (
    <div className={`flex ${isSent ? 'justify-end' : 'justify-start'} mb-1`}>
      <div
        className={`max-w-[70%] px-3 py-2 rounded-2xl text-sm shadow-sm ${
          isSent
            ? 'bg-primary text-white rounded-br-sm'
            : 'bg-receivedBg text-gray-800 rounded-bl-sm'
        }`}
      >
        <p className="leading-relaxed break-words">{message.content}</p>
        <div
          className={`flex items-center gap-1 mt-0.5 ${
            isSent ? 'justify-end' : 'justify-start'
          }`}
        >
          <span className={`text-[10px] ${isSent ? 'text-blue-100' : 'text-gray-400'}`}>
            {formatTime(message.created_at)}
          </span>
          <TickIcon message={message} isSent={isSent} />
        </div>
      </div>
    </div>
  )
}
