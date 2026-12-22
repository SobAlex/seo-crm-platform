// Общее ядро API и форматирования корпоративного мессенджера (/chat и FloatingChatWidget).
import { commentDraftToText, mapApiCommentRow, type ApiCommentPayload, type CommentDraft, type TaskComment } from '~/types/task'

export interface ChatPeer {
  id: string
  name: string
  role: string
  avatar: string | null
}

export interface ChatRoomMember {
  userId: string
  name: string
  role: 'ADMIN' | 'MEMBER'
  avatar: string | null
}

export interface ChatRoomRow {
  id: string
  type: 'DIRECT' | 'GROUP'
  title: string
  unreadCount: number
  updatedAt: string
  members: ChatRoomMember[]
  lastMessage: {
    id: string
    senderId: string | null
    author: string
    preview: string
    createdAt: string
  } | null
}

interface ChatMessageResponse extends ApiCommentPayload {
  senderId: string | null
  deletedAt: string | null
}

export interface ChatFeedMessage extends TaskComment {
  mine: boolean
  canRemove: boolean
}

export function fmtChatMsgTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })
}

export function useChat() {
  const { user } = useRole()
  const auth = useAuth()
  const requestIds = new WeakMap<CommentDraft, string>()
  const present = (message: ChatMessageResponse): ChatFeedMessage => ({
    ...mapApiCommentRow(message, user.value.name),
    mine: message.senderId === auth.user.value?.id,
    canRemove: !message.deletedAt && message.senderId === auth.user.value?.id
  })

  const fetchUnreadCount = async (): Promise<number> => {
    const data = await crmFetch<{ unreadCount: number }>('/api/chat/unread-count', { credentials: 'include' })
    return Number(data.unreadCount) || 0
  }

  const fetchPeers = () => crmFetch<ChatPeer[]>('/api/chat/peers', { credentials: 'include' })

  const fetchRooms = () => crmFetch<ChatRoomRow[]>('/api/chat/rooms', { credentials: 'include' })

  const openDirectRoom = (targetUserId: string) =>
    crmFetch<ChatRoomRow>('/api/chat/rooms/direct', {
      method: 'POST',
      credentials: 'include',
      body: { targetUserId }
    })

  const createGroupRoom = (title: string, memberIds: string[]) =>
    crmFetch<ChatRoomRow>('/api/chat/rooms/group', {
      method: 'POST',
      credentials: 'include',
      body: { title, memberIds }
    })

  const updateGroupRoom = (roomId: string, payload: { title?: string; memberIds?: string[] }) =>
    crmFetch<ChatRoomRow>(`/api/chat/rooms/${encodeURIComponent(roomId)}`, {
      method: 'PATCH',
      credentials: 'include',
      body: payload
    })

  const fetchRoomMessages = async (roomId: string, before?: string | null) => {
    const res = await crmFetch<{ room: ChatRoomRow; messages: ChatMessageResponse[]; before: string | null }>(
      `/api/chat/rooms/${encodeURIComponent(roomId)}/messages`,
      { credentials: 'include', query: { before: before || undefined } }
    )
    return {
      room: res.room,
      messages: res.messages.map(present), before: res.before
    }
  }

  const sendRoomMessage = async (roomId: string, d: CommentDraft): Promise<ChatFeedMessage | null> => {
    const text = (d.html || '').trim() || commentDraftToText(d, d.files.length ? 'Вложение' : '')
    const attachments = d.files
      .filter(f => f.url)
      .map(f => ({ name: f.name, url: f.url!, size: f.size, mimeType: f.mimeType }))
    if (!text && !attachments.length) return null
    const requestId = requestIds.get(d) ?? crypto.randomUUID()
    requestIds.set(d, requestId)
    const saved = await crmFetch<ChatMessageResponse>(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
      method: 'POST',
      credentials: 'include',
      body: { text, attachments, requestId }
    })
    return present(saved)
  }

  const removeRoomMessage = (roomId: string, id: string) =>
    crmFetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(id)}`, { method: 'DELETE' })

  const notifyChatRefresh = () => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('chat:refresh'))
  }

  return {
    fetchUnreadCount,
    fetchPeers,
    fetchRooms,
    openDirectRoom,
    createGroupRoom,
    updateGroupRoom,
    fetchRoomMessages,
    sendRoomMessage,
    removeRoomMessage,
    notifyChatRefresh
  }
}
