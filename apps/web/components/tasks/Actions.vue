<script setup lang="ts">
import type { BoardTask } from '~/types/tasks'
const props = defineProps<{ task: BoardTask }>()
const emit = defineEmits<{ duplicate: []; remove: [] }>()
const items = computed(() => {
  const link = `/tasks/${props.task.id}`
  return [[
    { label: 'Открыть', icon: 'i-heroicons-arrow-top-right-on-square', to: link },
    ...(props.task.capabilities?.edit ? [{ label: 'Редактировать', icon: 'i-heroicons-pencil-square', to: link + '?edit=1' }] : []),
    ...(props.task.capabilities?.duplicate ? [{ label: 'Дублировать', icon: 'i-heroicons-document-duplicate', click: () => emit('duplicate') }] : []),
    ...(props.task.capabilities?.trash ? [{ label: 'В корзину', icon: 'i-heroicons-trash', click: () => emit('remove') }] : [])
  ]]
})
</script>

<template>
  <UDropdown :items="items" :popper="{ placement: 'bottom-end' }">
    <UButton color="gray" size="xs" variant="ghost" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия задачи" />
  </UDropdown>
</template>
