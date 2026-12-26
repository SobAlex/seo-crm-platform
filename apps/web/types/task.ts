// Лента задачи (task.html): комментарии, системные события, вложения и списанное время.

export interface TaskFile {
  id?: string
  name: string
  size?: number
  mimeType?: string
  /** URL загруженного файла (`/uploads/...`) или dataURL. */
  url?: string
}

export function isImageFile(f: Pick<TaskFile, 'name' | 'url' | 'mimeType'>): boolean {
  if (f.mimeType?.startsWith('image/')) return true
  if (f.url && /^data:image\//i.test(f.url)) return true
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name || '') || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.url || '')
}

export interface TaskComment {
  id: string
  /** Момент создания (ms) у сообщений сессии; у seed время берётся из time / text. */
  ts?: number
  system?: boolean
  tone?: 'amber' | 'green'
  /** Текст системного события (доверенный HTML). */
  text?: string
  author?: string
  initials?: string
  dark?: boolean
  role?: string
  time?: string
  hours?: number
  /** Очищенный HTML комментария. */
  html?: string
  files?: TaskFile[]
  report?: boolean
  remark?: boolean
}

/** SEOApp.comments прототипа: свои комментарии и переключатели «В отчёт» у seed. */
export interface CommentStore {
  items: TaskComment[]
  flags: Record<string, boolean>
}

export interface CommentDraft {
  html: string
  files: TaskFile[]
  hours: number
  report: boolean
}

export interface ReasonOptions {
  title?: string
  sub?: string
  placeholder?: string
  ok?: string
}

export const COMMENTS_KEY = 'seo_task_comments_1'

export const esc = (s: unknown) =>
  String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export interface ApiCommentPayload {
  id: string
  text: string
  isInReport?: boolean
  hours?: number | null
  attachments?: { id?: string; name: string; url: string; mimeType?: string; size?: number }[] | null
  createdAt: string
  author?: string | null
}

export interface InternalCommentCard {
  kind: 'client' | 'task'
  to: string
  label: string
}

