<script setup lang="ts">
// Окно «Добавить / Редактировать направление» (#direction-modal).
import { TIP_MANAGE, type RoadmapDirection } from '~/types/templates'

const props = defineProps<{
  modelValue: boolean
  roadmapName: string
  direction?: RoadmapDirection | null
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  added: [name: string]
  updated: [id: string, payload: { title: string; sortOrder: number; monthIndex?: number }]
}>()

const { can } = useRole()
const name = ref('')
const sortOrder = ref('1')
const isEdit = computed(() => !!props.direction)

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})
watch(open, v => {
  if (!v) return
  if (props.direction) {
    name.value = props.direction.name
    sortOrder.value = String(props.direction.sortOrder ?? props.direction.monthIndex ?? 1)
  } else {
    name.value = ''
    sortOrder.value = '1'
  }
})

function onSubmit() {
  const title = name.value.trim()
  if (!title) return
  if (props.direction) {
    emit('updated', props.direction.id, {
      title,
      sortOrder: Math.max(0, Number(sortOrder.value) || 0)
    })
    return
  }
  emit('added', title)
}
</script>

<template>
  <UiSheet
    v-model="open"
    :title="isEdit ? 'Редактировать направление' : 'Добавить направление'"
    :submit="isEdit ? 'Сохранить' : 'Добавить'"
    :submit-allowed="can('templates.manage')"
    :submit-tip="TIP_MANAGE"
    manual
    @submit="onSubmit"
  >
    <UiField label="Карта"><UInput :model-value="roadmapName" disabled /></UiField>
    <UiField label="Название направления"><UInput v-model="name" required placeholder="Например: Аналитика" /></UiField>
    <UiField v-if="isEdit" label="Порядок в карте"><UInput v-model="sortOrder" type="number" min="0" step="1" /></UiField>
    <div v-if="!isEdit" class="rounded-xl border border-black/5 p-3 bg-zinc-50">
      <p class="text-xs text-zinc-500">Направление появится в конце списка. Внутри можно будет добавить работы.</p>
    </div>
  </UiSheet>
</template>
