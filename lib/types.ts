export interface User {
  id: string
  username: string
  is_online: boolean
  last_seen: string
  created_at: string
}

export interface Message {
  id: string
  sender_id: string
  receiver_id: string
  content: string
  is_delivered: boolean
  is_read: boolean
  created_at: string
}

export interface Conversation {
  contact: User
  lastMessage: Message | null
  unreadCount: number
}
