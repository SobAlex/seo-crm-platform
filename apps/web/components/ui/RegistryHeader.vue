<script setup lang="ts">
import type { RegistryColumn, RegistrySort } from '~/composables/useRegistryPreferences'

const props = defineProps<{
  columns: RegistryColumn[]
  order: string[]
  sort?: RegistrySort
  sortable?: readonly string[]
  widths?: Record<string, number>
}>()
const emit = defineEmits<{ sort: [key: string] }>()
const visible = computed(() => props.order.flatMap(key => props.columns.filter(column => column.key === key)))
</script>

<template>
  <thead class="hidden md:table-header-group">
    <tr class="border-b border-zinc-100">
      <th v-for="column in visible" :key="column.key" scope="col"
        class="px-3 py-3 text-left text-xs font-medium text-zinc-600"
        :style="widths?.[column.key] ? { width: widths[column.key] + 'px' } : undefined"
        :aria-sort="sort?.key === column.key ? sort.direction === 'asc' ? 'ascending' : 'descending' : undefined">
        <button v-if="sortable?.includes(column.key)" type="button" class="text-left hover:text-ink focus-visible:outline-accent"
          @click="emit('sort', column.key)">
          {{ column.label }}
          <span aria-hidden="true">{{ sort?.key === column.key ? sort.direction === 'asc' ? '↑' : '↓' : '↕' }}</span>
        </button>
        <span v-else>{{ column.label }}</span>
      </th>
    </tr>
  </thead>
</template>
