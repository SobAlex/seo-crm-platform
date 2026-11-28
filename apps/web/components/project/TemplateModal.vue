<script setup lang="ts">
// Окно «Загрузить шаблон месяца»: разворачивает задачи из ProjectMonthlyPlan проекта в БД.
import { monthOptions } from '~/constants/directory'

interface PlanItem { title: string; hours: number; role?: string }
interface ProjectPlanOption { id: string; name: string; monthIndex: number; items: PlanItem[] }

const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  projectId: string
  plans: ProjectPlanOption[]
  defaultMonth?: string
}>()
const emit = defineEmits<{ applied: [] }>()

const { can } = useRole()
const notify = useNotify()

const now = new Date()
const curIdx = (now.getFullYear() - 2025) * 12 + now.getMonth()
const monthOpts = monthOptions(Math.max(0, curIdx - 3), curIdx + 12)
const tpl = ref('')
const month = ref(props.defaultMonth || monthOpts[0]?.value || '')
const saving = ref(false)

watch(open, v => {
  if (!v) return
  if (!tpl.value || !props.plans.some(p => p.id === tpl.value)) tpl.value = props.plans[0]?.id ?? ''
  if (props.defaultMonth) month.value = props.defaultMonth
})

const templateOptions = computed(() => props.plans.map(p => ({ value: p.id, label: `Месяц ${p.monthIndex} · ${p.name}` })))
const current = computed(() => props.plans.find(p => p.id === tpl.value))
const items = computed(() => current.value?.items ?? [])
const summary = computed(() => `${items.value.length} задач · ${items.value.reduce((h, i) => h + (Number(i.hours) || 0), 0)} ч`)

async function submit() {
  if (!month.value) return
  saving.value = true
  try {
    const res = await $fetch<{ createdCount: number }>(`/api/projects/${props.projectId}/monthly-plans/apply`, {
      method: 'POST',
      credentials: 'include',
      body: { month: month.value, monthlyPlanId: tpl.value || undefined }
    })
    open.value = false
    notify(`Создано задач по плану: ${res.createdCount}`, 'success')
    emit('applied')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiSheet
    v-model="open"
    title="Загрузить шаблон месяца"
    subtitle="Развернёт задачи из месячного плана проекта"
    size="lg"
    manual
  >
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
      <UiField label="Шаблон"><USelect v-model="tpl" :options="templateOptions" placeholder="По этапам дорожной карты" /></UiField>
      <UiField label="На какой месяц"><USelect v-model="month" :options="monthOpts" /></UiField>
    </div>
    <div class="border border-black/5 rounded-xl overflow-hidden mb-4">
      <div class="px-4 py-3 border-b border-zinc-100 flex items-center justify-between bg-zinc-50">
        <span class="text-xs font-medium text-zinc-700">Содержимое шаблона</span>
        <span class="text-xs text-zinc-500 tabular-nums">{{ summary }}</span>
      </div>
      <p v-if="!items.length" class="px-4 py-6 text-sm text-zinc-500">Задачи будут взяты из этапов дорожной карты на выбранный месяц (если заданы).</p>
      <ul v-else class="divide-y divide-zinc-100 text-sm">
        <li v-for="(i, idx) in items" :key="idx" class="px-4 py-3 flex items-center justify-between gap-4">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-4 h-4 rounded-full border-2 border-blue-600 shrink-0" />
            <div class="text-sm font-medium truncate">{{ i.title }}</div>
          </div>
          <div class="text-sm text-zinc-500 tabular-nums shrink-0">{{ i.hours }} ч</div>
        </li>
      </ul>
    </div>

    <template #footer>
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 w-full">
        <AccessGate :allowed="can('templates.manage')" :tip="TIP_SYSTEM">
          <NuxtLink
            to="/templates"
            class="text-xs text-zinc-500 hover:text-zinc-900 transition text-center sm:text-left"
            :class="!can('templates.manage') && 'opacity-50'"
            :aria-disabled="!can('templates.manage') || undefined"
            :tabindex="can('templates.manage') ? undefined : -1"
          >Управлять шаблонами →</NuxtLink>
        </AccessGate>
        <div class="flex gap-2">
          <UButton color="white" class="flex-1 sm:flex-none justify-center" @click="open = false">Отмена</UButton>
          <UButton class="flex-1 sm:flex-none justify-center" :loading="saving" :disabled="saving" @click="submit">Загрузить</UButton>
        </div>
      </div>
    </template>
  </UiSheet>
</template>
