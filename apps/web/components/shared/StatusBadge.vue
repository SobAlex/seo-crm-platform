<script setup lang="ts">
// Единая статусная пилюля (StatusBadge) для клиентов, проектов, задач, брифов и отчётов.
export type BadgeTone = 'emerald' | 'amber' | 'blue' | 'sky' | 'violet' | 'red' | 'zinc'

const TONE_MAP: Record<BadgeTone, { badge: string; solid: string }> = {
  emerald: { badge: 'bg-emerald-50 text-emerald-700', solid: 'bg-emerald-600 text-white' },
  amber: { badge: 'bg-amber-50 text-amber-700', solid: 'bg-amber-500 text-white' },
  blue: { badge: 'bg-blue-50 text-blue-700', solid: 'bg-blue-600 text-white' },
  sky: { badge: 'bg-sky-50 text-sky-700', solid: 'bg-sky-500 text-white' },
  violet: { badge: 'bg-violet-50 text-violet-700', solid: 'bg-violet-600 text-white' },
  red: { badge: 'bg-red-50 text-red-700', solid: 'bg-red-600 text-white' },
  zinc: { badge: 'bg-zinc-100 text-zinc-700', solid: 'bg-zinc-700 text-white' }
}

const props = withDefaults(defineProps<{
  label: string
  tone?: BadgeTone
  variant?: 'soft' | 'solid'
  badgeClass?: string
  dotClass?: string
  showDot?: boolean
}>(), {
  tone: 'zinc',
  variant: 'soft',
  badgeClass: undefined,
  dotClass: undefined,
  showDot: false
})

const resolvedBadge = computed(() => {
  if (props.badgeClass) return props.badgeClass
  return props.variant === 'solid' ? TONE_MAP[props.tone].solid : TONE_MAP[props.tone].badge
})
</script>

<template>
  <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0" :class="resolvedBadge">
    {{ label }}
  </span>
</template>
