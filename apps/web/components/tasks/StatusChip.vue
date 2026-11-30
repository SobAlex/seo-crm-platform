<script setup lang="ts">
// Единый статусный бейдж задачи (StatusBadge) с поддержкой всех 6 глобальных статусов, включая «На доработке».
import { STATUS_NAME, type TaskStatus } from '~/types/tasks'

type StatusOptionKey = TaskStatus | 'rework'

const props = withDefaults(defineProps<{
  status: TaskStatus
  returned?: boolean
  extra?: string
  interactive?: boolean
  canReview?: boolean
  saving?: boolean
  align?: 'left' | 'right'
  variant?: 'pill' | 'select'
}>(), {
  returned: false,
  extra: undefined,
  interactive: false,
  canReview: true,
  saving: false,
  align: 'left',
  variant: 'pill'
})

const emit = defineEmits<{ change: [to: TaskStatus, rework: boolean] }>()

const CLS: Record<TaskStatus, string> = {
  planned: 'bg-zinc-100 text-zinc-700',
  progress: 'bg-blue-50 text-blue-700',
  review: 'bg-amber-50 text-amber-700',
  waiting: 'bg-sky-50 text-sky-700',
  done: 'bg-emerald-50 text-emerald-700'
}

const DROPDOWN_OPTIONS: { key: StatusOptionKey; status: TaskStatus; rework: boolean; label: string; dot: string }[] = [
  { key: 'planned', status: 'planned', rework: false, label: 'Запланирована', dot: 'bg-zinc-400' },
  { key: 'progress', status: 'progress', rework: false, label: 'В работе', dot: 'bg-blue-600' },
  { key: 'review', status: 'review', rework: false, label: 'На проверке', dot: 'bg-amber-500' },
  { key: 'rework', status: 'progress', rework: true, label: 'На доработке', dot: 'bg-orange-500' },
  { key: 'waiting', status: 'waiting', rework: false, label: 'Ждёт клиента', dot: 'bg-violet-500' },
  { key: 'done', status: 'done', rework: false, label: 'Принята', dot: 'bg-emerald-500' }
]

const activeKey = computed<StatusOptionKey>(() => (props.status === 'progress' && props.returned ? 'rework' : props.status))
const activeOption = computed(() => DROPDOWN_OPTIONS.find(opt => opt.key === activeKey.value) ?? DROPDOWN_OPTIONS[0])
const label = computed(() => (activeKey.value === 'rework' ? 'На доработке' : STATUS_NAME[props.status]))
const badgeCls = computed(() => (activeKey.value === 'rework' ? 'bg-orange-50 text-orange-700' : CLS[props.status]))

const open = ref(false)
const root = ref<HTMLElement | null>(null)

function onOutside(e: MouseEvent) {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}

watch(open, isOpen => {
  if (!import.meta.client) return
  if (isOpen) {
    document.addEventListener('mousedown', onOutside, true)
    document.addEventListener('keydown', onKey, true)
  } else {
    document.removeEventListener('mousedown', onOutside, true)
    document.removeEventListener('keydown', onKey, true)
  }
})

onBeforeUnmount(() => {
  if (!import.meta.client) return
  document.removeEventListener('mousedown', onOutside, true)
  document.removeEventListener('keydown', onKey, true)
})

function isOptionDisabled(opt: (typeof DROPDOWN_OPTIONS)[number]): boolean {
  if (props.saving || opt.key === activeKey.value) return false
  if ((props.status === 'done' || props.status === 'review' || opt.status === 'done' || opt.rework) && !props.canReview) {
    return true
  }
  return false
}

function selectStatus(opt: (typeof DROPDOWN_OPTIONS)[number]) {
  if (isOptionDisabled(opt)) return
  open.value = false
  if (opt.key !== activeKey.value) emit('change', opt.status, opt.rework)
}
</script>

<template>
  <span v-if="variant === 'pill' && !interactive" class="inline-flex items-center">
    <SharedStatusBadge :label="label" :badge-class="badgeCls" /><span v-if="extra" class="ml-1.5 text-xs text-zinc-500 tabular-nums whitespace-nowrap">{{ extra }}</span>
  </span>
  <component
    :is="variant === 'select' ? 'div' : 'span'"
    v-else
    ref="root"
    class="relative"
    :class="variant === 'select' ? 'w-full' : 'inline-flex items-center'"
  >
    <button
      v-if="variant === 'select'"
      type="button"
      :disabled="saving || !interactive"
      class="w-full h-9 rounded-full px-4 bg-zinc-50 hover:bg-zinc-100/80 border border-zinc-200/80 text-xs font-medium text-zinc-900 flex items-center justify-between transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-zinc-50"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :title="interactive ? 'Нажмите, чтобы изменить статус задачи' : 'Нет прав на изменение статуса'"
      @click="interactive && (open = !open)"
    >
      <span class="inline-flex items-center gap-2 min-w-0">
        <span class="w-2 h-2 rounded-full shrink-0" :class="activeOption.dot" />
        <span class="truncate">{{ label }}</span>
      </span>
      <svg class="w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform" :class="open && 'rotate-180'" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
    <button
      v-else
      type="button"
      :disabled="saving"
      class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap transition hover:ring-2 hover:ring-black/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60"
      :class="badgeCls"
      :aria-expanded="open"
      aria-haspopup="listbox"
      title="Нажмите, чтобы изменить статус задачи"
      @click="open = !open"
    >
      <span>{{ label }}</span>
      <svg class="w-3 h-3 opacity-65 shrink-0 transition-transform" :class="open && 'rotate-180'" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
    <div
      v-if="open"
      role="listbox"
      class="absolute top-full mt-1.5 rounded-2xl bg-white shadow-pop p-1.5 text-xs"
      :class="variant === 'select'
        ? 'left-0 right-0 w-full border border-black/5 z-30'
        : ['w-48 ring-1 ring-black/10 z-40', align === 'right' ? 'right-0' : 'left-0']"
    >
      <button
        v-for="opt in DROPDOWN_OPTIONS"
        :key="opt.key"
        type="button"
        role="option"
        :aria-selected="opt.key === activeKey"
        :disabled="isOptionDisabled(opt)"
        class="w-full flex items-center justify-between gap-2 rounded-xl text-left transition"
        :class="[
          variant === 'select' ? 'px-3 py-2' : 'px-2.5 py-1.5',
          opt.key === activeKey ? 'bg-zinc-100 font-medium text-zinc-900' : 'text-zinc-700 hover:bg-zinc-50',
          isOptionDisabled(opt) && 'opacity-45 cursor-not-allowed hover:bg-transparent'
        ]"
        :title="isOptionDisabled(opt) ? 'Действие доступно постановщику или руководителю' : undefined"
        @click="selectStatus(opt)"
      >
        <span class="inline-flex items-center gap-2 min-w-0">
          <span class="w-2 h-2 rounded-full shrink-0" :class="opt.dot" />
          <span class="truncate">{{ opt.label }}</span>
        </span>
        <svg v-if="opt.key === activeKey" class="w-3.5 h-3.5 text-accent shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" />
        </svg>
      </button>
    </div>
  </component>
</template>
