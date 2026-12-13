<script setup lang="ts">
const props = defineProps<{ count: number; total: number; start: number; pages: number }>()
const page = defineModel<number>('page', { required: true })
const size = defineModel<number>('size', { required: true })
const options = [10, 20, 50, 100, 0].map(value => ({ value: String(value), label: value ? String(value) : 'Все' }))
const selectedSize = computed({ get: () => String(size.value), set: (value: string) => { size.value = Number(value) } })
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 text-sm">
    <p class="text-zinc-600">Показано {{ count ? `${start + 1}–${start + count}` : '0' }} из {{ props.total }}</p>
    <div class="flex flex-wrap items-center gap-2">
      <USelect v-model="selectedSize" :options="options" size="xs" aria-label="Строк на странице" />
      <UButton color="white" size="xs" aria-label="Предыдущая страница" :disabled="page <= 1" @click="page -= 1">←</UButton>
      <span class="tabular-nums" aria-label="Страница">{{ page }} / {{ pages }}</span>
      <UButton color="white" size="xs" aria-label="Следующая страница" :disabled="page >= pages" @click="page += 1">→</UButton>
    </div>
  </div>
</template>
