/**
 * Автопрокрутка к комментарию по URL-хэшу `#comment-<id>` и удержание подсветки
 * до наведения курсора мыши (`mouseenter`) или касания (`touchstart`).
 */
let ackTimer: ReturnType<typeof setTimeout> | null = null

function cancelAckTimer() {
  if (ackTimer) {
    clearTimeout(ackTimer)
    ackTimer = null
  }
}

export function acknowledgeCommentHighlight(targetId?: string | null, delayMs = 300) {
  const highlightedCommentId = useState<string | null>('comment-highlight:id', () => null)
  if (!highlightedCommentId.value) return
  if (targetId && highlightedCommentId.value !== targetId) return
  if (ackTimer) return
  const expectedId = highlightedCommentId.value
  ackTimer = setTimeout(() => {
    if (highlightedCommentId.value === expectedId) {
      highlightedCommentId.value = null
    }
    ackTimer = null
  }, delayMs)
}

export function useCommentHighlight() {
  const route = useRoute()
  const highlightedCommentId = useState<string | null>('comment-highlight:id', () => null)
  let lastFocusedId: string | null = null

  async function focusHashComment(hash = route.hash) {
    const match = String(hash || '').match(/^#comment-(.+)$/)
    if (!match?.[1]) return
    const targetId = decodeURIComponent(match[1])
    await nextTick()
    if (typeof document === 'undefined') return
    const el = document.getElementById(`comment-${targetId}`)
    if (!el) return
    cancelAckTimer()
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    lastFocusedId = targetId
    highlightedCommentId.value = targetId
  }

  watch(() => route.hash, (nextHash) => {
    const hash = String(nextHash || '')
    if (!/^#comment-.+$/.test(hash)) {
      cancelAckTimer()
      if (lastFocusedId && highlightedCommentId.value === lastFocusedId) {
        highlightedCommentId.value = null
      }
      return
    }
    void focusHashComment(hash)
  })

  onBeforeUnmount(() => {
    cancelAckTimer()
    if (lastFocusedId && highlightedCommentId.value === lastFocusedId) {
      highlightedCommentId.value = null
    }
  })

  return {
    highlightedCommentId,
    focusHashComment,
    acknowledgeHighlight: acknowledgeCommentHighlight
  }
}
