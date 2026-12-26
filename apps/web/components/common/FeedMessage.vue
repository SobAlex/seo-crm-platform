<script setup lang="ts">
// Единая карточка сообщения/комментария (клиенты, задачи, чат): якорь #comment-<id>, deep-link копирование,
// безопасный рендер Rich-Text + эмодзи, умные карточки внутренних ссылок и вложения.
import { acknowledgeCommentHighlight } from '~/composables/useCommentHighlight'
import { extractInternalCommentCards, fmtH, isImageFile, renderSafeMessageHtml, type TaskComment } from '~/types/task'

const props = withDefaults(defineProps<{
  c: TaskComment
  canReport?: boolean
  highlighted?: boolean
  canRemove?: boolean
  chatSide?: 'left' | 'right'
  discussion?: boolean
}>(), {
  canReport: false,
  highlighted: false
})
const emit = defineEmits<{ flip: [id: string]; remove: [id: string] }>()

const route = useRoute()
const notify = useNotify()

const galleryOpen = ref(true)
const images = computed(() => (props.c.files ?? []).filter(f => f.url && isImageFile(f)))
const safeHtml = computed(() => renderSafeMessageHtml(props.c.html || ''))
const linkCards = computed(() => extractInternalCommentCards(props.c.html || ''))

function onAcknowledgeHighlight() {
  if (!props.highlighted) return
  acknowledgeCommentHighlight(props.c.id)
}

async function copyCommentLink() {
  if (!props.c.id || typeof window === 'undefined') return
  const url = `${window.location.origin}${route.path}#comment-${props.c.id}`
  let copied = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url)
      copied = true
    }
  } catch { /* fallback below */ }
  if (!copied) {
    try {
      const area = document.createElement('textarea')
      area.value = url
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      copied = document.execCommand('copy')
      document.body.removeChild(area)
    } catch { /* ignore */ }
  }
  notify(copied ? 'Ссылка на комментарий скопирована' : url, copied ? 'success' : 'info')
}
</script>

<template>
  <li
    v-if="c.system"
    class="px-4 lg:px-5 py-3 flex items-center justify-center gap-2 text-xs"
    :class="c.tone === 'amber' ? 'text-amber-700' : c.tone === 'green' ? 'text-emerald-700' : 'text-zinc-500'"
  >
    <span class="w-1.5 h-1.5 rounded-full" :class="c.tone === 'amber' ? 'bg-amber-500' : c.tone === 'green' ? 'bg-emerald-500' : 'bg-zinc-300'" />
    <span v-html="c.text" />
  </li>
  <li
    v-else
    :id="c.id ? `comment-${c.id}` : undefined"
    :data-msg="c.id"
    class="relative transition-all duration-500"
    :class="[chatSide ? ['w-fit max-w-[92%] sm:max-w-[85%] rounded-2xl px-3 py-2 ring-1 ring-inset ring-black/5 break-words', chatSide === 'right' ? 'ml-auto bg-blue-50' : 'mr-auto bg-zinc-50'] : discussion ? 'rounded-xl border border-zinc-100 bg-zinc-50/40 p-3 lg:px-4' : 'p-4 lg:p-5', highlighted
      ? 'ring-2 ring-inset ring-blue-500/50 bg-blue-50/60 border-l-2 border-blue-500'
      : c.report
        ? 'border-l-2 border-emerald-500 bg-emerald-50/40'
        : c.remark
          ? 'border-l-2 border-amber-400 bg-amber-50/30'
          : 'border-l-2 border-transparent']"
    @mouseenter="onAcknowledgeHighlight"
    @touchstart.passive="onAcknowledgeHighlight"
  >
    <div class="flex gap-3" :class="chatSide === 'right' && 'flex-row-reverse'">
      <span class="w-8 h-8 shrink-0 rounded-full text-[10px] font-semibold flex items-center justify-center" :class="c.dark ? 'bg-zinc-900 text-white' : 'bg-zinc-200 text-zinc-700'">{{ c.initials }}</span>
      <div class="flex-1 min-w-0">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
          <span class="text-sm font-medium">{{ c.author }}</span>
          <span v-if="c.role" class="text-xs text-zinc-500">{{ c.role }}</span>
          <span v-if="c.remark" class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 ring-1 ring-amber-200">Замечание к приёмке</span>
          <span v-if="c.report" class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">Помечено для отчёта</span>
          <span v-if="c.hours" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-100 text-zinc-700 tabular-nums" title="Списано времени">{{ fmtH(c.hours) }}</span>
          <span class="ml-auto flex items-center gap-2">
            <slot name="actions" />
            <UButton v-if="canRemove" color="gray" variant="ghost" size="xs" @click="emit('remove', c.id)">Удалить</UButton>
            <button v-if="canReport" type="button" class="text-[11px] text-zinc-400 hover:text-zinc-900 transition" @click="emit('flip', c.id)">{{ c.report ? 'Убрать из отчёта' : 'В отчёт' }}</button>
            <span class="text-xs text-zinc-500 tabular-nums">{{ c.time }}</span>
            <button
              v-if="c.id"
              type="button"
              title="Скопировать ссылку на комментарий"
              aria-label="Скопировать ссылку на комментарий"
              class="p-1 -mr-1 rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition"
              @click="copyCommentLink"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
            </button>
          </span>
        </div>
        <div v-if="safeHtml" :class="RICH" v-html="safeHtml" />
        <div v-if="linkCards.length" class="mt-2.5 flex flex-wrap gap-2">
          <NuxtLink
            v-for="card in linkCards"
            :key="card.to"
            :to="card.to"
            class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50/90 hover:bg-white hover:border-accent/40 text-xs transition group"
          >
            <span aria-hidden="true">{{ card.kind === 'client' ? '💬' : '📋' }}</span>
            <span class="font-medium text-zinc-800 group-hover:text-accent transition">{{ card.label }}</span>
            <span class="text-zinc-400 group-hover:text-accent transition" aria-hidden="true">↗</span>
          </NuxtLink>
        </div>
        <div v-if="c.files?.length" class="mt-2.5 flex flex-wrap gap-2">
          <CommonFileChip v-for="f in c.files" :key="f.id || f.name" :file="f" @preview="galleryOpen = !galleryOpen" />
        </div>
        <div v-if="images.length" v-show="galleryOpen" class="mt-2.5 flex flex-wrap gap-2">
          <a v-for="f in images" :key="f.id || f.name" :href="f.url" target="_blank" :title="f.name" class="block">
            <img :src="f.url" :alt="f.name" class="max-h-64 max-w-full rounded-xl ring-1 ring-black/5 hover:opacity-95 transition">
          </a>
        </div>
        <slot name="details" />
      </div>
    </div>
  </li>
</template>
