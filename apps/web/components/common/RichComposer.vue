<script setup lang="ts">
// Единая форма ввода сообщений: Rich-Text (B, I, •, 1., ссылка), эмодзи-пикер, файлы, ⌘V/Ctrl+V скриншоты,
// опциональное списание времени и тумблер «Пометить для отчёта».
import { esc, isImageFile, stamp, type CommentDraft, type TaskFile } from '~/types/task'

const props = withDefaults(defineProps<{
  canWrite?: boolean
  showReportToggle?: boolean
  canReport?: boolean
  showTime?: boolean
  canTrack?: boolean
  compact?: boolean
  submitOnEnter?: boolean
  placeholder?: string
  submitLabel?: string
  initialDraft?: CommentDraft
  retainDraft?: boolean
}>(), {
  canWrite: true,
  showReportToggle: false,
  canReport: false,
  showTime: false,
  canTrack: false,
  compact: false,
  submitOnEnter: false,
  placeholder: 'Написать комментарий… Скриншот можно вставить через ⌘V / Ctrl+V',
  submitLabel: 'Отправить'
})

const emit = defineEmits<{ send: [draft: CommentDraft]; draftHours: [hours: number] }>()

const notify = useNotify()
const { isUploading, uploadFile } = useFileUpload({ maxMb: 20 })
const WORK_EMOJIS = ['✅', '❌', '⚠️', '🔥', '👀', '🚀', '💡', '👍', '👏', '🤝', '😊', '😄', '🤔', '🙏', '🎉', '📎']

const editor = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const linkRowEl = ref<HTMLElement | null>(null)
const emojiBox = ref<HTMLElement | null>(null)
const empty = ref(true)
const pending = ref<TaskFile[]>([])
const report = ref(false)
const hours = ref('')
const dragging = ref(false)
const linkOpen = ref(false)
const linkUrl = ref('')
const emojiOpen = ref(false)

const isEmpty = () => !editor.value || (!editor.value.textContent?.trim() && !editor.value.querySelector('img'))
const syncEmpty = () => { empty.value = isEmpty() }