const URL_MATCH_RE = /((?:https?:\/\/[^\s<>"']+|(?<![\w/:])\/(?:clients|projects|tasks|reports|brief)\/[^\s<>"']*))/gi

function toAnchorHtml(rawUrl: string): string {
  let url = rawUrl
  let trailing = ''
  while (/[.,)!?;:]$/.test(url)) {
    trailing = url.slice(-1) + trailing
    url = url.slice(0, -1)
  }
  if (!url) return rawUrl
  const internal = url.startsWith('/') || /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(url)
  const attrs = internal ? '' : ' target="_blank" rel="noopener"'
  return `<a href="${url}"${attrs} class="text-accent hover:underline break-all">${url}</a>${trailing}`
}

/** Экранирует HTML и превращает URL (включая ссылки #comment-...) в кликабельные ссылки. */
export function linkifyText(raw: string): string {
  return esc(raw)
    .replace(URL_MATCH_RE, match => toAnchorHtml(match))
    .replace(/\n/g, '<br>')
}

/** Безопасно санитизирует Rich-Text HTML (жирный, курсив, списки, ссылки, эмодзи, переносы). */
export function sanitizeRichHtml(raw: string): string {
  const withoutDangerous = String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*\/?>/gi, '')

  let out = withoutDangerous.replace(/<\/?([a-zA-Z0-9]+)(\s[^>]*)?>/g, (full, rawTag: string, rawAttrs = '') => {
    const tag = rawTag.toLowerCase()
    const isClose = full.startsWith('</')
    if (!['b', 'strong', 'i', 'em', 'ul', 'ol', 'li', 'br', 'p', 'a'].includes(tag)) return ''
    if (isClose) return tag === 'br' ? '' : `</${tag}>`
    if (tag !== 'a') return `<${tag}>`
    const hrefMatch = rawAttrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim()
    if (!/^(https?:\/\/|mailto:|\/)/i.test(href)) return '<a>'
    const safeHref = esc(href)
    const internal = href.startsWith('/') || /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(href)
    return internal
      ? `<a href="${safeHref}" class="text-accent hover:underline break-all">`
      : `<a href="${safeHref}" target="_blank" rel="noopener" class="text-accent hover:underline break-all">`
  })

  // Подсвечиваем «голые» URL, не находящиеся внутри уже существующего <a>...</a>.
  out = out
    .split(/(<a\b[^>]*>[\s\S]*?<\/a>|<[^>]+>)/gi)
    .map(part => (part.startsWith('<') ? part : part.replace(URL_MATCH_RE, match => toAnchorHtml(match))))
    .join('')

  return out
}

export function renderSafeMessageHtml(raw: string): string {
  const text = String(raw || '')
  if (/<\/?(?:b|strong|i|em|ul|ol|li|a|p|br)\b/i.test(text)) {
    return sanitizeRichHtml(text)
  }
  return linkifyText(text)
}

/** Распознаёт внутренние deep-link ссылки на комментарии в карточке клиента или задачи. */
export function extractInternalCommentCards(raw: string): InternalCommentCard[] {
  const seen = new Set<string>()
  const cards: InternalCommentCard[] = []
  const re = /(?:https?:\/\/[^\s<>"']*)?(\/(clients|tasks)\/([a-zA-Z0-9_-]+)#comment-([a-zA-Z0-9_-]+))/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(String(raw || ''))) !== null) {
    const to = m[1]!
    const kind = m[2]!.toLowerCase() === 'clients' ? 'client' : 'task'
    if (seen.has(to)) continue
    seen.add(to)
    cards.push({
      kind,
      to,
      label: kind === 'client' ? 'Комментарий в карточке клиента' : 'Комментарий в задаче'
    })
  }
  return cards
}

export function initialsOf(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '??'
  return parts.slice(0, 2).map(p => p[0]!.toUpperCase()).join('')
}

export function fmtCommentTime(iso?: string): string {
  const d = iso ? new Date(iso) : new Date()
  if (Number.isNaN(d.getTime())) return stamp(new Date())
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${dd}.${mm}, ${hh}:${min}`
}

export function commentDraftToText(d: CommentDraft, fallback = ''): string {
  const withNewlines = (d.html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return withNewlines || fallback
}

export function mapApiCommentRow(c: ApiCommentPayload, currentUserName = ''): TaskComment {
  const authorName = c.author?.trim() || 'Сотрудник'
  return {
    id: c.id,
    ts: c.createdAt ? new Date(c.createdAt).getTime() : Date.now(),
    author: authorName,
    initials: initialsOf(authorName),
    dark: Boolean(currentUserName && authorName === currentUserName),
    time: fmtCommentTime(c.createdAt),
    hours: c.hours ?? undefined,
    html: renderSafeMessageHtml(c.text),
    files: (c.attachments ?? []).map((a, idx) => ({
      id: a.id || `${c.id}-${idx}`,
      name: a.name,
      url: a.url,
      mimeType: a.mimeType,
      size: a.size
    })),
    report: Boolean(c.isInReport)
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
/** Демо-дата ленты: «18.06, ЧЧ:ММ». */
export const stamp = (d: Date) => `18.06, ${pad(d.getHours())}:${pad(d.getMinutes())}`

const hoursFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
export const fmtH = (hours: number) => hoursFormat.format(hours) + ' ч'

export { fmtFileSize as fmtSize } from '~/composables/useFormatters'

/** «ДД.ММ, ЧЧ:ММ» → ms (демо-год 2025) для хронологии ленты. */
export function parseStamp(s?: string): number {
  const m = String(s || '').match(/(\d{1,2})\.(\d{1,2}),?\s*(\d{1,2}):(\d{2})/)
  if (!m) return 0
  return Date.UTC(2025, Number(m[2]) - 1, Number(m[1]), Number(m[3]), Number(m[4]))
}

export function sortKey(c: TaskComment): number {
  if (c.ts != null && !Number.isNaN(c.ts)) return Number(c.ts)
  if (c.time) return parseStamp(c.time)
  if (c.system && c.text) return parseStamp(c.text)
  return 0
}
