<script setup lang="ts">
import type { useRegistryPreferences } from '~/composables/useRegistryPreferences'

const props = defineProps<{ preferences: ReturnType<typeof useRegistryPreferences>; resize?: boolean; filterPresets?: boolean }>()
const open = ref(false)
const name = ref('')
const draft = ref<string[]>([])
const widths = ref<Record<string, number>>({})
const saving = ref(false)
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(props.preferences.visibleColumns.value) ||
  JSON.stringify(widths.value) !== JSON.stringify(props.preferences.widths.value))
const choices = computed(() => props.preferences.supportedColumns.value)
const ordered = computed(() => [
  ...draft.value.flatMap(key => choices.value.filter(column => column.key === key)),
  ...choices.value.filter(column => !draft.value.includes(column.key))
])

function edit() {
  draft.value = [...props.preferences.visibleColumns.value]
  widths.value = { ...props.preferences.widths.value }
  open.value = true
}
function toggle(key: string, enabled: boolean) {
  draft.value = enabled ? [...draft.value, key] : draft.value.filter(column => column !== key)
}
function move(key: string, by: number) {
  const reordered = [...draft.value]
  const index = reordered.indexOf(key)
  const other = index + by
  if (index < 0 || other < choices.value.filter(column => column.required).length || other >= reordered.length) return
  reordered.splice(index, 1)
  reordered.splice(other, 0, key)
  draft.value = reordered
}
function resizeColumn(key: string, value: string | number) {
  const width = Number(value)
  if (!width) delete widths.value[key]
  else if (Number.isInteger(width) && width >= 80 && width <= 600) widths.value[key] = width
}
async function submit() {
  if (saving.value) return
  saving.value = true
  props.preferences.setColumns(draft.value, widths.value)
  try {
    await props.preferences.save()
    if (!props.preferences.error.value) open.value = false
  } finally { saving.value = false }
}
function addPreset() {
  if (!name.value.trim()) return
  props.preferences.savePreset(name.value.trim())
  name.value = ''
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <UButton color="white" size="xs" :disabled="!preferences.ready.value" @click="edit">Вид реестра</UButton>
    <span v-if="preferences.error.value && !open" role="alert" class="flex items-center gap-1 text-xs text-red-700">
      {{ preferences.error.value }}
      <UButton variant="link" size="xs" @click="preferences.ready.value ? preferences.save() : preferences.retry()">Повторить</UButton>
    </span>
    <UiSheet v-model="open" title="Вид реестра" :pending="saving" :dirty="dirty" manual @submit="submit">
      <ul class="divide-y divide-zinc-100">
        <li v-for="column in ordered" :key="column.key" class="flex flex-wrap items-center justify-between gap-2 py-2">
          <UCheckbox :label="column.label" :disabled="column.required" :model-value="draft.includes(column.key)"
            @update:model-value="enabled => toggle(column.key, Boolean(enabled))" />
          <div v-if="draft.includes(column.key)" class="flex flex-wrap gap-1">
            <UInput v-if="resize" :model-value="widths[column.key] ?? ''" type="number" :min="80" :max="600" placeholder="Авто"
              :aria-label="'Ширина в пикселях · ' + column.label" size="xs" class="w-24"
              @change="event => resizeColumn(column.key, (event.target as HTMLInputElement).value)" />
            <template v-if="!column.required">
              <UButton color="white" size="xs" :aria-label="'Переместить выше · ' + column.label" @click="move(column.key, -1)">↑</UButton>
              <UButton color="white" size="xs" :aria-label="'Переместить ниже · ' + column.label" @click="move(column.key, 1)">↓</UButton>
            </template>
          </div>
        </li>
      </ul>
      <div v-if="filterPresets" class="space-y-2 border-t border-zinc-100 pt-3">
        <UiField label="Сохранить текущие фильтры">
          <div class="flex flex-wrap gap-2">
            <UInput v-model="name" maxlength="60" placeholder="Название набора" />
            <UButton type="button" color="white" :disabled="!name.trim()" @click="addPreset">Запомнить</UButton>
          </div>
        </UiField>
        <ul v-if="preferences.presets.value.length" class="divide-y divide-zinc-100">
          <li v-for="preset in preferences.presets.value" :key="preset.name" class="flex flex-wrap items-center gap-2 py-2">
            <UButton color="white" size="xs" @click="preferences.setPreset(preset.name); open = false">{{ preset.name }}</UButton>
            <UButton color="red" variant="ghost" size="xs" :aria-label="'Удалить набор · ' + preset.name" @click="preferences.removePreset(preset.name)">Удалить</UButton>
          </li>
        </ul>
      </div>
      <UButton color="white" size="xs" @click="preferences.reset(); open = false">Стандартные настройки</UButton>
      <p v-if="preferences.error.value" role="alert" class="text-sm text-red-700">{{ preferences.error.value }}</p>
    </UiSheet>
  </div>
</template>