const TAGS: Record<string, string> = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', UL: 'ul', OL: 'ol', LI: 'li', A: 'a', BR: 'br', P: 'p', DIV: 'p' }
function clean(node: Node): string {
  let out = ''
  node.childNodes.forEach(n => {
    if (n.nodeType === 3) { out += esc(n.textContent); return }
    if (n.nodeType !== 1) return
    const el = n as HTMLElement
    const tag = TAGS[el.tagName]
    const inner = clean(el)
    if (!tag) { out += inner; return }
    if (tag === 'br') { out += '<br>'; return }
    if (tag === 'a') {
      const href = el.getAttribute('href') || ''
      out += /^(https?:|mailto:|\/)/i.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>` : inner
      return
    }
    if (tag === 'p' && /<(ul|ol|p)>/.test(inner)) { out += inner; return }
    if (tag === 'p' && !inner.replace(/<br>/g, '').trim()) return
    out += `<${tag}>${inner}</${tag}>`
  })
  return out
}

type Stateful = 'bold' | 'italic' | 'insertUnorderedList' | 'insertOrderedList'
const STATEFUL: Stateful[] = ['bold', 'italic', 'insertUnorderedList', 'insertOrderedList']
const active = reactive<Record<Stateful, boolean>>({ bold: false, italic: false, insertUnorderedList: false, insertOrderedList: false })
const toolCls = (cmdName: Stateful) => active[cmdName] ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'

function paintToolbar() {
  const inside = !!editor.value && editor.value.contains(document.getSelection()?.anchorNode ?? null)
  STATEFUL.forEach(c => {
    let on = false
    try { on = inside && document.queryCommandState(c) } catch { /* ignore */ }
    active[c] = on
  })
}

let savedRange: Range | null = null
function saveRange() {
  const sel = document.getSelection()
  savedRange = sel && sel.rangeCount && editor.value?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null
}
function restoreRange() {
  editor.value?.focus()
  if (!savedRange) return
  const sel = document.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(savedRange)
}
function closeLink() { linkOpen.value = false; linkUrl.value = '' }
function applyLink() {
  let url = linkUrl.value.trim()
  if (!url) return closeLink()
  if (!/^(https?:|mailto:|\/)/i.test(url)) url = 'https://' + url
  restoreRange()
  const sel = document.getSelection()
  if (!sel || sel.isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url.replace(/^https?:\/\//, ''))}</a>&nbsp;`)
  else document.execCommand('createLink', false, url)
  closeLink()
  syncEmpty()
}
function cancelLink() { closeLink(); restoreRange() }
function onLinkKey(e: KeyboardEvent) {
  if (e.key === 'Enter') { e.preventDefault(); applyLink() }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelLink() }
}

function toggleEmoji() {
  saveRange()
  emojiOpen.value = !emojiOpen.value
}
function insertEmoji(emoji: string) {
  restoreRange()
  document.execCommand('insertText', false, emoji)
  emojiOpen.value = false
  syncEmpty()
}

function cmd(name: Stateful | 'link' | 'attach') {
  if (name === 'attach') return fileInput.value?.click()
  if (name === 'link') {
    saveRange()
    emojiOpen.value = false
    linkOpen.value = true
    nextTick(() => linkRowEl.value?.querySelector('input')?.focus())
    return
  }
  emojiOpen.value = false
  editor.value?.focus()
  document.execCommand(name, false)
  syncEmpty()
  paintToolbar()
}

const REPORT_TIP = 'Включить комментарий в отчёт может сотрудник компании. Подрядчик пишет текст — его включит менеджер проекта.'

let seq = 0
async function addFiles(files: File[], pasted = false) {
  let pastedOk = 0
  for (const f of files) {
    const displayName = pasted ? 'Скриншот ' + stamp(new Date()).replace(', ', ' ') + '.png' : f.name
    const uploaded = await uploadFile(f, { maxMb: 20, fileName: displayName })
    if (!uploaded) continue
    pending.value.push({
      id: uploaded.id || 'p' + (++seq),
      name: pasted ? displayName : uploaded.originalName,
      size: uploaded.size,
      mimeType: uploaded.mimeType,
      url: uploaded.url
    })
    if (pasted) pastedOk += 1
  }
  if (pastedOk > 0) notify('Скриншот прикреплён к комментарию', 'success')
}
function removePending(id?: string) {
  pending.value = pending.value.filter(f => f.id !== id)
}
function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  void addFiles(Array.from(input.files || []))
  input.value = ''
}
function onPaste(e: ClipboardEvent) {
  const items = Array.from(e.clipboardData?.items || [])
  const pastedFiles = items.filter(i => i.kind === 'file').map(i => i.getAsFile()).filter((f): f is File => !!f)
  e.preventDefault()
  if (pastedFiles.length) {
    const hasImages = pastedFiles.some(f => /^image\//.test(f.type))
    void addFiles(pastedFiles, hasImages)
    return
  }
  const text = e.clipboardData?.getData('text/plain')
  if (text) document.execCommand('insertText', false, text)
  syncEmpty()
}
function onDragOver(e: DragEvent) {
  if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
    e.preventDefault()
    dragging.value = true
  }
}
function onDragLeave(e: DragEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) dragging.value = false
}
function onDrop(e: DragEvent) {
  if (!e.dataTransfer || !e.dataTransfer.files.length) return
  e.preventDefault()
  dragging.value = false
  void addFiles(Array.from(e.dataTransfer.files))
}

const parseHours = () => {
  const raw = hours.value.trim().replace(/^\+/, '').replace(',', '.')
  return { raw, value: raw ? Number(raw) : 0 }
}
watch(hours, () => {
  const { value } = parseHours()
  emit('draftHours', value > 0 && value <= 24 ? value : 0)
})

function readDraft(requireText = false): CommentDraft | null {
  if (!props.canWrite) { notify('Недоступно для вашей роли', 'error'); return null }
  if (isUploading.value) { notify('Дождитесь окончания загрузки файлов'); return null }
  const html = editor.value ? clean(editor.value).replace(/^(<br>)+|(<br>)+$/g, '') : ''
  const { raw, value } = props.showTime ? parseHours() : { raw: '', value: 0 }
  if (props.showTime && raw && !(value > 0 && value <= 24)) { notify('Укажите время от 0,1 до 24 ч', 'error'); return null }
  const hasText = !!html.replace(/<[^>]+>/g, '').trim()
  if (!hasText && (requireText || (!pending.value.length && !value))) {
    editor.value?.focus()
    notify(requireText ? 'Напишите замечания в редакторе обсуждения' : 'Напишите комментарий, прикрепите файл или укажите время', 'error')
    return null
  }
  return {
    html: hasText ? html : '',
    files: pending.value.map(f => ({ id: f.id, name: f.name, size: f.size, mimeType: f.mimeType, url: f.url })),
    hours: value,
    report: props.showReportToggle && report.value && props.canReport
  }
}

function clearDraft() {
  if (editor.value) editor.value.innerHTML = ''
  syncEmpty()
  pending.value = []
  report.value = false
  hours.value = ''
  emojiOpen.value = false
}
function send() {
  const draft = readDraft()
  if (!draft) return
  emit('send', draft)
  if (!props.retainDraft) clearDraft()
}

function focusEditor() { editor.value?.focus() }

