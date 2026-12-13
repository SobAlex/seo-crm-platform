<script setup lang="ts">
// Модалка «Загрузить план»: выбор абстрактного шаблонного плана, целевого календарного месяца
// и конкретных работ из шаблона для создания задач и авто-привязки к дорожной карте проекта.
export interface PlanTemplateItem {
  id: string
  roadmapTaskTemplateId?: string | null
  title: string
  hours: number
  role?: string
}

export interface PlanTemplateOption {
  id: string
  name: string
  monthIndex: number
  items: PlanTemplateItem[]
}

const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  projectId: string
  plans: PlanTemplateOption[]
  monthTaskCounts?: Record<string, number>
  defaultMonth?: string
}>()
const emit = defineEmits<{ applied: [planMonth: string] }>()

const { can } = useRole()
const notify = useNotify()

const now = new Date()
const selectedPlanId = ref('')
const planMonth = ref(props.defaultMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
const selectedItemIds = ref<string[]>([])
const saving = ref(false)
const mode = ref<'append' | 'replace'>('append')
const { confirm } = useConfirm()

const currentPlan = computed(() => props.plans.find(p => p.id === selectedPlanId.value) ?? null)
const items = computed(() => currentPlan.value?.items ?? [])

const templateOptions = computed(() =>
  props.plans.map(p => ({ value: p.id, label: `План ${p.monthIndex} · ${p.name}` }))
)

const allSelected = computed(() => items.value.length > 0 && selectedItemIds.value.length === items.value.length)

function syncDefaultSelection() {
  selectedItemIds.value = currentPlan.value ? currentPlan.value.items.map(i => i.id) : []
}

watch(open, (isOpen) => {
  if (!isOpen) return
  if (!selectedPlanId.value || !props.plans.some(p => p.id === selectedPlanId.value)) {
    selectedPlanId.value = props.plans[0]?.id ?? ''
  }
  if (props.defaultMonth) {
    planMonth.value = props.defaultMonth
  }
  mode.value = 'append'
  syncDefaultSelection()
})

watch(selectedPlanId, () => {
  syncDefaultSelection()
})

function toggleAll() {
  selectedItemIds.value = allSelected.value ? [] : items.value.map(i => i.id)
}

const selectedHours = computed(() => {
  const chosen = new Set(selectedItemIds.value)
  return items.value
    .filter(i => chosen.has(i.id))
    .reduce((sum, i) => sum + (Number(i.hours) || 0), 0)
})

const summary = computed(() =>
  `${selectedItemIds.value.length} из ${items.value.length} · ${selectedHours.value} ч`
)

async function submit() {
  if (!selectedPlanId.value) {
    notify('Выберите шаблон плана', 'error')
    return
  }
  if (!planMonth.value) {
    notify('Выберите календарный месяц', 'error')
    return
  }
  if (!selectedItemIds.value.length) {
    notify('Выберите хотя бы одну работу для загрузки', 'error')
    return
  }
  if (mode.value === 'replace' && !await confirm({
    title: 'Заменить план месяца?', text: 'Прежний план будет архивирован. Его задачи и история сохранятся.', ok: 'Заменить'
  })) return
  saving.value = true
  try {
    const res = await crmFetch<{ createdCount: number; planMonth: string }>(`/api/projects/${props.projectId}/load-plan-template`, {
      method: 'POST',
      credentials: 'include',
      body: {
        planTemplateId: selectedPlanId.value,
        planMonth: planMonth.value,
        mode: mode.value,
        selectedItemIds: selectedItemIds.value
      }
    })
    open.value = false
    notify(`Загружено задач в план: ${res.createdCount}`, 'success')
    emit('applied', res.planMonth || planMonth.value)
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
    title="Загрузить план"
    subtitle="Назначит выбранные работы из шаблона на указанный календарный месяц"
    size="lg"
    manual
  >
    <div class="space-y-4 mb-5">
      <UiField label="План из шаблона" req>
        <USelect v-model="selectedPlanId" :options="templateOptions" placeholder="Выберите шаблон плана" />
      </UiField>
      <UiField label="Если план уже существует">
        <USelect v-model="mode" :options="[{ value: 'append', label: 'Добавить новые работы' }, { value: 'replace', label: 'Заменить рабочий план' }]" />
      </UiField>
      <UiSingleMonthPicker
        v-model="planMonth"
        label="На какой календарный месяц назначить"
        :counts-by-month="monthTaskCounts"
      />
    </div>

    <div class="border border-black/5 rounded-xl overflow-hidden mb-4">
      <div class="px-4 py-3 border-b border-zinc-100 flex items-center justify-between gap-3 bg-zinc-50">
        <div class="flex items-center gap-3">
          <span class="text-xs font-medium text-zinc-700">Работы в шаблоне</span>
          <button
            v-if="items.length"
            type="button"
            class="text-xs text-blue-600 hover:underline"
            @click="toggleAll"
          >
            {{ allSelected ? 'Снять все' : 'Выбрать все' }}
          </button>
        </div>
        <span class="text-xs text-zinc-500 tabular-nums">{{ summary }}</span>
      </div>

      <p v-if="!props.plans.length" class="px-4 py-6 text-sm text-zinc-500">
        Для типа этого проекта шаблоны планов пока не созданы.
      </p>
      <p v-else-if="!items.length" class="px-4 py-6 text-sm text-zinc-500">
        В выбранном шаблоне пока нет работ.
      </p>
      <ul v-else class="divide-y divide-zinc-100 max-h-72 overflow-y-auto">
        <li v-for="item in items" :key="item.id">
          <label class="px-4 py-3 flex items-center justify-between gap-4 cursor-pointer hover:bg-zinc-50/70 transition">
            <span class="flex items-center gap-3 min-w-0">
              <input
                v-model="selectedItemIds"
                type="checkbox"
                :value="item.id"
                class="w-4 h-4 rounded border-zinc-300 text-accent focus:ring-accent accent-accent shrink-0"
              >
              <span class="text-sm font-medium text-zinc-800 truncate">{{ item.title }}</span>
            </span>
            <span class="text-xs text-zinc-500 tabular-nums shrink-0">{{ item.hours }} ч</span>
          </label>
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
          <UButton
            class="flex-1 sm:flex-none justify-center"
            :loading="saving"
            :disabled="saving || !selectedPlanId || !planMonth || !selectedItemIds.length"
            @click="submit"
          >Загрузить</UButton>
        </div>
      </div>
    </template>
  </UiSheet>
</template>
