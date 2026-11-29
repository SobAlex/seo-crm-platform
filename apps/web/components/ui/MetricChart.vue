<script setup lang="ts">
// График метрик (UiMetricChart): сплошная линия факта с точками, пунктир плана, легенда и ховер-тултип.
import type { MetricSeries } from '~/types/ui'

const props = withDefaults(defineProps<{
  months: string[]
  fullMonths?: string[]
  series: Record<string, MetricSeries>
  metric: string
  /** Плитки «значение / план / выполнение / к прошлому месяцу» под графиком. */
  stats?: boolean
}>(), { stats: false, fullMonths: undefined })

const box = ref<HTMLElement | null>(null)
const width = ref(660)
const hoveredIdx = ref<number | null>(null)
let ro: ResizeObserver | null = null

onMounted(() => {
  if (!box.value) return
  const measure = () => { width.value = Math.max(500, Math.round(box.value?.clientWidth || 660)) }
  measure()
  ro = new ResizeObserver(measure)
  ro.observe(box.value)
})
onBeforeUnmount(() => ro?.disconnect())

const uid = 'mc' + String(useId()).replace(/[^a-zA-Z0-9]/g, '')

interface ChartPt {
  x: number
  y: number
  v: number
  i: number
}

function buildPoints(arr: (number | null)[] | undefined, xFn: (i: number) => number, yFn: (v: number) => number): ChartPt[] {
  if (!arr?.length) return []
  return arr
    .map((v, i) => (v == null ? null : { x: xFn(i), y: yFn(v), v, i }))
    .filter((p): p is ChartPt => p !== null)
}