defineExpose({ readDraft, clearDraft, focusEditor })
onMounted(() => {
  const initial = props.initialDraft
  if (!initial || !editor.value) return
  editor.value.innerHTML = initial.html
  pending.value = [...initial.files]
  report.value = initial.report
  syncEmpty()
})

function onEditorKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && ((props.submitOnEnter && !e.shiftKey) || e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    send()
  }
}
function flipReport() {
  if (props.canReport) report.value = !report.value
}
function onDocClick(e: MouseEvent) {
  if (emojiBox.value && !emojiBox.value.contains(e.target as Node)) emojiOpen.value = false
}

onMounted(() => {
  syncEmpty()
  document.addEventListener('selectionchange', paintToolbar)
  document.addEventListener('click', onDocClick)
})
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', paintToolbar)
  document.removeEventListener('click', onDocClick)
})
</script>

<template>
  <div class="shrink-0 sticky bottom-0 z-10 border-t border-zinc-100 bg-zinc-50/95 backdrop-blur" :class="compact ? 'p-2.5' : 'p-3 lg:p-4'">
    <div
      class="rounded-2xl border border-zinc-200 bg-white transition focus-within:ring-4 focus-within:ring-accent/15 focus-within:border-accent/40"
      :class="[showReportToggle && report && '!border-emerald-300 bg-emerald-50/30', dragging && 'ring-4 ring-accent/15']"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <div class="flex items-center gap-0.5 px-1.5 py-1 border-b border-zinc-100 relative" role="toolbar" aria-label="Форматирование" @mousedown.prevent>
        <button type="button" title="Жирный (⌘B)" aria-label="Жирный" :aria-pressed="active.bold" class="w-8 h-8 rounded-lg text-sm font-bold transition" :class="toolCls('bold')" @click="cmd('bold')">B</button>
        <button type="button" title="Курсив (⌘I)" aria-label="Курсив" :aria-pressed="active.italic" class="w-8 h-8 rounded-lg text-sm italic font-serif transition" :class="toolCls('italic')" @click="cmd('italic')">I</button>
        <span class="w-px h-5 bg-zinc-200 mx-1" aria-hidden="true" />
        <button type="button" title="Маркированный список" aria-label="Маркированный список" :aria-pressed="active.insertUnorderedList" class="w-8 h-8 rounded-lg transition flex items-center justify-center" :class="toolCls('insertUnorderedList')" @click="cmd('insertUnorderedList')">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-width="2" d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1.2" fill="currentColor" /><circle cx="4.5" cy="12" r="1.2" fill="currentColor" /><circle cx="4.5" cy="18" r="1.2" fill="currentColor" /></svg>
        </button>
        <button v-if="!compact" type="button" title="Нумерованный список" aria-label="Нумерованный список" :aria-pressed="active.insertOrderedList" class="w-8 h-8 rounded-lg text-[11px] font-semibold transition" :class="toolCls('insertOrderedList')" @click="cmd('insertOrderedList')">1.</button>
        <button type="button" title="Вставить ссылку" aria-label="Ссылка" class="w-8 h-8 rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition flex items-center justify-center" @click="cmd('link')">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" /></svg>
        </button>
        <div ref="emojiBox" class="relative">
          <button type="button" title="Эмодзи" aria-label="Эмодзи" :aria-expanded="emojiOpen" class="w-8 h-8 rounded-lg text-base leading-none text-zinc-600 hover:bg-zinc-100 transition flex items-center justify-center" :class="emojiOpen && 'bg-zinc-100'" @click.stop="toggleEmoji">😊</button>
          <div v-if="emojiOpen" class="absolute left-0 bottom-full mb-1.5 w-52 rounded-2xl bg-white border border-zinc-200 shadow-pop p-2 grid grid-cols-4 gap-1 z-30">
            <button
              v-for="e in WORK_EMOJIS"
              :key="e"
              type="button"
              class="h-9 rounded-xl text-base hover:bg-zinc-100 transition flex items-center justify-center"
              @click="insertEmoji(e)"
            >{{ e }}</button>
          </div>
        </div>
        <span class="w-px h-5 bg-zinc-200 mx-1" aria-hidden="true" />
        <button type="button" title="Прикрепить файл" aria-label="Прикрепить файл" class="w-8 h-8 rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition flex items-center justify-center" @mousedown.stop @click="cmd('attach')">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" /></svg>
        </button>
        <span v-if="!compact" class="ml-auto pr-2 text-[11px] text-zinc-400 hidden sm:inline">⌘V — вставить скриншот</span>
      </div>
      <div v-show="linkOpen" ref="linkRowEl" class="flex items-center gap-2 px-3 py-2 border-b border-zinc-100 bg-zinc-50/60">
        <UInput v-model="linkUrl" type="url" size="xs" placeholder="https://…" aria-label="Адрес ссылки" class="flex-1 min-w-0" @keydown="onLinkKey" />
        <UButton color="black" size="2xs" class="rounded-full" @click="applyLink">Вставить</UButton>
        <UButton color="white" variant="ghost" size="2xs" class="rounded-full text-zinc-500" @click="cancelLink">Отмена</UButton>
      </div>
      <div
        ref="editor"
        contenteditable="true"
        role="textbox"
        aria-multiline="true"
        aria-label="Текст сообщения"
        :data-empty="empty ? 'true' : 'false'"
        :data-placeholder="placeholder"
        class="overflow-y-auto outline-none text-sm text-zinc-800 leading-relaxed break-words data-[empty=true]:before:content-[attr(data-placeholder)] data-[empty=true]:before:text-zinc-400 data-[empty=true]:before:pointer-events-none [&_b]:font-semibold [&_strong]:font-semibold [&_i]:italic [&_em]:italic [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-accent [&_a]:underline"
        :class="compact ? 'px-3 py-2 min-h-[48px] max-h-28' : 'px-3.5 py-2.5 min-h-[76px] max-h-48'"
        @input="syncEmpty"
        @paste="onPaste"
        @keydown="onEditorKey"
      />
      <div v-if="pending.length || isUploading" class="flex flex-wrap items-center gap-2 px-3 pb-3">
        <template v-for="f in pending" :key="f.id">
          <span v-if="isImageFile(f) && f.url" class="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-1.5 pr-2">
            <span class="relative shrink-0">
              <img :src="f.url" :alt="f.name" class="h-12 w-12 rounded-lg object-cover ring-1 ring-black/10">
              <button type="button" aria-label="Убрать скриншот" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-zinc-900 text-white text-xs leading-none flex items-center justify-center shadow-pop ring-2 ring-white hover:bg-red-600 transition" @click="removePending(f.id)">×</button>
            </span>
            <span class="text-[11px] text-zinc-600 font-medium truncate max-w-[160px]">{{ f.name }}</span>
          </span>
          <CommonFileChip v-else :file="f" removable @remove="removePending(f.id)" />
        </template>
        <span v-if="isUploading" class="text-xs text-zinc-400">Загрузка файла…</span>
      </div>
    </div>

    <div class="flex flex-col sm:flex-row sm:items-center gap-2.5" :class="compact ? 'mt-2' : 'mt-3 gap-3'">
      <label v-if="showTime" class="inline-flex items-center gap-1.5 shrink-0 text-sm text-zinc-600" title="Списать время вместе с комментарием">
        Время:
        <AccessGate :allowed="canTrack">
          <UInput
            v-model="hours"
            type="text"
            inputmode="decimal"
            size="xs"
            placeholder="+2,5"
            aria-label="Списать часов"
            :disabled="!canTrack"
            class="w-16"
            input-class="px-2.5 text-center tabular-nums"
          />
        </AccessGate>
        <span class="text-zinc-500">ч</span>
      </label>
      <span v-if="showTime && showReportToggle" class="hidden sm:block w-px h-5 bg-zinc-200" aria-hidden="true" />
      <div v-if="showReportToggle" class="relative inline-flex items-center gap-2.5 select-none" :class="canReport ? 'cursor-pointer' : 'cursor-not-allowed'">
        <AccessGate :allowed="canReport" :tip="REPORT_TIP">
          <UToggle v-model="report" :disabled="!canReport" :data-deny-tip="canReport ? undefined : REPORT_TIP" aria-label="Пометить для отчёта" />
        </AccessGate>
        <span class="text-sm" :class="canReport ? 'text-zinc-700' : 'text-zinc-400'" :title="canReport ? undefined : REPORT_TIP" @click="flipReport">Пометить для отчёта</span>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2"><slot name="actions" /></div>
      <div class="sm:ml-auto flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
        <span class="text-[11px] text-zinc-400" :class="compact ? 'inline' : 'hidden sm:inline'">{{ submitOnEnter ? 'Enter — отправить' : '⌘↵ — отправить' }}</span>
        <AccessGate :allowed="canWrite">
          <UButton :disabled="!canWrite || isUploading" :loading="isUploading" :size="compact ? 'xs' : 'sm'" class="justify-center" @click="send">{{ isUploading ? 'Загрузка…' : submitLabel }}</UButton>
        </AccessGate>
      </div>
    </div>
    <p v-if="showReportToggle && report" class="mt-2 text-xs text-emerald-700">Клиент увидит текст после отдельного разрешения на публикацию.</p>
    <input ref="fileInput" type="file" multiple class="sr-only" @change="onFileChange">
  </div>
</template>
