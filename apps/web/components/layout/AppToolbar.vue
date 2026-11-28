<script setup lang="ts">
// Единый двухстрочный тулбар реестров: строка 1 — фокус/вид, строка 2 — фильтры/поиск.
defineProps<{
  hasRow1?: boolean
  hasRow2?: boolean
}>()
</script>

<template>
  <div
    data-registry-toolbar
    class="bg-white rounded-2xl shadow-card w-full max-w-full overflow-hidden p-3 lg:p-3.5 space-y-3"
  >
    <div v-if="hasRow1 || $slots.focus || $slots.view" class="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <slot name="focus" />
      </div>
      <div v-if="$slots.view" class="flex flex-wrap items-center gap-2 sm:ml-auto shrink-0">
        <slot name="view" />
      </div>
    </div>
    <div
      v-if="hasRow2 || $slots.filters"
      class="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2"
      :class="($slots.focus || $slots.view) && 'pt-3 border-t border-black/5'"
    >
      <slot name="filters" />
    </div>
  </div>
</template>
