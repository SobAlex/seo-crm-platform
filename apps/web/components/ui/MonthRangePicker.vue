<script setup lang="ts">
import { MONTHS_SHORT, formatShortMonthYear } from '~/constants/directory'

const fromMonth = defineModel<string>('fromMonth', { required: true })
const toMonth = defineModel<string>('toMonth', { required: true })

defineProps<{
  active?: boolean
}>()

const emit = defineEmits<{ apply: [] }>()

const curDate = new Date()
const curYear = curDate.getFullYear()
const curMonthNum = curDate.getMonth() + 1
const MIN_YEAR = 2020
const MAX_YEAR = curYear + 10

const root = ref<HTMLElement | null>(null)
const open = ref(false)
const leftYear = ref(curYear)
const rightYear = ref(curYear + 1)

const draftStart = ref('')
const draftEnd = ref('')
const pickingEnd = ref(false)
const hoverMonth = ref<string | null>(null)

function monthKey(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}`
}

function monthIndex(key: string): number {
  const [y, m] = key.split('-').map(Number)
  return (y || 0) * 12 + ((m || 1) - 1)
}

function countMonths(a: string, b: string): number {
  if (!a || !b) return 0
  return Math.abs(monthIndex(b) - monthIndex(a)) + 1
}

function shiftMonth(y: number, m: number, delta: number): string {
  const idx = y * 12 + (m - 1) + delta
  const ny = Math.floor(idx / 12)
  const nm = ((idx % 12) + 12) % 12 + 1
  return monthKey(ny, nm)
}

function syncDraftOnOpen() {
  const fallback = monthKey(curYear, curMonthNum)
  const rawFrom = fromMonth.value || fallback
  const rawTo = toMonth.value || rawFrom
  const [s, e] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom]
  draftStart.value = s
  draftEnd.value = e
  pickingEnd.value = false
  hoverMonth.value = null

  const sy = Number(s.slice(0, 4)) || curYear
  const ey = Number(e.slice(0, 4)) || sy
  leftYear.value = Math.min(Math.max(sy, MIN_YEAR), MAX_YEAR - 1)
  rightYear.value = ey > leftYear.value ? Math.min(ey, MAX_YEAR) : Math.min(leftYear.value + 1, MAX_YEAR)
}

function toggleOpen() {
  if (!open.value) syncDraftOnOpen()
  open.value = !open.value
}

function closePopover() {
  open.value = false
  pickingEnd.value = false
  hoverMonth.value = null
}

function onCellClick(key: string) {
  if (!pickingEnd.value) {
    draftStart.value = key
    draftEnd.value = key
    pickingEnd.value = true
    hoverMonth.value = key
    return
  }
  if (key < draftStart.value) {
    draftEnd.value = draftStart.value
    draftStart.value = key
  } else {
    draftEnd.value = key
  }
  pickingEnd.value = false
  hoverMonth.value = null
}

const previewRange = computed(() => {
  if (!draftStart.value) return { start: '', end: '' }
  if (pickingEnd.value && hoverMonth.value) {
    return hoverMonth.value < draftStart.value
      ? { start: hoverMonth.value, end: draftStart.value }
      : { start: draftStart.value, end: hoverMonth.value }
  }
  return draftStart.value <= draftEnd.value
    ? { start: draftStart.value, end: draftEnd.value }
    : { start: draftEnd.value, end: draftStart.value }
})

function isEndpoint(key: string): boolean {
  return key === previewRange.value.start || key === previewRange.value.end
}

function isInBetween(key: string): boolean {
  const { start, end } = previewRange.value
  return !!start && !!end && key > start && key < end
}

function applyPreset6Months() {
  const end = monthKey(curYear, curMonthNum)
  const start = shiftMonth(curYear, curMonthNum, -5)
  draftStart.value = start
  draftEnd.value = end
  pickingEnd.value = false
  hoverMonth.value = null
  const sy = Number(start.slice(0, 4))
  const ey = Number(end.slice(0, 4))
  leftYear.value = sy
  rightYear.value = ey > sy ? ey : Math.min(sy + 1, MAX_YEAR)
}

function applyPresetThisYear() {
  draftStart.value = monthKey(curYear, 1)
  draftEnd.value = monthKey(curYear, 12)
  pickingEnd.value = false
  hoverMonth.value = null
  leftYear.value = curYear
  rightYear.value = Math.min(curYear + 1, MAX_YEAR)
}

function applySelection() {
  const { start, end } = previewRange.value
  if (start && end) {
    fromMonth.value = start
    toMonth.value = end
  }
  closePopover()
  emit('apply')
}

const triggerLabel = computed(() => {
  if (!fromMonth.value && !toMonth.value) return 'Выбрать период'
  const rawFrom = fromMonth.value || toMonth.value
  const rawTo = toMonth.value || fromMonth.value
  const [s, e] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom]
  return `${formatShortMonthYear(s)} — ${formatShortMonthYear(e)}`
})

const summaryLabel = computed(() => {
  const { start, end } = previewRange.value
  if (!start || !end) return ''
  return `${formatShortMonthYear(start)} — ${formatShortMonthYear(end)} · ${countMonths(start, end)} мес.`
})

function handleOutside(e: MouseEvent) {
  if (!open.value || !root.value) return
  if (!root.value.contains(e.target as Node)) closePopover()
}

function handleEscape(e: KeyboardEvent) {
  if (open.value && e.key === 'Escape') closePopover()
}

onMounted(() => {
  document.addEventListener('mousedown', handleOutside)
  document.addEventListener('keydown', handleEscape)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', handleOutside)
  document.removeEventListener('keydown', handleEscape)
})
</script>

<template>
  <div ref="root" class="relative inline-block">
    <button
      type="button"
      class="h-9 px-3.5 rounded-full border bg-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap tabular-nums transition"
      :class="active
        ? 'border-[#0071e3]/60 text-[#0071e3] ring-2 ring-[#0071e3]/10'
        : 'border-zinc-200/80 text-zinc-700 hover:border-zinc-300'"
      :aria-expanded="open"
      @click="toggleOpen"
    >
      <svg class="w-3.5 h-3.5 shrink-0 opacity-70" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
        <rect x="2" y="3" width="12" height="11" rx="2" stroke-width="1.4" />
        <path stroke-linecap="round" stroke-width="1.4" d="M5 1.75v2.5M11 1.75v2.5M2 6.25h12" />
      </svg>
      <span>{{ triggerLabel }}</span>
      <svg class="w-3.5 h-3.5 shrink-0 opacity-60 transition-transform" :class="open && 'rotate-180'" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" d="M4.5 6.5L8 10l3.5-3.5" />
      </svg>
    </button>

    <div
      v-if="open"
      class="absolute left-0 xl:left-auto xl:right-0 top-full mt-2 bg-white rounded-2xl border border-zinc-200/80 shadow-xl p-4 w-[520px] max-w-[92vw] z-50"
    >
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div v-for="(colYear, colIdx) in [leftYear, rightYear]" :key="colIdx" class="space-y-2.5">
          <div class="flex items-center justify-center">
            <UiYearNav
              :model-value="colYear"
              :min="MIN_YEAR"
              :max="MAX_YEAR"
              @update:model-value="v => colIdx === 0 ? (leftYear = v) : (rightYear = v)"
            />
          </div>

          <div class="grid grid-cols-3 gap-1.5" @mouseleave="hoverMonth = null">
            <button
              v-for="(label, mIdx) in MONTHS_SHORT"
              :key="`${colYear}-${mIdx}`"
              type="button"
              class="h-8 rounded-xl text-xs transition tabular-nums"
              :class="isEndpoint(monthKey(colYear, mIdx + 1))
                ? 'bg-[#0071e3] text-white font-semibold shadow-sm'
                : isInBetween(monthKey(colYear, mIdx + 1))
                  ? 'bg-blue-50 text-[#0071e3] font-medium'
                  : 'text-zinc-700 hover:bg-zinc-100 font-medium'"
              @mouseenter="pickingEnd && (hoverMonth = monthKey(colYear, mIdx + 1))"
              @click="onCellClick(monthKey(colYear, mIdx + 1))"
            >
              {{ label }}
            </button>
          </div>
        </div>
      </div>

      <div class="border-t border-zinc-100 pt-3 mt-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex items-center gap-1">
            <button
              type="button"
              class="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-medium transition"
              @click="applyPreset6Months"
            >6 мес.</button>
            <button
              type="button"
              class="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-medium transition"
              @click="applyPresetThisYear"
            >Этот год</button>
          </div>
          <span v-if="summaryLabel" class="text-xs text-zinc-500 tabular-nums">{{ summaryLabel }}</span>
        </div>

        <button
          type="button"
          class="h-8 px-4 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-medium transition shadow-sm"
          @click="applySelection"
        >Применить</button>
      </div>
    </div>
  </div>
</template>
