// Общее состояние плавающего виджета чата (useState): сохраняет открытие окна,
// активный диалог и маршрут возврата при переходе между мини-чатом и страницей /chat.

export function isChatPath(path: string | null | undefined): boolean {
  if (!path) return false
  const pathname = path.split('?')[0]?.split('#')[0] || ''
  return pathname === '/chat' || pathname.startsWith('/chat/')
}

export function useChatWidget() {
  const isOpen = useState<boolean>('chat-widget:open', () => false)
  const activeRoomId = useState<string | null>('chat-widget:active-room-id', () => null)
  const returnToPath = useState<string | null>('chat-widget:return-to-path', () => null)

  function openWidget(roomId: string | null = activeRoomId.value) {
    activeRoomId.value = roomId || null
    isOpen.value = true
  }

  function closeWidget() {
    isOpen.value = false
  }

  function rememberReturnPath(fullPath: string) {
    if (!isChatPath(fullPath)) {
      returnToPath.value = fullPath
    }
  }

  function consumeReturnPath(): string | null {
    const target = returnToPath.value
    returnToPath.value = null
    return target && !isChatPath(target) ? target : null
  }

  return {
    isOpen,
    activeRoomId,
    returnToPath,
    openWidget,
    closeWidget,
    rememberReturnPath,
    consumeReturnPath
  }
}