function buildPath(pts: ChartPt[]): string {
  return pts.map((p, idx) => `${idx ? 'L ' : 'M '}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
}

const chart = computed(() => {
  const s = props.series[props.metric] ?? Object.values(props.series)[0]
  const n = props.months.length
  if (!s || !n) return null
  const W = width.value
  const factNums = s.fact.filter((v): v is number => v != null)
  const planNums = (s.plan ?? []).filter((v): v is number => v != null)
  const vals = factNums.concat(planNums)
  if (!vals.length) return null

  const hi0 = Math.max(...vals)
  const lo0 = Math.min(...vals)
  const pad = (hi0 - lo0) * 0.15 || hi0 * 0.1 || 1
  const hi = hi0 + pad
  const lo = Math.max(0, lo0 - pad)
  const span = hi - lo || 1
  const x = (i: number) => (n <= 1 ? W / 2 : 34 + ((W - 68) / (n - 1)) * i)
  const y = (v: number) => 170 - ((v - lo) / span) * 140

  const pts = buildPoints(s.fact, x, y)
  const planPts = buildPoints(s.plan, x, y)
  if (!pts.length && !planPts.length) return null

  const line = buildPath(pts)
  const planLine = buildPath(planPts)
  const last = pts[pts.length - 1] ?? null
  const area = pts.length >= 2 && last ? `${line} L ${last.x.toFixed(1)},170 L ${pts[0]!.x.toFixed(1)},170 Z` : ''

  const stepW = n <= 1 ? W : (W - 68) / (n - 1)
  const slotWidth = Math.max(24, stepW)

  const prev = last ? s.fact[last.i - 1] : null
  const planV = last && s.plan ? s.plan[last.i] ?? null : null
  const pct = last && planV != null && planV > 0 ? Math.round((last.v / planV) * 100) : null
  const diff = last && prev != null ? last.v - prev : null
  const tiles = last
    ? [
        { label: `${s.label} · ${props.months[last.i] ?? ''}`, value: fmtNum(last.v, s.suffix), tone: '' },
        { label: `План на ${props.months[last.i] ?? ''}`, value: planV != null ? fmtNum(planV, s.suffix) : '—', tone: '' },
        { label: 'Выполнение плана', value: pct != null ? `${pct}%` : '—', tone: pct == null ? '' : getKpiPlanColor(pct, planV).text },
        { label: 'К прошлому месяцу', value: diff == null ? '—' : `${diff >= 0 ? '+' : '−'}${fmtNum(Math.abs(diff), s.suffix)}`, tone: diff == null ? '' : diff >= 0 ? 'text-emerald-700' : 'text-red-700' }
      ]
    : []

  return {
    s,
    W,
    x,
    y,
    slotWidth,
    pts,
    planPts,
    line,
    planLine,
    last,
    area,
    hi0,
    tiles,
    gradId: uid + props.metric
  }
})

const tooltipData = computed(() => {
  const c = chart.value
  const i = hoveredIdx.value
  if (!c || i == null || i < 0 || i >= props.months.length) return null
  const label = props.fullMonths?.[i] ?? props.months[i] ?? ''
  const fact = c.s.fact[i] ?? null
  const plan = c.s.plan?.[i] ?? null
  if (fact == null && plan == null) return null
  const px = c.x(i)
  const leftPct = Math.min(86, Math.max(14, (px / c.W) * 100))
  return {
    i,
    label,
    factText: fact != null ? fmtNum(fact, c.s.suffix) : '—',
    planText: plan != null ? fmtNum(plan, c.s.suffix) : '—',
    px,
    leftPct
  }
})

function labelStep(count: number): number {
  if (count <= 12) return 1
  if (count <= 24) return 2
  return Math.ceil(count / 12)
}
</script>

<template>
  <div>
    <div v-if="!chart" class="py-10 text-center text-sm text-zinc-400">
      Данные по динамике появятся после внесения плана, факта или подключения источников
    </div>
    <template v-else>
      <div class="flex flex-wrap items-center justify-end gap-4 mb-2 text-xs text-zinc-500">
        <span class="inline-flex items-center gap-1.5">
          <span class="inline-block w-4 h-0.5 rounded-full" :style="{ backgroundColor: chart.s.color }" />
          <span>Факт</span>
        </span>
        <span v-if="chart.planPts.length" class="inline-flex items-center gap-1.5">
          <span class="inline-block w-4 border-t-2 border-dashed border-zinc-400" />
          <span>План</span>
        </span>
      </div>

      <div class="w-full overflow-x-auto">
        <div ref="box" class="relative select-none" @mouseleave="hoveredIdx = null">
          <div
            v-if="tooltipData"
            class="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-xl bg-zinc-900 text-white px-3 py-1.5 text-xs shadow-lg whitespace-nowrap"
            :style="{ left: `${tooltipData.leftPct}%` }"
          >
            <div class="font-medium text-zinc-200 mb-0.5">{{ tooltipData.label }}</div>
            <div class="flex items-center gap-2 tabular-nums">
              <span>Факт <strong class="text-white">{{ tooltipData.factText }}</strong></span>
              <span class="text-zinc-500">/</span>
              <span class="text-zinc-300">План <strong class="text-zinc-100">{{ tooltipData.planText }}</strong></span>
            </div>
          </div>

          <svg :viewBox="`0 0 ${chart.W} 200`" :width="chart.W" height="200" class="block" role="img" :aria-label="chart.s.label">
            <defs>
              <linearGradient :id="chart.gradId" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" :stop-color="chart.s.color" stop-opacity="0.16" />
                <stop offset="100%" :stop-color="chart.s.color" stop-opacity="0" />
              </linearGradient>
            </defs>
            <line v-for="gy in [30, 65, 100, 135]" :key="gy" x1="34" :y1="gy" :x2="chart.W - 34" :y2="gy" stroke="#f4f4f5" />
            <line x1="34" y1="170" :x2="chart.W - 34" y2="170" stroke="#e4e4e7" />

            <line
              v-if="tooltipData"
              :x1="tooltipData.px.toFixed(1)"
              y1="26"
              :x2="tooltipData.px.toFixed(1)"
              y2="170"
              stroke="#d4d4d8"
              stroke-dasharray="2 2"
            />

            <text x="34" y="22" font-size="10" fill="#a1a1aa">{{ fmtNum(chart.hi0, chart.s.suffix) }}</text>
            <template v-for="(m, i) in months" :key="`${m}-${i}`">
              <text
                v-if="i % labelStep(months.length) === 0 || i === months.length - 1"
                :x="chart.x(i).toFixed(1)"
                y="192"
                text-anchor="middle"
                font-size="11"
                :fill="hoveredIdx === i ? '#18181b' : '#71717a'"
                :font-weight="hoveredIdx === i ? '600' : '400'"
              >{{ m }}</text>
            </template>

            <path v-if="chart.planPts.length >= 2" :d="chart.planLine" fill="none" stroke="#a1a1aa" stroke-width="1.75" stroke-dasharray="4 4" />
            <circle
              v-for="p in chart.planPts"
              :key="`plan-${p.i}`"
              :cx="p.x.toFixed(1)"
              :cy="p.y.toFixed(1)"
              :r="hoveredIdx === p.i ? 3.5 : 2.5"
              fill="#fff"
              stroke="#a1a1aa"
              stroke-width="1.5"
            />

            <path v-if="chart.area" :d="chart.area" :fill="`url(#${chart.gradId})`" />
            <path v-if="chart.pts.length >= 2" :d="chart.line" fill="none" :stroke="chart.s.color" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" />
            <circle
              v-for="(p, i) in chart.pts"
              :key="`fact-${p.i}`"
              :cx="p.x.toFixed(1)"
              :cy="p.y.toFixed(1)"
              :r="hoveredIdx === p.i ? 5 : i === chart.pts.length - 1 ? 4.5 : 3.5"
              :fill="i === chart.pts.length - 1 ? chart.s.color : '#fff'"
              :stroke="chart.s.color"
              stroke-width="2"
            ><title>{{ (fullMonths?.[p.i] ?? months[p.i]) }}: Факт {{ fmtNum(p.v, chart.s.suffix) }}{{ chart.s.plan?.[p.i] != null ? ' / План ' + fmtNum(chart.s.plan[p.i]!, chart.s.suffix) : '' }}</title></circle>

            <text
              v-if="chart.last"
              :x="Math.min(chart.last.x, chart.W - 44).toFixed(1)"
              :y="Math.max(chart.last.y - 12, 12).toFixed(1)"
              text-anchor="middle"
              font-size="11"
              font-weight="600"
              :fill="chart.s.color"
            >{{ fmtNum(chart.last.v, chart.s.suffix) }}</text>

            <rect
              v-for="(m, i) in months"
              :key="`hover-${m}-${i}`"
              :x="Math.max(0, chart.x(i) - chart.slotWidth / 2).toFixed(1)"
              y="20"
              :width="chart.slotWidth.toFixed(1)"
              height="155"
              fill="transparent"
              class="cursor-pointer"
              @mouseenter="hoveredIdx = i"
            />
          </svg>
        </div>
      </div>

      <div v-if="stats && chart.tiles.length" class="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
        <div v-for="t in chart.tiles" :key="t.label" class="rounded-2xl bg-zinc-50 px-4 py-3 min-w-0">
          <div class="text-xs text-zinc-500 truncate">{{ t.label }}</div>
          <div class="text-lg font-semibold tracking-tight tabular-nums mt-0.5" :class="t.tone">{{ t.value }}</div>
        </div>
      </div>
    </template>
  </div>
</template>
