<script setup lang="ts">
// Окно «Создать / Редактировать бизнес-процесс»: название, цвет маркера, порядок.
import { TIP_MANAGE } from '~/types/templates'

export interface WorkflowItem {
  id: string
  name: string
  color: string
  sortOrder: number
  statuses: string[]
}

const SWATCHES = [
  { value: '#0ea5e9', label: 'Голубой' },
  { value: '#6366f1', label: 'Индиго' },
  { value: '#8b5cf6', label: 'Фиолетовый' },
  { value: '#10b981', label: 'Изумрудный' },
  { value: '#f59e0b', label: 'Янтарный' },
  { value: '#f97316', label: 'Оранжевый' },
  { value: '#ec4899', label: 'Розовый' },
  { value: '#64748b', label: 'Серый' }
]

const NAMED_TO_HEX: Record<string, string> = {
  sky: '#0ea5e9',
  indigo: '#6366f1',
  violet: '#8b5cf6',
  emerald: '#10b981',
  teal: '#14b8a6',
  amber: '#f59e0b',
  orange: '#f97316',
  pink: '#ec4899',
  rose: '#f43f5e',
  blue: '#3b82f6',
  cyan: '#06b6d4',
  slate: '#64748b',
  zinc: '#71717a'
}

const props = defineProps<{
  modelValue: boolean
  workflow?: WorkflowItem | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  created: [payload: { name: string; color: string }]
  updated: [id: string, payload: { name: string; color: string; sortOrder: number }]
}>()

const { can } = useRole()
const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})
const isEdit = computed(() => !!props.workflow)
const name = ref('')
const color = ref('#0ea5e9')
const sortOrder = ref('0')

watch(open, v => {
  if (!v) return
  if (props.workflow) {
    name.value = props.workflow.name
    const raw = props.workflow.color || '#0ea5e9'
    color.value = raw.startsWith('#') ? raw : (NAMED_TO_HEX[raw] ?? '#0ea5e9')
    sortOrder.value = String(props.workflow.sortOrder ?? 0)
  } else {
    name.value = ''
    color.value = '#0ea5e9'
    sortOrder.value = '0'
  }
})

function onSubmit() {
  const title = name.value.trim()
  if (!title) return
  if (props.workflow) {
    emit('updated', props.workflow.id, {
      name: title,
      color: color.value,
      sortOrder: Math.max(0, Number(sortOrder.value) || 0)
    })
    return
  }
  emit('created', { name: title, color: color.value })
}
</script>

<template>
  <UiSheet
    v-model="open"
    :title="isEdit ? 'Редактировать бизнес-процесс' : 'Создать бизнес-процесс'"
    :submit="isEdit ? 'Сохранить' : 'Создать'"
    :submit-allowed="can('workflows.manage')"
    :submit-tip="TIP_MANAGE"
    manual
    @submit="onSubmit"
  >
    <UiField label="Название бизнес-процесса" req>
      <UInput v-model="name" required placeholder="Например: Линкбилдинг" />
    </UiField>
    <UiField label="Цвет маркера">
      <div class="flex flex-wrap items-center gap-2.5" role="radiogroup" aria-label="Цвет маркера">
        <button
          v-for="sw in SWATCHES"
          :key="sw.value"
          type="button"
          role="radio"
          :aria-checked="color.toLowerCase() === sw.value"
          :title="sw.label"
          :aria-label="sw.label"
          class="w-7 h-7 rounded-full transition"
          :class="color.toLowerCase() === sw.value && 'ring-2 ring-zinc-900 ring-offset-2'"
          :style="{ backgroundColor: sw.value }"
          @click="color = sw.value"
        />
      </div>
    </UiField>
    <UiField v-if="isEdit" label="Порядок в списке">
      <UInput v-model="sortOrder" type="number" min="0" step="1" />
    </UiField>
    <div v-if="!isEdit" class="rounded-xl border border-black/5 p-3 bg-zinc-50">
      <p class="text-xs text-zinc-500">Новый процесс получит два стартовых этапа («В работе» и «Готово»). Вы сможете настроить любые шаги сразу после создания.</p>
    </div>
  </UiSheet>
</template>
