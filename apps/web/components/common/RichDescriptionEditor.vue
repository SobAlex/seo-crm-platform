<script setup lang="ts">
// Минимальный Rich-Text редактор для описания задачи (B, I, •, 1., ссылка) с безопасной очисткой HTML.
import { esc, sanitizeRichHtml } from '~/types/task'

const props = withDefaults(defineProps<{
  modelValue: string
  placeholder?: string
}>(), {
  placeholder: 'Опишите задачу, результат и критерии приёмки'
})

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const editor = ref<HTMLElement | null>(null)
const linkRowEl = ref<HTMLElement | null>(null)
const empty = ref(true)
const linkOpen = ref(false)
const linkUrl = ref('')

type Stateful = 'bold' | 'italic' | 'insertUnorderedList' | 'insertOrderedList'
const STATEFUL: Stateful[] = ['bold', 'italic', 'insertUnorderedList', 'insertOrderedList']
const active = reactive<Record<Stateful, boolean>>({ bold: false, italic: false, insertUnorderedList: false, insertOrderedList: false })
const toolCls = (cmdName: Stateful) => active[cmdName] ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'

function toEditableHtml(raw: string): string {
  const val = String(raw || '').trim()
  if (!val) return ''
  if (/<\/?(?:b|strong|i|em|ul|ol|li|a|p|br)\b/i.test(val)) {
    return sanitizeRichHtml(val)
  }
  return esc(val).replace(/\n/g, '<br>')
}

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

function readCleanedHtml(): string {
  if (!editor.value) return ''
  return clean(editor.value).replace(/^(<br>)+|(<br>)+$/g, '')
}

function syncFromDom() {
  const html = readCleanedHtml()
  const hasText = !!html.replace(/<[^>]+>/g, '').trim()
  empty.value = !hasText
  emit('update:modelValue', hasText ? html : '')
}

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
  syncFromDom()
}
function cancelLink() { closeLink(); restoreRange() }
function onLinkKey(e: KeyboardEvent) {
  if (e.key === 'Enter') { e.preventDefault(); applyLink() }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelLink() }
}

function cmd(name: Stateful | 'link') {
  if (name === 'link') {
    saveRange()
    linkOpen.value = true
    nextTick(() => linkRowEl.value?.querySelector('input')?.focus())
    return
  }
  editor.value?.focus()
  document.execCommand(name, false)
  syncFromDom()
  paintToolbar()
}

function onPaste(e: ClipboardEvent) {
  e.preventDefault()
  const text = e.clipboardData?.getData('text/plain')
  if (text) document.execCommand('insertText', false, text)
  syncFromDom()
}

function hydrateEditor() {
  if (!editor.value) return
  const nextHtml = toEditableHtml(props.modelValue)
  if (readCleanedHtml() !== nextHtml) {
    editor.value.innerHTML = nextHtml
  }
  empty.value = !editor.value.textContent?.trim()
}

watch(() => props.modelValue, () => {
  if (document.activeElement !== editor.value) hydrateEditor()
})

onMounted(() => {
  hydrateEditor()
  document.addEventListener('selectionchange', paintToolbar)
})
onBeforeUnmount(() => document.removeEventListener('selectionchange', paintToolbar))

const BTN = 'w-7 h-7 rounded-lg flex items-center justify-center transition'
</script>

<template>
  <div class="rounded-xl border border-black/10 bg-zinc-50 focus-within:bg-white focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/15 transition overflow-hidden">
    <div class="flex items-center gap-0.5 px-2.5 py-1.5 border-b border-black/[0.06] bg-white/60 text-xs">
      <button type="button" aria-label="Жирный" title="Жирный (⌘B)" :class="[BTN, toolCls('bold')]" @click="cmd('bold')"><span class="font-bold">B</span></button>
      <button type="button" aria-label="Курсив" title="Курсив (⌘I)" :class="[BTN, toolCls('italic')]" @click="cmd('italic')"><span class="italic font-serif">I</span></button>
      <span class="w-px h-4 bg-zinc-200 mx-1" aria-hidden="true" />
      <button type="button" aria-label="Маркированный список" title="Маркированный список" :class="[BTN, toolCls('insertUnorderedList')]" @click="cmd('insertUnorderedList')">
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>
      </button>
      <button type="button" aria-label="Нумерованный список" title="Нумерованный список" :class="[BTN, toolCls('insertOrderedList')]" @click="cmd('insertOrderedList')">
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M3.5 16.5A1.5 1.5 0 016 15.5c0 1-2.5 2-2.5 3H6" /></svg>
      </button>
      <span class="w-px h-4 bg-zinc-200 mx-1" aria-hidden="true" />
      <button type="button" aria-label="Вставить ссылку" title="Вставить ссылку" :class="[BTN, 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900']" @click="cmd('link')">
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" /></svg>
      </button>
    </div>

    <div v-if="linkOpen" ref="linkRowEl" class="px-3 py-2 border-b border-black/[0.06] flex items-center gap-2 bg-white">
      <input
        v-model="linkUrl"
        type="url"
        placeholder="https://example.com"
        class="flex-1 h-8 px-2.5 text-xs rounded-lg border border-black/10 bg-zinc-50 focus:bg-white focus:border-accent focus:outline-none"
        @keydown="onLinkKey"
      >
      <UButton type="button" size="xs" @click="applyLink">Вставить</UButton>
      <UButton type="button" color="white" size="xs" @click="cancelLink">Отмена</UButton>
    </div>

    <div
      ref="editor"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      aria-label="Описание задачи"
      :data-empty="empty ? 'true' : undefined"
      :data-placeholder="placeholder"
      class="relative min-h-[110px] max-h-64 overflow-y-auto px-3.5 py-2.5 text-sm text-zinc-800 leading-relaxed focus:outline-none [&[data-empty]:before]:content-[attr(data-placeholder)] [&[data-empty]:before]:text-zinc-400 [&[data-empty]:before]:pointer-events-none [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_li]:my-0.5 [&_b]:font-semibold [&_strong]:font-semibold [&_a]:text-accent [&_a]:underline"
      @input="syncFromDom(); paintToolbar()"
      @keyup="paintToolbar"
      @mouseup="paintToolbar"
      @paste="onPaste"
    />
  </div>
</template>
