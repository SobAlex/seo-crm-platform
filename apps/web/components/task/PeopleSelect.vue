<script setup lang="ts">
const model = defineModel<string[]>({ required: true })
const props = defineProps<{ options: { value: string; label: string }[] }>()
const label = computed(() => {
  const names = model.value.map(id => props.options.find(option => option.value === id)?.label ?? 'Сотрудник')
  return names.length > 2 ? names.slice(0, 2).join(', ') + ` и ещё ${names.length - 2}` : names.join(', ')
})
</script>

<template>
  <USelectMenu v-model="model" :options="options" multiple value-attribute="value" option-attribute="label">
    <template #label><span class="truncate">{{ label || 'Выберите сотрудников' }}</span></template>
  </USelectMenu>
</template>
