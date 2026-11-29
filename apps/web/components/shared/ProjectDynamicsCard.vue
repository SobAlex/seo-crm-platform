<script setup lang="ts">
import type { MetricSeries, SegmentOption } from '~/types/ui'

defineProps<{
  title: string
  months: string[]
  fullMonths?: string[]
  series: Record<string, MetricSeries>
  metricOptions: SegmentOption[]
  highlight?: boolean
}>()

const metric = defineModel<string>('metric', { required: true })
const allPeriod = defineModel<boolean>('allPeriod', { required: true })
const fromMonth = defineModel<string>('fromMonth', { required: true })
const toMonth = defineModel<string>('toMonth', { required: true })
</script>

<template>
  <section
    class="w-full bg-white rounded-3xl border border-zinc-200/70 p-4 sm:p-6 shadow-sm transition-shadow duration-700"
    :class="highlight && 'ring-4 ring-accent/20'"
  >
    <div class="grid grid-cols-1 xl:grid-cols-[1fr_auto_1fr] items-center gap-3 mb-4">
      <h3 class="text-base font-semibold tracking-tight text-zinc-900 justify-self-start whitespace-nowrap">
        {{ title }}
      </h3>

      <UiSegmented
        v-model="metric"
        :options="metricOptions"
        size="sm"
        class="h-9 items-center shrink-0 justify-self-start xl:justify-self-center"
        aria-label="Показатель"
      />

      <div class="justify-self-start xl:justify-self-end flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
        <div class="inline-flex bg-zinc-100 rounded-full p-1 h-9 items-center shrink-0">
          <button
            type="button"
            class="h-7 px-3.5 rounded-full text-xs font-medium transition whitespace-nowrap"
            :class="allPeriod ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'"
            @click="allPeriod = true"
          >Весь период</button>
        </div>

        <UiMonthRangePicker
          v-model:from-month="fromMonth"
          v-model:to-month="toMonth"
          :active="!allPeriod"
          @apply="allPeriod = false"
        />
      </div>
    </div>

    <UiMetricChart :months="months" :full-months="fullMonths" :series="series" :metric="metric" />
  </section>
</template>
